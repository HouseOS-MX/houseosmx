import type {TaskStatus} from "@/domain/types";
import type {CloudbedsWorkItem} from "@/domain/cloudbeds-work";

const dirty=(value?:string|null)=>value?.trim().toLowerCase()==="dirty";

export function cloudbedsVerificationInvalidationReason(item:CloudbedsWorkItem,blockedByHouse=false){
  if(blockedByHouse)return"House OS reports an unresolved physical-bed discrepancy.";
  if(item.roomBlocked)return"Cloudbeds reports this physical unit as blocked.";
  if(!item.roomOccupied&&dirty(item.housekeepingCondition))return"Cloudbeds reports this physical unit as vacant + dirty.";
  return null;
}

export function effectiveCloudbedsWorkStatus(item:CloudbedsWorkItem,status:TaskStatus,blockedByHouse=false):TaskStatus{
  return status==="VERIFIED"&&cloudbedsVerificationInvalidationReason(item,blockedByHouse)?"OPEN":status;
}
