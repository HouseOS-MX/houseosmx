import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";

export type RequirementResponsePolicy={ackMinutes:number|null;actionMinutes:number|null;scheduleMinutes:number|null};
export type ResponseClock={dueAt:string|null;recordedAt:string|null;breached:boolean;elapsedMinutes:number|null};
export type RequirementResponseState={
  clockAvailable:boolean;
  policy:RequirementResponsePolicy;
  originalAcknowledgement:ResponseClock;
  firstAction:ResponseClock;
  currentOwnerAcknowledgement:ResponseClock|null;
  lowPriorityScheduling:ResponseClock|null;
  breach:"NONE"|"ACKNOWLEDGEMENT"|"ACTION"|"CURRENT_OWNER_ACKNOWLEDGEMENT"|"LOW_PRIORITY_SCHEDULING"|"MULTIPLE"|"CLOCK_UNAVAILABLE";
};

export const requirementResponsePolicy=(priority:Requirement["priority"]):RequirementResponsePolicy=>priority==="CRITICAL"?{ackMinutes:5,actionMinutes:10,scheduleMinutes:null}:priority==="HIGH"?{ackMinutes:10,actionMinutes:15,scheduleMinutes:null}:priority==="NORMAL"?{ackMinutes:30,actionMinutes:60,scheduleMinutes:null}:{ackMinutes:null,actionMinutes:null,scheduleMinutes:24*60};
const precise=(value:string|undefined|null)=>Boolean(value&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value)));
const addMinutes=(base:string,minutes:number)=>new Date(Date.parse(base)+minutes*60_000).toISOString();
const elapsed=(from:string,to:string)=>Math.max(0,Math.floor((Date.parse(to)-Date.parse(from))/60_000));
const clock=(base:string|null,minutes:number|null,recordedAt:string|null,now:string):ResponseClock=>{
 if(!base||minutes===null)return{dueAt:null,recordedAt,breached:false,elapsedMinutes:null};
 const dueAt=addMinutes(base,minutes),comparison=recordedAt||now,breached=Date.parse(comparison)>Date.parse(dueAt);
 return{dueAt,recordedAt,breached,elapsedMinutes:recordedAt?elapsed(base,recordedAt):elapsed(base,now)};
};

export function requirementResponseState(requirement:Requirement,control?:RequirementLifecycleControl|null,now=new Date().toISOString()):RequirementResponseState{
 const policy=requirementResponsePolicy(requirement.priority),clockAvailable=precise(requirement.createdAt);
 if(!clockAvailable){const empty={dueAt:null,recordedAt:null,breached:false,elapsedMinutes:null};return{clockAvailable:false,policy,originalAcknowledgement:empty,firstAction:empty,currentOwnerAcknowledgement:null,lowPriorityScheduling:null,breach:"CLOCK_UNAVAILABLE"};}
 const originalAcknowledgement=clock(requirement.createdAt,policy.ackMinutes,control?.firstAcknowledgedAt||null,now);
 const firstAction=clock(requirement.createdAt,policy.actionMinutes,control?.firstActionAt||null,now);
 const transfer=control?.transfer;
 const currentOwnerAcknowledgement=transfer&&precise(transfer.transferredAt)?clock(transfer.transferredAt,policy.ackMinutes,transfer.acceptedAt||null,now):null;
 const scheduledAt=control?.deferral?.recordedAt||control?.firstActionAt||null;
 const lowPriorityScheduling=policy.scheduleMinutes!==null?clock(requirement.createdAt,policy.scheduleMinutes,scheduledAt,now):null;
 const breaches=[originalAcknowledgement.breached?"ACKNOWLEDGEMENT":null,firstAction.breached?"ACTION":null,currentOwnerAcknowledgement?.breached?"CURRENT_OWNER_ACKNOWLEDGEMENT":null,lowPriorityScheduling?.breached?"LOW_PRIORITY_SCHEDULING":null].filter(Boolean) as Array<Exclude<RequirementResponseState["breach"],"NONE"|"MULTIPLE"|"CLOCK_UNAVAILABLE">>;
 return{clockAvailable:true,policy,originalAcknowledgement,firstAction,currentOwnerAcknowledgement,lowPriorityScheduling,breach:breaches.length>1?"MULTIPLE":breaches[0]||"NONE"};
}
