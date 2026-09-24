import type {RuntimeState,TaskInstance,OperationalException,GuestCase,HandoverRecord} from "@/domain/types";
import type {CloudbedsWorkItem,CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {cloudbedsReconciliationTitle} from "@/domain/daily-brief-exceptions";

export type ControlSource="TASK"|"EXCEPTION"|"GUEST"|"HOUSEKEEPING"|"EVENT"|"MAINTENANCE"|"HANDOVER"|"STANDARD"|"SYSTEM";
export type ControlPriority="CRITICAL"|"HIGH"|"NORMAL"|"LOW";
export type ControlStatus="OPEN"|"IN_PROGRESS"|"WAITING_VERIFICATION"|"VERIFIED"|"REJECTED"|"RESOLVED";
export type ControlItem={
  id:string;
  source:ControlSource;
  sourceRef:string;
  observation:string;
  owner:string;
  requiredOutcome:string;
  deadline:string;
  priority:ControlPriority;
  status:ControlStatus;
  verification:string;
  propertyId:string;
  guestFacing?:boolean;
  roomId?:string;
  createdAt?:string;
};

const PROPERTY_ID="8335835769864192";
const taskStatus=(task:TaskInstance):ControlStatus=>task.status==="SUBMITTED"?"WAITING_VERIFICATION":task.status==="VERIFIED"?"VERIFIED":task.status;
const exceptionPriority=(x:OperationalException):ControlPriority=>x.severity==="CRITICAL"?"CRITICAL":x.severity==="HIGH"?"HIGH":x.severity==="MEDIUM"?"NORMAL":"LOW";
const guestPriority=(x:GuestCase):ControlPriority=>x.severity==="critical"?"CRITICAL":x.severity==="high"?"HIGH":x.severity==="medium"?"NORMAL":"LOW";
const guestStatus=(x:GuestCase):ControlStatus=>x.status==="RESOLVED"?"RESOLVED":x.status==="RECOVERY_IN_PROGRESS"?"IN_PROGRESS":"OPEN";

export function controlItemFromTask(task:TaskInstance):ControlItem{return{id:`task:${task.id}`,source:task.source==="EVENT"?"EVENT":task.source==="MAINTENANCE"?"MAINTENANCE":task.source==="GUEST"?"GUEST":task.source==="RECOVERY"||task.source==="ROSTER_GAP"?"EXCEPTION":"TASK",sourceRef:task.id,observation:task.title,owner:task.owner,requiredOutcome:task.desiredOutcome,deadline:task.dueAt,priority:task.status==="REJECTED"?"HIGH":"NORMAL",status:taskStatus(task),verification:task.verificationPolicy,propertyId:PROPERTY_ID,createdAt:task.scheduledDate};}
export function controlItemFromException(x:OperationalException):ControlItem{return{id:`exception:${x.id}`,source:x.kind==="EVENT"?"EVENT":x.kind==="GUEST"?"GUEST":x.kind==="STANDARD"?"STANDARD":"EXCEPTION",sourceRef:x.id,observation:`${x.title} · ${x.detail}`,owner:x.owner,requiredOutcome:x.outcome,deadline:x.deadline,priority:exceptionPriority(x),status:x.status==="RESOLVED"?"RESOLVED":x.status==="MITIGATING"?"IN_PROGRESS":"OPEN",verification:"Outcome must be verified before closure",propertyId:PROPERTY_ID,createdAt:x.createdAt};}
export function controlItemFromGuest(x:GuestCase):ControlItem{return{id:`guest:${x.id}`,source:"GUEST",sourceRef:x.id,observation:`${x.category} · ${x.guest} · ${x.detail}`,owner:x.opsOwner,requiredOutcome:`Operational cause resolved and guest follow-up completed`,deadline:x.followUpDue||((x.severity==="critical")?"NOW":x.severity==="high"?"30 min":"Today"),priority:guestPriority(x),status:guestStatus(x),verification:x.followUpStatus==="COMPLETED"?`Guest outcome ${x.guestOutcome||"UNKNOWN"}`:"Guest follow-up required before closure",propertyId:PROPERTY_ID,guestFacing:true,roomId:x.roomId,createdAt:x.time};}
export function controlItemFromHandover(x:HandoverRecord):ControlItem{return{id:`handover:${x.id}`,source:"HANDOVER",sourceRef:x.id,observation:x.facts,owner:x.fromRole,requiredOutcome:x.nextAction||"Incoming shift acknowledges and carries open ownership",deadline:"Next shift",priority:x.facts.toLowerCase().includes("at risk")?"HIGH":"NORMAL",status:"OPEN",verification:"Incoming shift acknowledges continuity",propertyId:PROPERTY_ID,createdAt:x.time};}

export function controlItemFromCloudbeds(item:CloudbedsWorkItem,state:CloudbedsWorkState):ControlItem{return{id:`housekeeping:${item.id}`,source:"HOUSEKEEPING",sourceRef:item.id,observation:item.kind==="RECONCILE"?cloudbedsReconciliationTitle(item):`${item.kind.replaceAll("_"," ")} · ${item.roomName||item.roomID||item.reservationID}`,owner:item.ownerFunction,requiredOutcome:item.outcome,deadline:item.arrivalDeadline||item.dueAt,priority:item.priority==="SAME_DAY_ARRIVAL"?"HIGH":item.priority==="UNASSIGNED"?"HIGH":"NORMAL",status:state.status==="SUBMITTED"?"WAITING_VERIFICATION":state.status==="VERIFIED"?"VERIFIED":state.status,verification:item.evidence||"House OS verification",propertyId:PROPERTY_ID,roomId:item.houseRoomId||undefined,createdAt:state.updatedAt};}

export function controlItemsFromRuntime(state:RuntimeState){
  const items:ControlItem[]=[...state.tasks.map(controlItemFromTask),...state.exceptions.map(controlItemFromException),...state.guestCases.map(controlItemFromGuest),...state.handovers.slice(0,10).map(controlItemFromHandover)];
  const key=(x:ControlItem)=>`${x.sourceRef}:${x.requiredOutcome}`;const seen=new Set<string>();return items.filter(item=>{const k=key(item);if(seen.has(k)&&item.source!=="GUEST")return false;seen.add(k);return true;});
}

export function activeControlItems(items:ControlItem[]){return items.filter(x=>!["VERIFIED","RESOLVED"].includes(x.status));}
