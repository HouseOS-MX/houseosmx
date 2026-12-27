import {currentHumanAttribution,withHumanAttribution} from '@/server/human-attribution-context';
import {readCurrentHouseFields,readToolsFields} from '@/server/operational-read-projections';
import {measureActionPhase,withHousekeepingActionTiming} from "@/server/action-timing";
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {roomMoveBlockContext,roomMoveHandledByTurnover} from '@/domain/room-move-handoff';
import {applyHousekeepingWorkAction,type HousekeepingWorkAction} from "@/domain/housekeeping-workflow";
import {activeBlockingTurnoverDefects} from "@/domain/housekeeping-defects";
import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {missingInspectionChecks,acceptanceCriteriaFor} from "@/domain/private-room-inspection";
import {missingTurnoverAcceptanceCriteria,normalizeTurnoverAcceptanceCriteria,type TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";
import {planDormReview,readDormDay} from '@/server/dorm-inspection';
import {DORM_STANDARD} from '@/domain/turnover-acceptance';
import {inspectionRoom,turnoverStandardFor} from "@/domain/turnover-room-standard";
import type {ToolsState} from "@/domain/tools";
import {explicitPersonForAuthUser} from "@/domain/person-auth-binding";
import {activeRequirement} from "@/domain/requirement";
import {applyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {appendOperationalEvent} from "@/server/binding-store";
import {getCurrentRequirementPopulation} from "@/server/current-requirement-demand";
import {getCloudbedsOperationsContext} from "@/server/cloudbeds-operations";
import {getSharedDocument,getSharedDocumentsRaw,saveSharedDocument,sessionUser,type SharedDocument} from "@/server/house-store";
import {syncCloudbedsHousekeepingCandidates} from "@/server/requirement-engine";
import {applyRequirementLifecycleAction} from "@/server/requirement-lifecycle-service";
import {getRequirementLifecycleControl,controlsFromLifecycleDocument,REQUIREMENT_LIFECYCLE_SCOPE} from "@/server/requirement-lifecycle-store";
import {setHousekeepingAction} from "@/server/action-timing";
import {authorizeDataAccess} from '@/server/data-access';
import {roomMovePhysicalReconciled} from '@/domain/room-move-physical-reconciliation';
import {commitRoomMoveDocuments,type RoomMoveWrite} from '@/server/house-store';
import {canReadHousekeepingWork} from '@/server/housekeeping-read-access';
import {canonicalHousekeepingActionDateAllowed} from '@/domain/housekeeping-day-view';
import {sourceAge,LIVE_REFRESH_MS} from '@/server/live-source-policy';
import {trainingContextForQueue,trainingInspectionAllowed,type TurnoverTrainingContext} from '@/domain/turnover-training';
import {TURNOVER_TRAINING_SCOPE} from '@/server/turnover-training';
import {readHousekeepingWorkRecords} from '@/server/housekeeping-work-readback';

export const runtime="nodejs";
export const dynamic="force-dynamic";

type Action=HousekeepingWorkAction;
const actionPermission=(action:Action)=>action==="START"?"CLEANING_START" as const:action==="SUBMIT"?"CLEANING_SUBMIT" as const:action==="VERIFY"?"BED_READY_VERIFY" as const:"BED_READY_REJECT" as const;
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
/** Targeted canonical readback; an advanced revision requires full gap recovery. */
export async function GET(request:Request){
 const auth=await authorizeDataAccess(['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW']);if('response' in auth)return auth.response;
 const url=new URL(request.url),date=url.searchParams.get('date'),ids=[...new Set(url.searchParams.getAll('id'))],revision=Number(url.searchParams.get('revision'));
 if(url.searchParams.has('propertyId')&&url.searchParams.get('propertyId')!==PROPERTY_ID)return new Response(null,{status:403});
 if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!ids.length||ids.length>32||ids.some(id=>!id||id.length>200)||!url.searchParams.has('revision')||!Number.isSafeInteger(revision)||revision<0)return Response.json({error:'A date, bounded work IDs and canonical revision are required.'},{status:400});
 if(!await canReadHousekeepingWork(auth.profile,date))return Response.json({error:'Current verification work is unavailable or not authorized.'},{status:403});
 const scope=cloudbedsWorkScope(date),doc=await readHousekeepingWorkRecords(date,ids);
 if((doc?.revision??0)!==revision)return Response.json({revision:doc?.revision??0,reset:true},{status:409,headers:{'cache-control':'no-store'}});
 const state=normalizeCloudbedsWorkRecord(doc?.state);
 return Response.json({scope,revision,state:Object.fromEntries(ids.filter(id=>state[id]).map(id=>[id,state[id]])),removedIds:ids.filter(id=>!state[id]),updatedAt:doc?.updatedAt??null,updatedBy:doc?.updatedBy??null},{headers:{'cache-control':'no-store'}});
}
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}

async function commitWorkState(date:string,item:CloudbedsWorkItem,action:Action,actorName:string,reason?:string,acceptanceCriteria?:readonly TurnoverAcceptanceCriterionId[],initialDocument?:SharedDocument|null,physicalAssertions?:RoomMoveWrite[],training?:{item:CloudbedsWorkItem;context:TurnoverTrainingContext}){
 const scope=cloudbedsWorkScope(date),workId=item.id;
 for(let attempt=0;attempt<3;attempt++){
  const currentDoc=attempt===0&&initialDocument!==undefined?initialDocument:await measureActionPhase("work_read",()=>getSharedDocument(scope)),record=normalizeCloudbedsWorkRecord(currentDoc?.state),stored=record[workId]??{status:"OPEN",evidence:[]};
  const current=effectiveCloudbedsWorkState(item,stored);
  // A retry can finish Requirement confirmation after a durable Cleaning save.
  // Keep the original actor/timestamp and all canonical guards; never repeat VERIFY.
  if(current.updatedBy===actorName&&((action==="START"&&current.status==="IN_PROGRESS")||(action==="SUBMIT"&&current.status==="SUBMITTED"))){
   // An idempotent response has no CAS to validate a seed; confirm it with a fresh read.
   if(attempt===0&&initialDocument!==undefined){initialDocument=undefined;attempt--;continue;}
   return{previous:current,next:current,revision:currentDoc?.revision||0};
  }
  const next=applyHousekeepingWorkAction(current,action,actorName,reason,new Date().toISOString(),acceptanceCriteria,training,turnoverStandardFor(item));
  if(physicalAssertions){
   let saved;try{saved=await commitRoomMoveDocuments([{scope,state:{...record,[workId]:next},expectedRevision:currentDoc?.revision||0},...physicalAssertions],actorName);}catch{throw Object.assign(Error('Physical-work save outcome is uncertain. Review saved work before any explicit retry; this action was not replayed.'),{committedUnknown:true});}
   if(!saved.ok)throw Error('Physical source, reconciliation or work changed. Refresh and review; this action was not replayed.');
   return{previous:current,next,revision:(currentDoc?.revision||0)+1};
  }
  const saved=await measureActionPhase("work_cas",()=>saveSharedDocument(scope,{...record,[workId]:next},currentDoc?.revision||0,actorName));
  if(saved.ok)return{previous:current,next,revision:saved.document.revision};
 }
 throw new Error("Housekeeping work changed on another device. Try again.");
}

async function postUntimed(request:Request){
 const user=await measureActionPhase("actor",actor);if(!user)return Response.json({error:"Authentication required."},{status:401});
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Housekeeping action body is required."},{status:400});
 const row=body as Record<string,unknown>,date=typeof row.date==="string"?row.date.trim():"",workId=typeof row.workId==="string"?row.workId.trim():"",rawAction=typeof row.action==="string"?row.action:"",reason=typeof row.reason==="string"?row.reason.trim():undefined;
 const action:Action|null=rawAction==="START"||rawAction==="SUBMIT"||rawAction==="VERIFY"||rawAction==="REJECT"?rawAction:null;
 if(!date||!workId||!action)return Response.json({error:"date, workId and START, SUBMIT, VERIFY or REJECT action are required."},{status:400});
 setHousekeepingAction(action);
 if(action==="REJECT"&&!reason)return Response.json({error:"REJECT requires the failed acceptance criterion or reason."},{status:400});
 const permission=actionPermission(action),profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPermission(profile,permission)||!hasPropertyAccess(profile,PROPERTY_ID))return permissionDenied(permission);
 // Read canonical bindings without reconciling unrelated house work on every tap.
 const [operations,houseDoc,toolsDoc,documents]=await Promise.all([
  measureActionPhase("cloudbeds_queue",getCloudbedsOperationsContext),
  // Reuse the installed fixed House projection: one JSON traversal, without
  // downloading audit history or repeatedly detoasting it for each field.
  measureActionPhase("house_controls",()=>readCurrentHouseFields(["operatingDate","guestCases","tasks","rooms","roomControls"],{overviewProjection:true})),
  measureActionPhase("person_tools",()=>readToolsFields(["people","maintenanceTickets","standards","checklists","scheduleAssignments"])),
  measureActionPhase("person_tools_work_lifecycle",()=>getSharedDocumentsRaw([cloudbedsWorkScope(date),REQUIREMENT_LIFECYCLE_SCOPE])),
  // Same request-scoped actor used by the durable write and verification event.
  measureActionPhase("inspection_identity",currentHumanAttribution),
 ]);
 const {queue,today}=operations,workDocument=documents.get(cloudbedsWorkScope(date))||null;
 let lifecycleDocument=documents.get(REQUIREMENT_LIFECYCLE_SCOPE)||null;
 if(queue.sourceFreshness!=="LIVE"||queue.housekeepingAvailable!==true)return Response.json({error:"Current Cloudbeds Housekeeping source is unavailable. Refresh before acting."},{status:409});
 if(queue.date!==date)return Response.json({error:`Housekeeping action is for operating date ${date}, but current Cloudbeds work is ${queue.date}. Refresh before acting.`},{status:409});
 if(!canonicalHousekeepingActionDateAllowed(date)||sourceAge(queue.asOf)>LIVE_REFRESH_MS)return Response.json({error:'Current canonical Housekeeping date/source is unavailable. Refresh before acting.'},{status:409});
 const item=[...queue.turnover,...queue.arrivalReadiness].find(candidate=>candidate.id===workId);if(!item||item.kind!=="TURNOVER"||item.ownerFunction!=="Cleaning")return Response.json({error:"This Cloudbeds record is not an active Cleaning turnover."},{status:404});
 const standard=turnoverStandardFor(item);
 const checklist=acceptanceCriteriaFor(standard);
 const acceptanceCriteria=action==="VERIFY"?normalizeTurnoverAcceptanceCriteria(row.acceptanceCriteria,standard):undefined;
 if(action==="VERIFY"){
  const missing=missingInspectionChecks(acceptanceCriteria,standard);
  if(missing.length)return Response.json({error:`VERIFIED READY requires all ${checklist.length} physical acceptance checks. Missing: ${missing.slice(0,3).map(item=>item.label).join("; ")}${missing.length>3?` and ${missing.length-3} more`:""}.`,acceptanceStandard:standard,missingAcceptanceCriteria:missing},{status:400});
 }
 if(item.entryHold)return Response.json({error:'Do not enter. Cloudbeds reports '+item.entryHold+'. Front Desk must confirm clearance before work resumes.'},{status:409});
 if(item.confirmedCheckIn||item.roomOccupied===true)return Response.json({error:"Cloudbeds reports this unit as occupied. Front Desk must reconcile physical release before turnover work."},{status:409});
 if(item.workReleased===false){
  const error=item.releaseState==="LATE_CHECKOUT_HOLD"?`Turnover is held by an approved late checkout until ${item.departureReleaseTime||"the approved release time"}. Cleaning cannot start or advance this bed until Cloudbeds confirms the guest has departed.`:`The approved late-checkout time${item.departureReleaseTime?` (${item.departureReleaseTime})`:""} has ended, but Cloudbeds still shows the guest checked in. Front Desk must confirm/reconcile departure before Cleaning can start or advance this bed.`;
  return Response.json({error,releaseState:item.releaseState||null,departureReleaseTime:item.departureReleaseTime||null,reservationID:item.reservationID,workId:item.id},{status:409,headers:{"cache-control":"no-store"}});
 }
 const guestCases=houseDoc?.state&&typeof houseDoc.state==="object"&&!Array.isArray(houseDoc.state)&&Array.isArray((houseDoc.state as Record<string,unknown>).guestCases)?(houseDoc.state as {guestCases:Parameters<typeof openBedBlockUnitIds>[0]}).guestCases:[];
 const physicalContext=roomMoveBlockContext(queue,normalizeCloudbedsWorkRecord(workDocument?.state));
 const unitCases=guestCases.filter(row=>row.blockedUnitIds?.includes(item.roomID!));
 const reconciled=unitCases.filter(row=>roomMovePhysicalReconciled(row,physicalContext));
 const bridged=reconciled.length>0||unitCases.some(row=>roomMoveHandledByTurnover(row,physicalContext));
 const blocked=openBedBlockUnitIds(guestCases,physicalContext);if(item.roomBlocked||item.roomID&&blocked.has(item.roomID))return Response.json({error:"This physical unit is blocked and cannot enter the cleaning/ready workflow until Front Desk reconciles the room block or bed-assignment discrepancy."},{status:409});
 const requirementSourceRef=cloudbedsRequirementSourceRef(item);
 const inspecting=action==='VERIFY'||action==='REJECT';
 if(inspecting&&row.expectedSourceRef!==undefined&&row.expectedSourceRef!==requirementSourceRef)
  return Response.json({refreshInspection:true,error:'This bed has a new turnover. Review the current inspection before saving.'},{status:409});
 const physical=effectiveCloudbedsWorkState(item,physicalContext.work[item.id]??{status:'OPEN',evidence:[]});
 if(inspecting&&physical.status==='VERIFIED'&&physical.acceptance
  &&physical.verifier&&physical.acceptance.verifiedBy===physical.verifier&&Number.isFinite(Date.parse(physical.acceptance.verifiedAt))
  &&!missingTurnoverAcceptanceCriteria(physical.acceptance.criteria,physical.acceptance.standard).length)
  return Response.json({refreshInspection:true,alreadyInspected:true,error:'A complete inspection is already saved for this bed. No second inspection was recorded.'},{status:409});
 const tools=toolsDoc?.state&&typeof toolsDoc.state==="object"&&!Array.isArray(toolsDoc.state)?toolsDoc.state as Partial<ToolsState>:{};
 const population=await measureActionPhase("requirement_read",()=>getCurrentRequirementPopulation({sourceRefs:[requirementSourceRef],queue,today,workDocument,controls:controlsFromLifecycleDocument(lifecycleDocument),runtime:(houseDoc?.state||{}) as Partial<import("@/domain/types").RuntimeState>,tools}));
 if(!population.sourceEstablished)return Response.json({error:"Current turnover demand cannot be established from the canonical source and work state. Refresh before acting."},{status:409});
 const bound=population.current.find(candidate=>candidate.source==="CLOUDBEDS"&&candidate.sourceRef===requirementSourceRef&&!candidate.policy.creationIssue)
  ||population.selectedTurnoverActions?.find(candidate=>candidate.sourceRef===requirementSourceRef);
 if(!bound)return Response.json({error:"Canonical Requirement binding is unavailable for this turnover. House OS will not execute work outside the Requirement engine."},{status:409});
 let control=population.controls[bound.id]||null;
 const requirement=applyRequirementLifecycle(bound,control);
 const retainedRequirement=population.retainedRequirements.find(candidate=>candidate.id===bound.id);
 if(!retainedRequirement)return Response.json({error:"Canonical retained Requirement backing is unavailable."},{status:409});
 // The retained requirement can be auto-verified without a physical pass.
 // Only the live, exact-unit projection can authorize an inspection in that case.
 // The transition below still requires submitted work or a valid inspection window.
 const demand=bound.currentDemand;
 const freshInspection=inspecting&&reconciled.length===0&&retainedRequirement.status==='VERIFIED'
  &&retainedRequirement.sourceRef===requirementSourceRef&&demand?.projectionOnly&&demand.storedStatus==='VERIFIED'
  &&demand.sourceRef===requirementSourceRef&&item.roomID&&demand.unitId===item.roomID
  &&!demand.physicalExecutionBlocked&&demand.workStatus===physical.status&&physical.status!=='VERIFIED'
  &&item.roomOccupied===false&&item.roomBlocked===false&&item.workReleased===true&&item.releaseState==='RELEASED'
  &&['EXACT_ID','EXACT_LABEL'].includes(item.mappingConfidence||'')
  &&(item.readinessReason!=='ROOM_MOVE'||(item.roomMoveVacancyConfirmed===true&&item.roomMoveId
   &&item.previousRoomIDs?.includes(item.roomID)&&requirementSourceRef===item.id+':move:'+item.roomMoveId))
  &&!control?.block&&!control?.dispute&&!control?.deferral&&!control?.dependencyIds?.length&&!control?.statusOverride;
 const mismatchedProof=guestCases.some(row=>{const proof=row.roomMovePhysicalReconciliations?.at(-1);
  return proof?.workId===item.id&&proof.requirementId!==retainedRequirement.id;});
 if(bridged&&((!activeRequirement(retainedRequirement)&&!freshInspection)||mismatchedProof))
  return Response.json({refreshInspection:true,error:'This turnover is no longer available for that action. Check the current bed and inspection history.'},{status:409});
 if(!activeRequirement(requirement))return Response.json({error:"The canonical Requirement is closed. Refresh before acting."},{status:409});
 const personId=explicitPersonForAuthUser(tools.people||[],user.id,user.userCode)?.id||null;
 const cleaningAction=action==="START"||action==="SUBMIT";
 if(bridged&&([(houseDoc?.state as {rooms?:Record<string,string>})?.rooms?.[item.houseRoomId!],(houseDoc?.state as {roomControls?:Record<string,{status?:string}>})?.roomControls?.[item.houseRoomId!]?.status].some(status=>['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(status||''))||activeBlockingTurnoverDefects(tools.maintenanceTickets||[],workId).length))return Response.json({error:'An independent physical/Maintenance hold remains.'},{status:409});
 if(cleaningAction&&requirement.assignedPersonId&&personId!==requirement.assignedPersonId&&!(profile&&hasPermission(profile,"HOUSEKEEPING_REASSIGN")))return Response.json({error:"This turnover is assigned to another person."},{status:403});
 if(action==="VERIFY"){
  const blockers=activeBlockingTurnoverDefects(tools.maintenanceTickets||[],workId);
  if(blockers.length)return Response.json({error:`VERIFIED READY is blocked by ${blockers.length} unresolved Maintenance defect${blockers.length===1?"":"s"}. Maintenance must resolve the defect, then Front Desk must physically re-verify the bed.`,blockingMaintenanceIds:blockers.map(ticket=>ticket.id)},{status:409});
 }

 if(action==="START"){
  try{
   if(!control?.firstAcknowledgedAt){const result=await measureActionPhase("lifecycle_acknowledge",()=>applyRequirementLifecycleAction(requirement.id,{type:"ACKNOWLEDGE"},{id:user.id,name:user.displayName},{retainedRequirement,document:lifecycleDocument}));control=result.control;lifecycleDocument=result.document??null;}
   if(!control?.firstActionAt){const result=await measureActionPhase("lifecycle_start",()=>applyRequirementLifecycleAction(requirement.id,{type:"START_ACTION",action:`Housekeeping started physical turnover work · ${item.houseRoomName||item.roomName||item.roomID||item.id}`},{id:user.id,name:user.displayName},{retainedRequirement,document:lifecycleDocument}));control=result.control;lifecycleDocument=result.document??null;}
  }catch(error){return Response.json({error:error instanceof Error?error.message:"Requirement action could not be recorded."},{status:503})}
 }
 let transition:{previous:CloudbedsWorkState;next:CloudbedsWorkState;revision:number};
 const trainingContext=trainingContextForQueue(queue);
 const storedWork=normalizeCloudbedsWorkRecord(workDocument?.state)[workId]??{status:'OPEN' as const,evidence:[]};
 const roomHolds=houseDoc?.state as {operatingDate?:string;rooms?:Record<string,string>;roomControls?:Record<string,{status?:string}>}|undefined;
 const trainingHouseHold=Boolean(item.houseRoomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].some(value=>roomHolds?.rooms?.[item.houseRoomId!]===value||roomHolds?.roomControls?.[item.houseRoomId!]?.status===value));
 const trainingInspection=Boolean(houseDoc&&toolsDoc&&today&&roomHolds?.operatingDate===date&&Array.isArray(guestCases)&&Array.isArray(tools.maintenanceTickets)&&!trainingHouseHold&&(action==='VERIFY'||action==='REJECT')&&trainingContext&&trainingInspectionAllowed(item,effectiveCloudbedsWorkState(item,storedWork),trainingContext,new Date(),Boolean(item.roomID&&blocked.has(item.roomID))));
 let dorm:ReturnType<typeof planDormReview>|undefined;
 if(standard===DORM_STANDARD&&(action==='VERIFY'||(action==='REJECT'&&row.dorm))){
  const book=await readDormDay();
  try{
   dorm=planDormReview(book,inspectionRoom(item)!.id,workId,row.dorm,user,action==='VERIFY'?'BED':'FAIL',reason);
  }catch(e){return Response.json({refreshInspection:true,error:(e as Error).message},{status:409});}
 }
 const physicalAssertions=(bridged||trainingInspection)&&today?[{scope:'house',expectedRevision:houseDoc!.revision,assertOnly:true},{scope:today.sync.scope,expectedRevision:today.sync.revision,assertOnly:true},{scope:'tools',expectedRevision:toolsDoc?.revision||0,assertOnly:true},{scope:REQUIREMENT_LIFECYCLE_SCOPE,expectedRevision:lifecycleDocument?.revision||0,assertOnly:true}]:undefined;
 if((bridged||trainingInspection)&&!physicalAssertions)return Response.json({error:'Current physical source backing is unavailable.'},{status:409});
 try{transition=await commitWorkState(date,item,action,user.displayName,reason,acceptanceCriteria,workDocument,physicalAssertions||dorm?[...(physicalAssertions??[]),...(dorm?[dorm.write]:[]),...(trainingInspection?[{scope:TURNOVER_TRAINING_SCOPE,expectedRevision:trainingContext!.revision,assertOnly:true}]:[])]:undefined,trainingInspection?{item,context:trainingContext!}:undefined)}catch(error){const uncertain=Boolean((error as {committedUnknown?:boolean})?.committedUnknown);return Response.json({error:error instanceof Error?error.message:"Housekeeping transition failed.",...(uncertain?{committed:'UNKNOWN'}:{})},{status:uncertain?503:409})}
 try{
  // Complete the existing engine's projection for this turnover before success.
  // Reread after CAS so a later action on this item is never intentionally projected from the earlier state.
  const latest=await measureActionPhase("work_confirmation_read",()=>getSharedDocument(cloudbedsWorkScope(date)));
  const work=normalizeCloudbedsWorkRecord(latest?.state);
  if(work[workId])transition={...transition,next:effectiveCloudbedsWorkState(item,work[workId]),revision:latest?.revision||transition.revision};
  const refreshed=await measureActionPhase("requirement_refresh",()=>syncCloudbedsHousekeepingCandidates({items:[item],workState:{[workId]:transition.next},tools,operatingDate:date}));
  const projected=refreshed.find(candidate=>candidate.id===requirement.id&&candidate.sourceRef===requirementSourceRef);
  if(!projected)throw new Error("The selected canonical Requirement could not be confirmed.");
  const effectiveRequirement=applyRequirementLifecycle(projected,await measureActionPhase("lifecycle_confirmation_read",()=>getRequirementLifecycleControl(requirement.id)));
  if(action==="VERIFY"||action==="REJECT")await measureActionPhase("verification_event",()=>appendOperationalEvent({propertyId:effectiveRequirement.propertyId,eventType:action==="VERIFY"?"TURNOVER_VERIFIED_READY":"TURNOVER_VERIFICATION_REJECTED",source:"HOUSE_OS",sourceRef:requirementSourceRef,entityType:effectiveRequirement.subjectType,entityId:effectiveRequirement.subjectId,requirementId:effectiveRequirement.id,personId:effectiveRequirement.assignedPersonId,actor:user.displayName,correlationId:effectiveRequirement.key,payload:{action,workId,...(dorm?{dormReview:dorm.review}:{}),requirementSourceRef,reservationID:item.reservationID,roomID:item.roomID,houseRoomId:item.houseRoomId||null,roomMoveId:item.roomMoveId||null,assignmentChangedAt:item.assignmentChangedAt||null,previousWorkStatus:transition.previous.status,status:transition.next.status,reason:transition.next.rejectionReason||null,verifier:transition.next.verifier||user.displayName,acceptanceStandard:transition.next.acceptance?.standard||null,acceptanceCriteria:transition.next.acceptance?.criteria||[],verifiedAt:transition.next.acceptance?.verifiedAt||null,requirementId:effectiveRequirement.id,originalCreatedAt:effectiveRequirement.createdAt,deadline:effectiveRequirement.deadline||null}}));
  return Response.json({ok:true,committed:true,workState:transition.next,workRevision:transition.revision,requirement:effectiveRequirement,acceptanceStandard:standard,acceptanceCriteria:checklist},{headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,committed:true,workState:transition.next,workRevision:transition.revision,error:`Cleaning state saved; Requirement confirmation incomplete. Retry confirmation. ${error instanceof Error?error.message:"Confirmation failed."}`},{status:503,headers:{"cache-control":"no-store"}});
 }
}

async function postHandler(request:Request){return withHousekeepingActionTiming(()=>postUntimed(request));}

export const POST=withHumanAttribution(postHandler);
