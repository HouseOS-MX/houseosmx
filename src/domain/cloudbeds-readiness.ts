import type {TaskStatus} from "@/domain/types";
import type {CloudbedsWorkItem,CloudbedsWorkState} from "@/domain/cloudbeds-work";

const time=(value?:string|null)=>value&&Number.isFinite(Date.parse(value))?Date.parse(value):null;

export function roomMoveInvalidatesWork(item:CloudbedsWorkItem,state:CloudbedsWorkState){
  if(item.readinessReason!=="ROOM_MOVE"||!item.assignmentChangedAt)return false;
  const demand=time(item.assignmentChangedAt),worked=time(state.updatedAt);
  if(demand===null)return false;
  return worked===null||worked<demand;
}

export function cloudbedsVerificationInvalidationReason(item:CloudbedsWorkItem,blockedByHouse=false,state?:CloudbedsWorkState){
  if(state&&roomMoveInvalidatesWork(item,state))return"Cloudbeds reports a later in-house room move that created new physical turnover demand after the recorded work state.";
  if(item.conditionCheck&&state?.status==='VERIFIED'&&
    !(Date.parse(state.acceptance?.verifiedAt||'')>=Date.parse(item.conditionCheckAfter||'')))
    return 'This bed needs a new inspection after its latest release.';
  if(blockedByHouse)return"House OS reports an unresolved physical-bed discrepancy.";
  if(item.roomBlocked)return"Cloudbeds reports this physical unit as blocked.";
  return null;
}

export function effectiveCloudbedsWorkState(item:CloudbedsWorkItem,state:CloudbedsWorkState,blockedByHouse=false):CloudbedsWorkState{
  if(roomMoveInvalidatesWork(item,state))return{status:"OPEN",evidence:[],updatedAt:item.assignmentChangedAt||undefined,updatedBy:"SYSTEM · Cloudbeds room move"};
  if(state.status==="VERIFIED"&&cloudbedsVerificationInvalidationReason(item,blockedByHouse,state))return{...state,status:"OPEN",acceptance:undefined,verifier:undefined,rejectionReason:undefined};
  return state;
}

export function effectiveCloudbedsWorkStatus(item:CloudbedsWorkItem,status:TaskStatus,blockedByHouse=false,state?:CloudbedsWorkState):TaskStatus{
  const source=state??{status,evidence:[]};
  return effectiveCloudbedsWorkState(item,{...source,status},blockedByHouse).status;
}
