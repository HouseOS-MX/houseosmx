import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from "@/config/access/permissions";
import type {EvidenceRegistration} from "@/server/evidence-store";
import type {TaskInstance} from "@/domain/types";

/** File paths are locators, never authorization. Bind read access to the actual
 * registered work object and current user capability; unrelated view grants do
 * not grant access to another department's evidence. */
export function mayReadEvidence(input:{profile:AccessProfile;userId:string;personId?:string|null;propertyId:string;registration:EvidenceRegistration|null;task?:TaskInstance|null}):boolean{
 const {profile,userId,personId,propertyId,registration,task}=input;
 if(!hasPropertyAccess(profile,propertyId))return false;
 if(registration&&registration.propertyId!==propertyId)return false;
 const has=(...permissions:Permission[])=>permissions.some(permission=>hasPermission(profile,permission));
 if(has("SYSTEM_AUDIT_VIEW"))return true;
 if(!registration)return false;
 if(registration.workId.startsWith("frontdesk-closing-"))return has("FRONT_DESK_AUDIT_VIEW","OWNER_FINANCIAL_PULSE");
 const uploader=registration.uploadedById===userId;
 const assigned=Boolean(task?.assignedPersonId&&task.assignedPersonId===personId);
 if(task){
  if(task.id!==registration.workId)return false;
  const functionName=(task.function||task.owner||"").trim().toLowerCase();
  if(functionName==="cleaning")return has("HOUSEKEEPING_VIEW")&&(uploader||assigned||has("INSPECTION_QUEUE_VIEW","HOUSEKEEPING_ASSIGN","HOUSEKEEPING_REASSIGN"));
  if(functionName==="maintenance")return has("MAINTENANCE_VIEW")&&(uploader||assigned||has("MAINTENANCE_ASSIGN","MAINTENANCE_VERIFY"));
  if(functionName==="bar")return has("BAR_VIEW")&&(uploader||assigned||has("BAR_TEAM_MANAGE"));
  if(functionName==="front desk"||functionName==="reception")return has("FRONT_DESK_VIEW")&&(uploader||assigned||has("FRONT_DESK_AUDIT_VIEW"));
  return has("SHIFT_EXECUTION")&&(uploader||assigned);
 }
 if(/^turnover-\d{4}-\d{2}-\d{2}-/.test(registration.workId))return has("HOUSEKEEPING_VIEW")&&(uploader||has("INSPECTION_QUEUE_VIEW","HOUSEKEEPING_ASSIGN","HOUSEKEEPING_REASSIGN"));
 // Unknown or retired object types stay audit-only until provenance is mapped.
 return false;
}
