import type {ToolsState,MaintenanceTicket} from "@/domain/tools";

/** Integrity checks run after field/action permission checks. Provenance is stamped
 * from the authenticated account and cannot be replaced by a snapshot author. */
export function applyToolsAuthoritativeFields(before:Partial<ToolsState>,after:Partial<ToolsState>,actorId:string,actorName:string,at:string):Partial<ToolsState>{
 if(!after.maintenanceTickets)return after;
 const current=new Map((before.maintenanceTickets||[]).map(row=>[row.id,row]));
 const tickets=after.maintenanceTickets.map(candidate=>{
  const old=current.get(candidate.id);
  if(!old)return{...candidate,reportedAt:at,discoveredBy:actorName,submittedById:undefined,submittedAt:undefined,verifiedById:undefined,verifiedAt:undefined};
  for(const field of ["sourceRequirementId","sourceWorkId","defectImpact","reportedAt","submittedById","submittedAt","verifiedById","verifiedAt"] as const){
   if(candidate[field]!==old[field])throw new Error(`Maintenance ${field} is server-owned; source linkage and execution history cannot be rewritten.`);
  }
  if(candidate.status===old.status)return candidate;
  let next:MaintenanceTicket={...candidate};
  if(candidate.status==="SUBMITTED")next={...next,submittedById:actorId,submittedAt:at,verifiedById:undefined,verifiedAt:undefined};
  if(candidate.status==="VERIFIED"){
   if(!old.submittedById)throw new Error("Legacy Maintenance submitter identity requires rework and canonical resubmission.");
   if(old.submittedById===actorId)throw new Error("Maintenance verification must be performed by a different authenticated person.");
   if(!candidate.verification?.trim())throw new Error("Maintenance verification requires a concrete inspection result.");
   next={...next,verifiedById:actorId,verifiedAt:at,verification:candidate.verification};
  }
  if(candidate.status==="CLOSED"&&(!old.verifiedById||old.status!=="VERIFIED"))throw new Error("Only independently verified Maintenance work may close.");
  if(candidate.status==="DIAGNOSING"||candidate.status==="ASSIGNED")next={...next,submittedById:undefined,submittedAt:undefined,verifiedById:undefined,verifiedAt:undefined};
  return next;
 });
 return{...after,maintenanceTickets:tickets};
}
