import type {ExceptionSeverity,HouseRole,OperationalException,RoomState,TaskInstance,TaskStatus,WorkSource} from "@/domain/types";

const safe=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const consequenceId=(kind:string,sourceRef:string)=>`EX-${kind}-${safe(sourceRef)}`;
export const consequenceTaskId=(kind:string,sourceRef:string)=>`consequence-${safe(kind)}-${safe(sourceRef)}`;

export function upsertException(rows:OperationalException[],next:OperationalException){
  const existing=rows.find(x=>x.id===next.id);
  if(!existing)return [next,...rows];
  return rows.map(x=>x.id===next.id?{...existing,...next,createdAt:existing.createdAt,resolvedAt:next.status==="RESOLVED"?(next.resolvedAt??existing.resolvedAt):undefined}:x);
}

export function resolveException(rows:OperationalException[],id:string,resolvedAt:string){
  return rows.map(x=>x.id===id?{...x,status:"RESOLVED" as const,resolvedAt}:x);
}

export function mergeGeneratedTasks(current:TaskInstance[],fresh:TaskInstance[]){
  const byId=new Map(current.map(t=>[t.id,t]));
  return fresh.map(task=>{
    const old=byId.get(task.id);
    if(!old)return task;
    return {...task,status:old.status,evidence:old.evidence,verifier:old.verifier,rejectionReason:old.rejectionReason};
  });
}

export function ownerRole(owner:string):HouseRole{
  const value=owner.toLowerCase();
  if(value.includes("maintenance"))return "MAINTENANCE";
  if(value.includes("clean"))return "CLEANING";
  if(value.includes("bar"))return "BAR_MANAGER";
  if(value.includes("reception")||value.includes("front desk"))return "RECEPTION";
  if(value.includes("night"))return "NIGHT_GUARD";
  if(value.includes("volunteer")||value.includes("activit"))return "VOLUNTEER";
  return "MANAGER";
}

export function functionForOwner(owner:string){
  const role=ownerRole(owner);
  if(role==="MAINTENANCE")return "Maintenance";
  if(role==="CLEANING")return "Cleaning";
  if(role==="BAR_MANAGER")return "Bar";
  if(role==="RECEPTION")return "Front Desk";
  if(role==="NIGHT_GUARD")return "Night";
  if(role==="VOLUNTEER")return "Activities";
  return "Management";
}

export function makeConsequenceTask(input:{
  kind:string;sourceRef:string;title:string;outcome:string;owner:string;dueAt:string;scheduledDate:string;
  source:WorkSource;severity?:ExceptionSeverity;status?:TaskStatus;acceptanceCriteria?:string[];
}):TaskInstance{
  const role=ownerRole(input.owner);
  return {
    id:consequenceTaskId(input.kind,input.sourceRef),
    title:input.title,
    role,
    desiredOutcome:input.outcome,
    acceptanceCriteria:input.acceptanceCriteria??["Required condition is observable","Cause or dependency is controlled","Outcome is verified before closure"],
    evidencePolicy:role==="MAINTENANCE"?"FUNCTIONAL_TEST":"INSPECTION",
    verificationPolicy:role==="MANAGER"?"OWNER":"FUNCTIONAL_LEAD",
    status:input.status??"OPEN",
    owner:input.owner,
    dueAt:input.dueAt,
    source:input.source,
    sourceRef:input.sourceRef,
    scheduledDate:input.scheduledDate,
    function:functionForOwner(input.owner),
  };
}

export function roomConsequence(status:RoomState,roomId:string,reason:string,actor:string,createdAt:string,operatingDate:string){
  if(["READY","OCCUPIED"].includes(status))return null;
  const owner=status==="BLOCKED"?"Maintenance":status==="BED_BUG_CONTAINMENT"?"Management":status==="CLEANING"?"Cleaning":"Management";
  const severity:ExceptionSeverity=status==="BED_BUG_CONTAINMENT"?"CRITICAL":status==="BLOCKED"||status==="AT_RISK"?"HIGH":"MEDIUM";
  const deadline=status==="BED_BUG_CONTAINMENT"||status==="BLOCKED"?"NOW":status==="INSPECTION_DUE"?"Before check-in":"Today";
  const outcome=status==="INSPECTION_DUE"?`${roomId} is independently verified and either released READY or returned to recovery.`:`${roomId} reaches a controlled operating state with the cause resolved or explicitly contained.`;
  const id=consequenceId("ROOM",roomId);
  const exception:OperationalException={id,kind:"ROOM",title:`${roomId} · ${status.replaceAll("_"," ")}`,detail:reason,sourceRef:roomId,owner,outcome,deadline,severity,status:status==="CLEANING"?"MITIGATING":"OPEN",createdAt,decision:status==="BED_BUG_CONTAINMENT"?"Protect inventory, guest care and containment before release.":undefined};
  const task=makeConsequenceTask({kind:"ROOM",sourceRef:roomId,title:`Recover ${roomId} from ${status.replaceAll("_"," ")}`,outcome,owner,dueAt:deadline,scheduledDate:operatingDate,source:"ROOM"});
  exception.relatedTaskIds=[task.id];
  return {exception,task};
}
