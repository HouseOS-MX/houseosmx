import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";
import {turnoverAcceptanceRecord} from "@/domain/turnover-acceptance";
import type {CloudbedsWorkItem,CloudbedsWorkState} from "@/domain/cloudbeds-work";

export const manualReadinessStatus=(status?:string)=>status==="READY"?"INSPECTION_DUE":status;
/** Current physical release is distinct from historical work completion. */
export function hasPhysicalReadyProof(item:CloudbedsWorkItem,state?:CloudbedsWorkState,blocked=false):boolean{
 if(!state||!item.roomID||item.workReleased===false||item.roomOccupied||item.roomBlocked||blocked)return false;
 const effective=effectiveCloudbedsWorkState(item,state,blocked),proof=turnoverAcceptanceRecord(effective.acceptance);
 if(effective.status!=="VERIFIED"||!proof||!effective.submittedById||!effective.verifiedById||effective.submittedById===effective.verifiedById||effective.startedById===effective.verifiedById)return false;
 const verifiedAt=Date.parse(proof.verifiedAt),changedAt=item.assignmentChangedAt?Date.parse(item.assignmentChangedAt):null;
 return Number.isFinite(verifiedAt)&&(changedAt===null||(Number.isFinite(changedAt)&&verifiedAt>=changedAt));
}

type Row=Record<string,unknown>;
const object=(value:unknown):Row=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:{};
/** A manual label is not an independent physical inspection. Preserve the
 * original label for review, but never use it as VERIFIED READY authority. */
export function manualReadinessView(roomsValue:unknown,controlsValue:unknown){
 const rooms=Object.fromEntries(Object.entries(object(roomsValue)).map(([id,status])=>[id,status==="READY"?"INSPECTION_DUE":status]));
 const roomControls=Object.fromEntries(Object.entries(object(controlsValue)).map(([id,value])=>{
  const control=object(value);
  if(control.status!=="READY")return[id,value];
  return[id,{...control,status:"INSPECTION_DUE",legacyManualStatus:"READY",reason:`Independent inspection required; legacy manual READY is not release proof. ${typeof control.reason==="string"?control.reason:""}`.trim()}];
 }));
 return{rooms,roomControls};
}
export function manualReadinessWriteError(previousValue:unknown,submittedValue:unknown):string|null{
 const previous=object(previousValue),submitted=object(submittedValue);
 for(const field of ["rooms","roomControls"]){
  if(!(field in submitted))continue;
  const before=object(previous[field]);
  for(const [id,value] of Object.entries(object(submitted[field]))){
   const status=field==="rooms"?value:object(value).status;
   if(status==="READY"&&JSON.stringify(value)!==JSON.stringify(before[id]))return"Manual READY is not a release path. Submit the physical bed for authorized independent verification; no emergency override is configured.";
  }
 }
 return null;
}
