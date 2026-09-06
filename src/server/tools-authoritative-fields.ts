import {maintenanceCommitment,maintenanceInspectionError} from "@/domain/maintenance-evidence";
import {isExecutablePublishedStandard,standardMatchesContext} from "@/domain/standard-execution";
import type {ToolsState,MaintenanceTicket} from "@/domain/tools";

/** Integrity checks run after field/action permission checks. Provenance is stamped
 * from the authenticated account and cannot be replaced by a snapshot author. */
export function applyToolsAuthoritativeFields(before:Partial<ToolsState>,after:Partial<ToolsState>,actorId:string,actorName:string,at:string):Partial<ToolsState>{
 if(after.eventPlans)after={...after,eventPlans:after.eventPlans.map(plan=>({...plan,departmentWork:plan.departmentWork?.map(work=>{
  const previous=before.eventPlans?.find(row=>row.id===plan.id)?.departmentWork?.find(row=>row.id===work.id);
  if(previous&&previous.owner===work.owner)return{...work,ownerPersonId:previous.ownerPersonId};
  const matches=(after.people||[]).filter(person=>person.active&&person.name.trim().toLowerCase()===work.owner?.trim().toLowerCase());
  return{...work,ownerPersonId:matches.length===1?matches[0].id:undefined};
 })}))};
 if(!after.maintenanceTickets)return after;
 const current=new Map((before.maintenanceTickets||[]).map(row=>[row.id,row]));
 const tickets=after.maintenanceTickets.map(candidate=>{
  const old=current.get(candidate.id);
  if(!old)return{...candidate,reportedAt:at,discoveredBy:actorName,submittedById:undefined,submittedAt:undefined,verifiedById:undefined,verifiedByName:undefined,verifiedAt:undefined};
  for(const field of ["sourceRequirementId","sourceWorkId","defectImpact","reportedAt","submittedById","submittedAt","verifiedById","verifiedByName","verifiedAt"] as const){
   if(candidate[field]!==old[field])throw new Error(`Maintenance ${field} is server-owned; source linkage and execution history cannot be rewritten.`);
  }
  if(candidate.assignmentDue!==old.assignmentDue||candidate.assignedPersonId!==old.assignedPersonId){if(!candidate.assignedPersonId||!after.people?.some(person=>person.id===candidate.assignedPersonId&&person.active)||!candidate.requiredOutcome?.trim()||!maintenanceCommitment(candidate.assignmentDue))throw new Error("Assignment requires an active person, concrete outcome and dated commitment.");candidate={...candidate,assignmentDue:maintenanceCommitment(candidate.assignmentDue),assignedAt:at};}
  if(candidate.status===old.status)return candidate;
  let next:MaintenanceTicket={...candidate};
  if(candidate.status==="SUBMITTED")next={...next,submittedById:actorId,submittedAt:at,verifiedById:undefined,verifiedByName:undefined,verifiedAt:undefined};
  if(candidate.status==="VERIFIED"){
   if(!old.submittedById)throw new Error("Legacy Maintenance submitter identity requires rework and canonical resubmission.");
   if(old.submittedById===actorId)throw new Error("Maintenance verification must be performed by a different authenticated person.");
   const inspectionError=maintenanceInspectionError(candidate.verification);if(inspectionError)throw new Error(inspectionError);
   const requiresMedia=(after.standards||[]).some(standard=>isExecutablePublishedStandard(standard)&&standard.execution.trigger==="MAINTENANCE_TICKET"&&standardMatchesContext(standard,{...candidate})&&standard.execution.evidencePolicy.some(policy=>policy==="PHOTO"||policy==="VIDEO"));
   if(requiresMedia)throw new Error("The published Maintenance Standard requires registered media evidence. This note-only verification path cannot satisfy it.");
   next={...next,verifiedById:actorId,verifiedByName:actorName,verifiedAt:at,verification:candidate.verification?.trim(),evidence:[...next.evidence,`Inspection by ${actorName} · ${at}: ${candidate.verification?.trim()}`]};
  }
  if(candidate.status==="CLOSED"&&(!old.verifiedById||old.status!=="VERIFIED"))throw new Error("Only independently verified Maintenance work may close.");
  if(candidate.status==="DIAGNOSING"||candidate.status==="ASSIGNED")next={...next,submittedById:undefined,submittedAt:undefined,verifiedById:undefined,verifiedByName:undefined,verifiedAt:undefined};
  return next;
 });
 return{...after,maintenanceTickets:tickets};
}
