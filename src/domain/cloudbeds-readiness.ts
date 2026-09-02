import type {TaskStatus} from "@/domain/types";
import type {CloudbedsWorkItem} from "@/domain/cloudbeds-work";

export function cloudbedsVerificationInvalidationReason(item:CloudbedsWorkItem,blockedByHouse=false){
  if(blockedByHouse)return"House OS reports an unresolved physical-bed discrepancy.";
  if(item.roomBlocked)return"Cloudbeds reports this physical unit as blocked.";
  return null;
}

export function effectiveCloudbedsWorkStatus(item:CloudbedsWorkItem,status:TaskStatus,blockedByHouse=false):TaskStatus{
  return status==="VERIFIED"&&cloudbedsVerificationInvalidationReason(item,blockedByHouse)?"OPEN":status;
}
