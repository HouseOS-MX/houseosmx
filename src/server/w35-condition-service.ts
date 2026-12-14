import {humanVerificationAttribution} from './human-attribution-context';
import {randomUUID} from "node:crypto";
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {withApprovedW35Definitions} from "@/config/operations/stayover-bathroom";
import {validateTurnoverDefect,type TurnoverDefectClass,type TurnoverDefectImpact} from "@/domain/housekeeping-defects";
import {stayoverConditionSources} from "@/domain/stayover-condition";
import {activeBlockingConditionTickets,bathroomFailureImpact,bathroomRequirement,validateBathroomFailure,validateStayoverDisposition,validateStayoverIndependentVerification,type BathroomFailureClass,type StayoverDisposition} from "@/domain/w35-condition";
import type {MaintenanceTicket,ToolsState} from "@/domain/tools";
import type {Requirement} from "@/domain/requirement";
import {appendOperationalEvent,appendOperationalEventOnce,createRequirementIfAbsent,getRequirementByKey,listAllRequirements,listOperationalEvents,upsertRequirement} from "@/server/binding-store";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {getRequirementDetail,getRequirementQueue,housekeepingGovernanceMigrationPending,stayoverRequirementCandidates} from "@/server/requirement-engine";
import {applyRequirementLifecycleAction} from "@/server/requirement-lifecycle-service";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const activeTicket=(ticket:MaintenanceTicket)=>!["VERIFIED","CLOSED"].includes(ticket.status);
const changed=(a:unknown,b:unknown)=>JSON.stringify(a)!==JSON.stringify(b);

export async function ensureApprovedW35Definitions(){
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools");
  if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))throw new Error("Tools state is unavailable.");
  const current=doc.state as ToolsState;
  const next=withApprovedW35Definitions(current);
  if(!changed(current.standards,next.standards)&&!changed(current.checklists,next.checklists))return next;
  const saved=await saveSharedDocument("tools",next,doc.revision,"House OS · W3.5 approved Standards");
  if(saved.ok)return next;
 }
 throw new Error("Standards state changed on another device. Try again.");
}

async function toolsState(){const tools=await ensureApprovedW35Definitions();return tools as ToolsState;}

export async function currentStayoverSources(){
 await ensureApprovedW35Definitions();
 const today=await getCanonicalCloudbedsToday();
 const sources=stayoverConditionSources(today.data.inHouse,today.data.housekeeping,today.data.date,today.data.property?.id).map(source=>{
  const mapping=mapCloudbedsUnit(source.roomID,source.roomName);
  return{...source,houseRoomId:mapping.houseRoomId||null,mappingConfidence:mapping.confidence};
 });
 return{date:today.data.date,sync:today.sync,sources};
}

async function saveMaintenanceTicket(ticket:MaintenanceTicket, includeCompleted=false){
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools");
  if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))throw new Error("Tools state is unavailable.");
  const current=withApprovedW35Definitions(doc.state as ToolsState) as ToolsState;
  const duplicate=current.maintenanceTickets.find(existing=>(includeCompleted||activeTicket(existing))&&existing.sourceRequirementId===ticket.sourceRequirementId&&existing.problemClass===ticket.problemClass);
  if(duplicate)return duplicate;
  const saved=await saveSharedDocument("tools",{...current,maintenanceTickets:[...current.maintenanceTickets,ticket]},doc.revision,"House OS · W3.5 condition defect");
  if(saved.ok)return ticket;
 }
 throw new Error("Maintenance state changed on another device. Try again.");
}

async function linkRequirements(condition:Requirement,ticket:MaintenanceTicket){
 const queue=await getRequirementQueue();
 let maintenance=queue.find(row=>row.source==="MAINTENANCE"&&row.sourceRef===ticket.id)||null;
 if(!maintenance)return{condition,maintenance:null};
 const conditionLinks=[...new Set([...(condition.relatedRequirementIds||[]),maintenance.id])];
 const maintenanceLinks=[...new Set([...(maintenance.relatedRequirementIds||[]),condition.id])];
 if(!changed(conditionLinks,condition.relatedRequirementIds||[])&&!changed(maintenanceLinks,maintenance.relatedRequirementIds||[]))return{condition,maintenance};
 const savedCondition=await upsertRequirement({...condition,relatedRequirementIds:conditionLinks,updatedAt:new Date().toISOString()});
 maintenance=await upsertRequirement({...maintenance,relatedRequirementIds:maintenanceLinks,updatedAt:new Date().toISOString()});
 return{condition:savedCondition,maintenance};
}

export async function reportBathroomFailure(input:{observationId?:string;location:string;roomId?:string;problemClass:BathroomFailureClass;detail:string;actor:{id:string;name:string}}){
 await toolsState();
 const failure=validateBathroomFailure(input);
 const observationId=input.observationId?.trim()||randomUUID();
 const stamp=new Date().toISOString();
 const candidate=bathroomRequirement({id:randomUUID(),propertyId:PROPERTY_ID,observationId,location:failure.location,problemClass:failure.problemClass,detail:failure.detail,roomId:input.roomId?.trim()||undefined,createdAt:stamp});
 const saved=await createRequirementIfAbsent(candidate);
 let condition=saved.requirement;
 if(condition.observation!==candidate.observation)throw Error('This observation was already recorded with different details. Review the saved report.');
 let ticket:MaintenanceTicket|null=null,maintenanceRequirement:Requirement|null=null;
 const impact=bathroomFailureImpact(failure.problemClass);
 if(impact!=="SERVICE_RECOVERY"){
  ticket=await saveMaintenanceTicket({id:`maint-condition-${randomUUID()}`,title:`Bathroom condition defect · ${failure.location}`,area:failure.location,assetId:input.roomId?.trim()||undefined,problemClass:failure.problemClass,severity:failure.priority==="CRITICAL"?"CRITICAL":failure.priority==="HIGH"?"URGENT":"NORMAL",owner:"Maintenance",status:"OPEN",reportedAt:stamp,due:"",detail:failure.detail,evidence:[],requiredOutcome:impact==="BLOCKING_MAINTENANCE"?"Repair and verify the blocking defect; bathroom condition still requires a physical re-check before acceptance.":"Repair and verify the non-blocking defect without hiding the bathroom condition record.",sourceRequirementId:condition.id,sourceWorkId:condition.id,defectImpact:impact==="BLOCKING_MAINTENANCE"?"BLOCKING":"NON_BLOCKING",discoveredBy:input.actor.name},true);
  const linked=await linkRequirements(condition,ticket);condition=linked.condition;maintenanceRequirement=linked.maintenance;
 }
 // Older releases stored this event under a random ID. Preserve that original receipt.
 const previouslyRecorded=!saved.created&&(await listOperationalEvents({requirementId:condition.id,limit:1000}))
  .some(event=>event.eventType==='BATHROOM_CONDITION_FAILED'&&event.sourceRef===candidate.sourceRef);
 if(!previouslyRecorded)await appendOperationalEventOnce({id:condition.id,propertyId:PROPERTY_ID,eventType:"BATHROOM_CONDITION_FAILED",source:"HOUSE_OS",sourceRef:candidate.sourceRef,entityType:condition.subjectType,entityId:condition.subjectId,requirementId:condition.id,personId:condition.assignedPersonId,actor:input.actor.name,correlationId:condition.key,payload:{operationId:observationId,location:failure.location,problemClass:failure.problemClass,impact,detail:failure.detail,maintenanceTicketId:ticket?.id||null,maintenanceRequirementId:maintenanceRequirement?.id||null,requiresPhysicalRecheck:true}},'replayed-operation');
 return{condition,ticket,maintenanceRequirement,impact,observationId};
}

export async function verifyBathroomCondition(input:{requirementId:string;note:string;actor:{id:string;name:string}}){
 const detail=await getRequirementDetail(input.requirementId);if(!detail||detail.policy.standardId!=="std-bathroom")throw new Error("Bathroom condition Requirement not found.");
 if(detail.status==="VERIFIED")return detail;
 if(detail.status==="BLOCKED"||detail.status==="WAITING_DEPENDENCY")throw new Error("Bathroom condition is still blocked. Resolve the blocker before physical re-verification.");
 const tools=await toolsState();
 const blockers=activeBlockingConditionTickets(detail.id,tools.maintenanceTickets);
 if(blockers.length)throw new Error(`Bathroom acceptance is blocked by ${blockers.length} unresolved Maintenance defect(s). Repair must be VERIFIED/CLOSED, then the bathroom must be physically re-checked.`);
 const note=input.note.trim();if(note.length<6)throw new Error("Physical bathroom re-verification requires a specific inspection note.");
 const stamp=new Date().toISOString();
 const saved=await upsertRequirement({...detail,status:"VERIFIED",verification:{result:"VERIFIED",verifiedAt:stamp,verifiedBy:input.actor.name,verifiedByUserId:input.actor.id,...await humanVerificationAttribution()},satisfiedAt:stamp,updatedAt:stamp});
 await appendOperationalEvent({propertyId:saved.propertyId,eventType:"BATHROOM_CONDITION_VERIFIED",source:"HOUSE_OS",sourceRef:saved.sourceRef,entityType:saved.subjectType,entityId:saved.subjectId,requirementId:saved.id,personId:saved.assignedPersonId,actor:input.actor.name,correlationId:saved.key,payload:{note,physicalRecheck:true,blockingMaintenanceRemaining:0}});
 return saved;
}

export async function openManualStayoverRequirement(input:{sourceRef:string;actor:{id:string;name:string}}){
 const tools=await toolsState();
 const snapshot=await currentStayoverSources();
 const source=snapshot.sources.find(row=>row.sourceRef===input.sourceRef);if(!source)throw new Error("Current Cloudbeds stayover source not found. Refresh before acting.");
 const roomId=source.houseRoomId;if(source.mappingConfidence==="UNMAPPED"||!roomId)throw new Error(`Cloudbeds unit ${source.roomName} is not mapped to an exact House OS physical room. Front Desk reconciliation is required before Cleaning work.`);
 const candidate=stayoverRequirementCandidates(source,tools).find(row=>row.policy.standardId==="std-stayover-clean"&&row.policy.standardVersion===2);if(!candidate)throw new Error("This stayover is not eligible under the published daily operating rule.");
 const requirements=await listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true});if(housekeepingGovernanceMigrationPending(candidate,requirements))throw new Error("The published stayover policy is awaiting its approved governance migration. No duplicate Requirement was created.");
 const existing=await getRequirementByKey(candidate.key);const requirement=existing||await upsertRequirement(candidate);
 if(!existing)await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"STAYOVER_REQUIREMENT_OPENED",source:"HOUSE_OS",sourceRef:source.sourceRef,entityType:"ROOM",entityId:requirement.subjectId,requirementId:requirement.id,actor:input.actor.name,correlationId:requirement.key,payload:{publishedDailyCadence:true,guestName:source.guestName,roomName:source.roomName,housekeepingCondition:source.housekeepingCondition}});
 return{requirement,source};
}

export async function submitStayoverCondition(input:{requirementId:string;note:string;actor:{id:string;name:string}}){
 const requirement=await getRequirementDetail(input.requirementId);if(!requirement||requirement.policy.standardId!=="std-stayover-clean"||requirement.policy.standardVersion!==2)throw new Error("Current governed stayover Requirement not found.");
 if(requirement.status==="BLOCKED"||requirement.status==="WAITING_DEPENDENCY")throw new Error("Stayover condition remains blocked. Record what changed before submitting completion evidence.");
 const note=input.note.trim();if(note.length<6)throw new Error("Submitting stayover work requires a specific inspection note.");
 const stamp=new Date().toISOString(),event=await appendOperationalEvent({propertyId:requirement.propertyId,eventType:"STAYOVER_CONDITION_SUBMITTED",source:"HOUSE_OS",sourceRef:requirement.sourceRef,entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,actor:input.actor.name,correlationId:requirement.key,payload:{note,submittedByUserId:input.actor.id,inspectionEvidence:true,physicalConditionAsserted:true}});
 return upsertRequirement({...requirement,status:"WAITING_VERIFICATION",evidenceIds:[...new Set([...requirement.evidenceIds,event.id])],verification:undefined,satisfiedAt:undefined,updatedAt:stamp});
}

export async function recordStayoverDisposition(input:{requirementId:string;disposition:StayoverDisposition;note:string;actor:{id:string;name:string}}){
 const requirement=await getRequirementDetail(input.requirementId);if(!requirement||requirement.policy.standardId!=="std-stayover-clean")throw new Error("Stayover Requirement not found.");
 if(requirement.status==="VERIFIED")throw new Error("A verified stayover Requirement cannot be replaced by an exception disposition. Open the next legitimate obligation instead.");
 const disposition=validateStayoverDisposition(input);
 const result=await applyRequirementLifecycleAction(requirement.id,{type:"BLOCK",blocker:`${disposition.blocker} · ${disposition.note}`,impact:"The published stayover acceptance condition was not fully achieved on this attempt.",attemptedActions:["Stayover service was presented or attempted at the occupied guest space."],recommendedNext:disposition.recommendedNext,neededUnblocker:"Guest permission/access or a changed physical access condition."},input.actor);
 await appendOperationalEvent({propertyId:requirement.propertyId,eventType:"STAYOVER_SERVICE_DISPOSITION",source:"HOUSE_OS",sourceRef:requirement.sourceRef,entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,personId:requirement.assignedPersonId,actor:input.actor.name,correlationId:requirement.key,payload:{disposition:input.disposition,note:disposition.note,countsAsStaffFailure:false,fullConditionAchieved:false}});
 return result.requirement;
}

export async function reportStayoverDefect(input:{requirementId:string;impact:TurnoverDefectImpact;problemClass:TurnoverDefectClass;detail:string;actor:{id:string;name:string}}){
 const requirement=await getRequirementDetail(input.requirementId);if(!requirement||requirement.policy.standardId!=="std-stayover-clean")throw new Error("Stayover Requirement not found.");
 if(requirement.status==="VERIFIED")throw new Error("A verified stayover Requirement cannot receive a new defect. Open the next legitimate obligation instead.");
 const defect=validateTurnoverDefect({impact:input.impact,problemClass:input.problemClass,detail:input.detail});
 const stamp=new Date().toISOString();
 const ticket=await saveMaintenanceTicket({id:`maint-stayover-${randomUUID()}`,title:`Stayover defect · ${requirement.roomId||requirement.subjectId}`,area:requirement.roomId||requirement.subjectId,assetId:requirement.roomId,problemClass:defect.problemClass,severity:defect.severity,owner:"Maintenance",status:"OPEN",reportedAt:stamp,due:defect.impact==="BLOCKING"?(requirement.deadline||""):"",detail:defect.detail,evidence:[],requiredOutcome:defect.impact==="BLOCKING"?"Repair and verify the blocking defect; Cleaning must then physically re-check the occupied space before stayover completion.":"Repair and verify the non-blocking defect without hiding the stayover condition obligation.",sourceRequirementId:requirement.id,sourceWorkId:requirement.id,defectImpact:defect.impact,discoveredBy:input.actor.name});
 const linked=await linkRequirements(requirement,ticket);
 let effective=linked.condition;
 if(defect.impact==="BLOCKING"){
  const blocked=await applyRequirementLifecycleAction(requirement.id,{type:"BLOCK",blocker:`Blocking Maintenance defect · ${defect.problemClass.replaceAll("_"," ")} · ${defect.detail}`,impact:"The published stayover acceptance condition cannot be asserted while the blocking defect remains unresolved.",attemptedActions:["Defect was observed during occupied-space service and routed to Maintenance."],recommendedNext:"Maintenance repairs and verifies the defect; Cleaning then physically re-checks the stayover condition.",neededUnblocker:"Maintenance defect VERIFIED/CLOSED plus changed physical condition recorded before re-check."},input.actor);
  effective=blocked.requirement;
 }
 await appendOperationalEvent({propertyId:requirement.propertyId,eventType:"STAYOVER_DEFECT_REPORTED",source:"HOUSE_OS",sourceRef:requirement.sourceRef,entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,personId:requirement.assignedPersonId,actor:input.actor.name,correlationId:requirement.key,payload:{impact:defect.impact,problemClass:defect.problemClass,detail:defect.detail,maintenanceTicketId:ticket.id,maintenanceRequirementId:linked.maintenance?.id||null,requiresPhysicalRecheck:defect.impact==="BLOCKING"}});
 return{requirement:effective,ticket,maintenanceRequirement:linked.maintenance,readyAllowed:defect.impact==="NON_BLOCKING"};
}

export async function resumeStayoverRequirement(input:{requirementId:string;note:string;actor:{id:string;name:string}}){
 const requirement=await getRequirementDetail(input.requirementId);if(!requirement||requirement.policy.standardId!=="std-stayover-clean")throw new Error("Stayover Requirement not found.");
 if(requirement.status==="VERIFIED")return requirement;
 if(requirement.status!=="BLOCKED")throw new Error("Stayover Requirement is not currently blocked.");
 const tools=await toolsState();const blockers=activeBlockingConditionTickets(requirement.id,tools.maintenanceTickets);if(blockers.length)throw new Error("Stayover condition still has unresolved blocking Maintenance work. Repair must be VERIFIED/CLOSED before resuming Cleaning.");
 const note=input.note.trim();if(note.length<6)throw new Error("Resuming stayover work requires the changed condition to be recorded.");
 const result=await applyRequirementLifecycleAction(requirement.id,{type:"UNBLOCK",note},input.actor);
 await appendOperationalEvent({propertyId:requirement.propertyId,eventType:"STAYOVER_SERVICE_RESUMED",source:"HOUSE_OS",sourceRef:requirement.sourceRef,entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,personId:result.requirement.assignedPersonId,actor:input.actor.name,correlationId:requirement.key,payload:{note,blockingMaintenanceRemaining:0}});
 return result.requirement;
}

export async function verifyStayoverCondition(input:{requirementId:string;note:string;actor:{id:string;name:string}}){
 const requirement=await getRequirementDetail(input.requirementId);if(!requirement||requirement.policy.standardId!=="std-stayover-clean")throw new Error("Stayover Requirement not found.");
 if(requirement.status==="VERIFIED")return requirement;
 if(requirement.status==="BLOCKED"||requirement.status==="WAITING_DEPENDENCY")throw new Error("Stayover condition is still explicitly limited/blocked. Record what changed before asserting completion.");
 const submissions=(await listOperationalEvents({requirementId:requirement.id,limit:100})).filter(event=>event.eventType==="STAYOVER_CONDITION_SUBMITTED");const latest=submissions[0],submittedBy=latest?.payload&&typeof latest.payload==="object"&&!Array.isArray(latest.payload)?String((latest.payload as Record<string,unknown>).submittedByUserId||""):"";
 if(requirement.policy.standardVersion===2)validateStayoverIndependentVerification({status:requirement.status,evidenceIds:requirement.evidenceIds,independentVerification:requirement.policy.independentVerification,submittedByUserId:submittedBy,verifierUserId:input.actor.id});
 const tools=await toolsState();const blockers=activeBlockingConditionTickets(requirement.id,tools.maintenanceTickets);if(blockers.length)throw new Error("Stayover condition has an unresolved blocking Maintenance defect. Repair and verify it, then physically re-check the occupied space.");
 const note=input.note.trim();if(note.length<6)throw new Error("Stayover verification requires a specific condition note.");
 const stamp=new Date().toISOString();const saved=await upsertRequirement({...requirement,status:"VERIFIED",verification:{result:"VERIFIED",verifiedAt:stamp,verifiedBy:input.actor.name,verifiedByUserId:input.actor.id,...await humanVerificationAttribution()},satisfiedAt:stamp,updatedAt:stamp});
 await appendOperationalEvent({propertyId:saved.propertyId,eventType:"STAYOVER_CONDITION_VERIFIED",source:"HOUSE_OS",sourceRef:saved.sourceRef,entityType:saved.subjectType,entityId:saved.subjectId,requirementId:saved.id,personId:saved.assignedPersonId,actor:input.actor.name,correlationId:saved.key,payload:{note,physicalConditionAsserted:true}});
 return saved;
}

export async function activeW35Requirements(){await ensureApprovedW35Definitions();return(await getCurrentRequirementPopulation()).current.filter(row=>["std-bathroom","std-stayover-clean"].includes(row.policy.standardId||""));}
