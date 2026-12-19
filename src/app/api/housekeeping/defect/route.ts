import {withHumanAttribution} from '@/server/human-attribution-context';
import {createHash,randomUUID} from "node:crypto";
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {trainingContextForQueue,bedAwaitsInspection} from '@/domain/turnover-training';
import {effectiveCloudbedsWorkState} from '@/domain/cloudbeds-readiness';
import {cloudbedsRequirementSourceRef,normalizeCloudbedsWorkRecord,cloudbedsWorkScope,workLocation,workTitle} from "@/domain/cloudbeds-work";
import {validateTurnoverDefect,type TurnoverDefectClass,type TurnoverDefectImpact} from "@/domain/housekeeping-defects";
import type {MaintenanceTicket,ToolsState} from "@/domain/tools";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {appendOperationalEvent,appendOperationalEventOnce,upsertRequirement} from "@/server/binding-store";
import {getCurrentRequirementPopulation} from "@/server/current-requirement-demand";
import {getCloudbedsOperationsContext} from "@/server/cloudbeds-operations";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {getRequirementQueue} from "@/server/requirement-engine";

export const runtime="nodejs";
export const dynamic="force-dynamic";

async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
const activeMaintenance=(ticket:MaintenanceTicket)=>!['VERIFIED','CLOSED'].includes(ticket.status);

async function saveTicket(ticket:MaintenanceTicket){
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools");
  if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))throw new Error("Tools state is unavailable.");
  const tools=doc.state as ToolsState;
  const original=tools.maintenanceTickets.find(existing=>existing.id===ticket.id);
  if(original){
   if(original.sourceWorkId!==ticket.sourceWorkId||original.defectImpact!==ticket.defectImpact||original.problemClass!==ticket.problemClass||original.detail!==ticket.detail)throw Error("This report was already submitted with different details.");
   return original;
  }
  const duplicate=tools.maintenanceTickets.find(existing=>activeMaintenance(existing)&&existing.sourceWorkId===ticket.sourceWorkId&&existing.defectImpact===ticket.defectImpact&&existing.detail.trim().toLowerCase()===ticket.detail.trim().toLowerCase());
  if(duplicate)return duplicate;
  const saved=await saveSharedDocument("tools",{...tools,maintenanceTickets:[...tools.maintenanceTickets,ticket]},doc.revision,"House OS · turnover defect");
  if(saved.ok){
   const confirmed=(saved.document.state as ToolsState).maintenanceTickets.find(row=>row.id===ticket.id);
   if(!confirmed||confirmed.sourceWorkId!==ticket.sourceWorkId||confirmed.defectImpact!==ticket.defectImpact)throw Error("Ticket unconfirmed. Check Maintenance before retrying.");
   return confirmed;
  }
 }
 throw new Error("Maintenance state changed on another device. Try again.");
}

async function postHandler(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192")||(!hasPermission(profile,"BED_READY_REJECT")&&!hasPermission(profile,"MAINTENANCE_CREATE")))return Response.json({error:"Turnover defect reporting requires Front Desk verification or Maintenance creation authority."},{status:403});
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Defect body is required."},{status:400});
 const row=body as Record<string,unknown>;
 const date=typeof row.date==="string"?row.date.trim():"";
 const workId=typeof row.workId==="string"?row.workId.trim():"";
 const impact=row.impact==="BLOCKING"||row.impact==="NON_BLOCKING"?row.impact as TurnoverDefectImpact:null;
 const problemClass=typeof row.problemClass==="string"?row.problemClass as TurnoverDefectClass:null;
 const detail=typeof row.detail==="string"?row.detail:"";
 if(!date||!workId||!impact||!problemClass)return Response.json({error:"date, workId, impact, problemClass and detail are required."},{status:400});
 if(!["SAFETY","SECURITY","SANITATION","ELECTRICAL","SIGNIFICANT_LEAK","ESSENTIAL_FUNCTION","OTHER_BLOCKING","COSMETIC","OTHER_NON_BLOCKING"].includes(problemClass))
  return Response.json({error:"Choose an issue type from the list."},{status:400});
 let defect:ReturnType<typeof validateTurnoverDefect>;try{defect=validateTurnoverDefect({impact,problemClass,detail})}catch(error){return Response.json({error:error instanceof Error?error.message:"Invalid defect classification."},{status:400})}
 const [{queue,today},workDoc]=await Promise.all([getCloudbedsOperationsContext(),getSharedDocument(cloudbedsWorkScope(date))]);
 if(queue.date!==date)return Response.json({error:`Defect is for operating date ${date}, but current Cloudbeds work is ${queue.date}. Refresh before acting.`},{status:409});
 const item=queue.turnover.find(candidate=>candidate.id===workId&&candidate.kind==="TURNOVER");if(!item)return Response.json({error:"Active turnover not found."},{status:404});
 const sourceRef=cloudbedsRequirementSourceRef(item);
 if(row.expectedSourceRef!==undefined&&sourceRef!==row.expectedSourceRef)return Response.json({error:'This bed has a new turnover. Refresh and review it before reporting maintenance.'},{status:409});
 const work=normalizeCloudbedsWorkRecord(workDoc?.state)[workId]??{status:'OPEN' as const,evidence:[]};
 if(!item.roomID||!item.houseRoomId||item.roomBlocked||item.ownerFunction!=="Cleaning"||
    !bedAwaitsInspection(item,effectiveCloudbedsWorkState(item,work),trainingContextForQueue(queue),new Date(),false))
  return Response.json({error:"This unit is no longer available for inspection. Refresh and check its status."},{status:409});
 // Resolve the exact same turnover as inspection sign-off. The dashboard can
 // omit a retained requirement which is still actionable for this physical bed.
 const population=await getCurrentRequirementPopulation({sourceRefs:[sourceRef],queue,today,workDocument:workDoc});
 const turnoverRequirement=population.current.find(candidate=>candidate.source==="CLOUDBEDS"&&candidate.sourceRef===sourceRef&&!candidate.policy.creationIssue)
  ??population.selectedTurnoverActions?.find(candidate=>candidate.source==="CLOUDBEDS"&&candidate.sourceRef===sourceRef&&!candidate.policy.creationIssue);
 if(!population.sourceEstablished||!turnoverRequirement||!population.retainedRequirements.some(row=>row.id===turnoverRequirement.id&&row.sourceRef===sourceRef&&row.propertyId===queue.property.id))
  return Response.json({error:"Current inspection could not be confirmed. Refresh this bed before retrying."},{status:409});
 const requestId=row.requestId;
 if(requestId!==undefined&&(typeof requestId!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)))return Response.json({error:"Invalid defect submission reference."},{status:400});
 const key=requestId&&createHash("sha256").update(JSON.stringify([turnoverRequirement.propertyId,user.id,date,workId,requestId])).digest("hex");
 const now=new Date().toISOString();
 const ticket:MaintenanceTicket={
  id:`maint-turnover-${key||randomUUID()}`,
  title:`Turnover defect · ${workTitle(item)}`,
  area:workLocation(item),
  assetId:item.roomID||item.houseRoomId||undefined,
  problemClass:defect.problemClass,
  severity:defect.severity,
  owner:"Maintenance",
  status:"OPEN",
  reportedAt:now,
  due:defect.impact==="BLOCKING"?(turnoverRequirement.deadline||""):"",
  detail:defect.detail,
  evidence:[],
  requiredOutcome:defect.impact==="BLOCKING"?"Defect is repaired and verified so Front Desk can physically re-verify the bed before READY release.":"Defect is repaired and verified without hiding or reversing the already-safe room release.",
  sourceRequirementId:turnoverRequirement.id,
  sourceWorkId:workId,
  defectImpact:defect.impact,
  discoveredBy:user.displayName,
 };
 let savedTicket:MaintenanceTicket;try{savedTicket=await saveTicket(ticket)}catch(error){return Response.json({error:error instanceof Error?error.message:"Could not create Maintenance work."},{status:409})}
 try{
 const refreshed=await getRequirementQueue();
 let maintenanceRequirement=refreshed.find(candidate=>candidate.source==="MAINTENANCE"&&candidate.sourceRef===savedTicket.id)||null;
 if(maintenanceRequirement&&!maintenanceRequirement.relatedRequirementIds?.includes(turnoverRequirement.id)){
  maintenanceRequirement=await upsertRequirement({...maintenanceRequirement,relatedRequirementIds:[...new Set([...(maintenanceRequirement.relatedRequirementIds||[]),turnoverRequirement.id])],updatedAt:new Date().toISOString()});
 }
 const event={propertyId:turnoverRequirement.propertyId,eventType:"TURNOVER_DEFECT_REPORTED",source:"HOUSE_OS",sourceRef:workId,entityType:turnoverRequirement.subjectType,entityId:turnoverRequirement.subjectId,requirementId:turnoverRequirement.id,personId:turnoverRequirement.assignedPersonId,actor:user.displayName,correlationId:turnoverRequirement.key,payload:{impact:defect.impact,problemClass:defect.problemClass,severity:defect.severity,detail:defect.detail,maintenanceTicketId:savedTicket.id,maintenanceRequirementId:maintenanceRequirement?.id||null,turnoverRequirementId:turnoverRequirement.id,roomID:item.roomID,deadline:turnoverRequirement.deadline||null,...(key?{operationId:requestId}:{})}};
 if(key){const id=[key.slice(0,8),key.slice(8,12),"5"+key.slice(13,16),"8"+key.slice(17,20),key.slice(20,32)].join("-");await appendOperationalEventOnce({...event,id},"replayed-operation");}
 else await appendOperationalEvent(event);
 return Response.json({ok:true,ticket:savedTicket,maintenanceRequirement,turnoverRequirement,readyAllowed:defect.impact==="NON_BLOCKING"},{headers:{"cache-control":"no-store"}});
 }catch{
  // Do not invite a second ticket if follow-up linkage or the audit failed.
  return Response.json({ok:true,ticket:savedTicket,readyAllowed:false,warning:"Ticket saved, but follow-up or history is unconfirmed. Open the ticket and notify support. Do not file it again."},{headers:{"cache-control":"no-store"}});
 }
}

export const POST=withHumanAttribution(postHandler);
