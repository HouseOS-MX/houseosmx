import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {applyHousekeepingWorkAction,type HousekeepingWorkAction} from "@/domain/housekeeping-workflow";
import {activeBlockingTurnoverDefects} from "@/domain/housekeeping-defects";
import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {missingTurnoverAcceptanceCriteria,normalizeTurnoverAcceptanceCriteria,TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD,type TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";
import type {ToolsState} from "@/domain/tools";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {commitHousekeepingWork} from "@/server/housekeeping-work-command";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getSharedDocument,sessionUser} from "@/server/house-store";
import {getRequirementQueue} from "@/server/requirement-engine";

export const runtime="nodejs";
export const dynamic="force-dynamic";

type Action=HousekeepingWorkAction;
const actionPermission=(action:Action)=>action==="START"?"CLEANING_START" as const:action==="SUBMIT"?"CLEANING_SUBMIT" as const:action==="VERIFY"?"BED_READY_VERIFY" as const:"BED_READY_REJECT" as const;
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function currentPersonId(userCode:string){const doc=await getSharedDocument("tools");if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))return null;const tools=doc.state as Partial<ToolsState>;return(tools.people||[]).find(person=>person.userCode===userCode)?.id||null;}

export async function POST(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Housekeeping action body is required."},{status:400});
 const row=body as Record<string,unknown>,date=typeof row.date==="string"?row.date.trim():"",workId=typeof row.workId==="string"?row.workId.trim():"",rawAction=typeof row.action==="string"?row.action:"",reason=typeof row.reason==="string"?row.reason.trim():undefined;
 const action:Action|null=rawAction==="START"||rawAction==="SUBMIT"||rawAction==="VERIFY"||rawAction==="REJECT"?rawAction:null;
 if(!date||!workId||!action)return Response.json({error:"date, workId and START, SUBMIT, VERIFY or REJECT action are required."},{status:400});
 if(action==="REJECT"&&!reason)return Response.json({error:"REJECT requires the failed acceptance criterion or reason."},{status:400});
 const acceptanceCriteria=action==="VERIFY"?normalizeTurnoverAcceptanceCriteria(row.acceptanceCriteria):undefined;
 if(action==="VERIFY"){
  const missing=missingTurnoverAcceptanceCriteria(acceptanceCriteria);
  if(missing.length)return Response.json({error:`VERIFIED READY requires all ${TURNOVER_ACCEPTANCE_CRITERIA.length} physical acceptance checks. Missing: ${missing.map(item=>item.label).join("; ")}.`,acceptanceStandard:TURNOVER_VERIFIED_READY_STANDARD,missingAcceptanceCriteria:missing},{status:400});
 }
 const permission=actionPermission(action);if(!await userHasPermissionResolved(user,permission))return permissionDenied(permission);
 const [queue,houseDoc,requirements,profile,personId,toolsDoc]=await Promise.all([getCloudbedsOperationsQueue(),getSharedDocument("house"),getRequirementQueue(),resolvedAccessProfileForUser(user),currentPersonId(user.userCode),getSharedDocument("tools")]);
 if(queue.date!==date)return Response.json({error:`Housekeeping action is for operating date ${date}, but current Cloudbeds work is ${queue.date}. Refresh before acting.`},{status:409});
 const item=[...queue.turnover,...queue.arrivalReadiness].find(candidate=>candidate.id===workId);if(!item||item.kind!=="TURNOVER"||item.ownerFunction!=="Cleaning")return Response.json({error:"This Cloudbeds record is not an active Cleaning turnover."},{status:404});
 if(item.roomOccupied||item.roomBlocked)return Response.json({error:"Current physical-unit truth is occupied or blocked. Reconcile before turnover work or release.",workId},{status:409});
 if(item.workReleased===false){
  const error=item.releaseState==="LATE_CHECKOUT_HOLD"?`Turnover is held by an approved late checkout until ${item.departureReleaseTime||"the approved release time"}. Cleaning cannot start or advance this bed until Cloudbeds confirms the guest has departed.`:`The approved late-checkout time${item.departureReleaseTime?` (${item.departureReleaseTime})`:""} has ended, but Cloudbeds still shows the guest checked in. Front Desk must confirm/reconcile departure before Cleaning can start or advance this bed.`;
  return Response.json({error,releaseState:item.releaseState||null,departureReleaseTime:item.departureReleaseTime||null,reservationID:item.reservationID,workId:item.id},{status:409,headers:{"cache-control":"no-store"}});
 }
 const guestCases=houseDoc?.state&&typeof houseDoc.state==="object"&&!Array.isArray(houseDoc.state)&&Array.isArray((houseDoc.state as Record<string,unknown>).guestCases)?(houseDoc.state as {guestCases:Parameters<typeof openBedBlockUnitIds>[0]}).guestCases:[];
 const blocked=openBedBlockUnitIds(guestCases);if(item.roomID&&blocked.has(item.roomID))return Response.json({error:"This physical unit is blocked by a Front Desk bed-assignment discrepancy and cannot enter the cleaning/ready workflow until reconciled."},{status:409});
 const requirementSourceRef=cloudbedsRequirementSourceRef(item);
 const requirement=requirements.find(candidate=>candidate.source==="CLOUDBEDS"&&candidate.sourceRef===requirementSourceRef);if(!requirement)return Response.json({error:"Canonical Requirement binding is unavailable for this turnover. House OS will not execute work outside the Requirement engine."},{status:409});
 if(!profile||!hasPropertyAccess(profile,requirement.propertyId))return permissionDenied(permission);
 const cleaningAction=action==="START"||action==="SUBMIT";
 if(cleaningAction&&requirement.assignedPersonId&&personId!==requirement.assignedPersonId&&!(profile&&hasPermission(profile,"HOUSEKEEPING_REASSIGN")))return Response.json({error:"This turnover is assigned to another person."},{status:403});
 if(action==="VERIFY"){
  const tools=toolsDoc?.state&&typeof toolsDoc.state==="object"&&!Array.isArray(toolsDoc.state)?toolsDoc.state as Partial<ToolsState>:{};
  const blockers=activeBlockingTurnoverDefects(tools.maintenanceTickets||[],workId);
  if(blockers.length)return Response.json({error:`VERIFIED READY is blocked by ${blockers.length} unresolved Maintenance defect${blockers.length===1?"":"s"}. Maintenance must resolve the defect, then Front Desk must physically re-verify the bed.`,blockingMaintenanceIds:blockers.map(ticket=>ticket.id)},{status:409});
 }

 let transition:{previous:CloudbedsWorkState;next:CloudbedsWorkState};
 try{transition=await commitHousekeepingWork({date,item,action,actorName:user.displayName,actorId:user.id,reason,acceptanceCriteria,requirement,assertions:[{scope:"house",expectedRevision:houseDoc?.revision||0,assertOnly:true},{scope:"tools",expectedRevision:toolsDoc?.revision||0,assertOnly:true}]});}catch(error){return Response.json({error:error instanceof Error?error.message:"Housekeeping transition failed."},{status:409});}
 let effectiveRequirement=requirement,projectionWarning:string|undefined;
 try{const refreshed=await getRequirementQueue();effectiveRequirement=refreshed.find(candidate=>candidate.source==="CLOUDBEDS"&&candidate.sourceRef===requirementSourceRef)||requirement;}catch{projectionWarning="Work and history are saved. Requirement projection is temporarily unavailable.";}
 return Response.json({ok:true,workState:transition.next,requirement:effectiveRequirement,projectionWarning,acceptanceStandard:TURNOVER_VERIFIED_READY_STANDARD,acceptanceCriteria:TURNOVER_ACCEPTANCE_CRITERIA},{headers:{"cache-control":"no-store"}});
}
