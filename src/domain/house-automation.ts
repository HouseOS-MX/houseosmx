import {ownerRole} from "@/domain/consequences";
import type {EventReadiness,ExceptionSeverity,HouseRole,RuntimeState,TaskInstance,TaskStatus,VerificationPolicy,EvidencePolicy,WorkSource} from "@/domain/types";

export type RequirementPriority="NORMAL"|"ATTENTION"|"AT_RISK"|"CRITICAL";
export type RequirementStatus="OPEN"|"IN_PROGRESS"|"AWAITING_VERIFICATION"|"BLOCKED";
export type RequirementRule="ACTIVE_EXCEPTION"|"ACTIVE_TASK"|"ROOM_CONDITION"|"GUEST_FOLLOW_UP"|"EVENT_PREFLIGHT"|"STANDARD_AUDIT";
export type RequirementSource=WorkSource|"STANDARD";

export interface RequirementEscalation{
  configured:boolean;
  state:"NOT_CONFIGURED"|"ARMED"|"DUE"|"ESCALATED";
  trigger:string|null;
  target:string|null;
  level:number;
}

export interface HouseRequirement{
  id:string;
  rule:RequirementRule;
  title:string;
  requiredOutcome:string;
  source:RequirementSource;
  sourceRef:string;
  owner:string;
  ownerRole:HouseRole|null;
  deadline:string;
  priority:RequirementPriority;
  status:RequirementStatus;
  taskId:string|null;
  verificationPolicy:VerificationPolicy|null;
  evidencePolicy:EvidencePolicy|null;
  dependencies:string[];
  escalation:RequirementEscalation;
  reason:string;
  missingDefinitions:string[];
}

export interface RequirementSummary{
  total:number;
  critical:number;
  atRisk:number;
  attention:number;
  normal:number;
  awaitingVerification:number;
  unassigned:number;
  missingDefinitions:number;
}

const safe=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const escalationNotConfigured=():RequirementEscalation=>({configured:false,state:"NOT_CONFIGURED",trigger:null,target:null,level:0});
const severityPriority:Record<ExceptionSeverity,RequirementPriority>={LOW:"NORMAL",MEDIUM:"ATTENTION",HIGH:"AT_RISK",CRITICAL:"CRITICAL"};
const eventPriority:Record<Exclude<EventReadiness,"READY">,RequirementPriority>={AT_RISK:"AT_RISK",BLOCKER:"CRITICAL"};
const taskStatus=(status:TaskStatus):RequirementStatus=>status==="IN_PROGRESS"?"IN_PROGRESS":status==="SUBMITTED"?"AWAITING_VERIFICATION":status==="REJECTED"?"BLOCKED":"OPEN";
const roleLabel=(role:HouseRole)=>role.replaceAll("_"," ");
const sourceForException=(kind:string):RequirementSource=>kind==="ROOM"?"ROOM":kind==="ROSTER_GAP"?"ROSTER_GAP":kind==="GUEST"?"GUEST":kind==="EVENT"?"EVENT":kind==="TASK_REJECTION"?"RECOVERY":"MANUAL";

function taskPriority(task:TaskInstance):RequirementPriority{
  if(task.status==="REJECTED")return "AT_RISK";
  if(task.dueAt.toLowerCase().startsWith("overdue"))return "AT_RISK";
  if(task.dueAt.trim().toUpperCase()==="NOW")return "AT_RISK";
  if(task.status==="SUBMITTED")return "ATTENTION";
  return "NORMAL";
}

function taskRequirement(task:TaskInstance,priority=taskPriority(task),reason="Recorded work remains unresolved."):HouseRequirement{
  return{
    id:`REQ-TASK-${safe(task.id)}`,
    rule:"ACTIVE_TASK",
    title:task.title,
    requiredOutcome:task.desiredOutcome,
    source:task.source??"MANUAL",
    sourceRef:task.sourceRef??task.id,
    owner:task.owner||"Unassigned",
    ownerRole:task.role,
    deadline:task.dueAt||"Not configured",
    priority,
    status:taskStatus(task.status),
    taskId:task.id,
    verificationPolicy:task.verificationPolicy,
    evidencePolicy:task.evidencePolicy,
    dependencies:[],
    escalation:escalationNotConfigured(),
    reason,
    missingDefinitions:["Escalation trigger and target are not configured for this requirement."],
  };
}

function roomRequirement(roomId:string,status:string):HouseRequirement{
  const owner=status==="BLOCKED"?"Maintenance":status==="BED_BUG_CONTAINMENT"?"Management":status==="CLEANING"?"Cleaning":"Management";
  const role=ownerRole(owner);
  const priority:RequirementPriority=status==="BED_BUG_CONTAINMENT"?"CRITICAL":["BLOCKED","AT_RISK"].includes(status)?"AT_RISK":"ATTENTION";
  const outcome=status==="INSPECTION_DUE"?`${roomId} is verified and either released READY or returned to recovery.`:`${roomId} reaches a controlled operating state.`;
  return{
    id:`REQ-ROOM-${safe(roomId)}`,
    rule:"ROOM_CONDITION",
    title:`${roomId} · ${status.replaceAll("_"," ")}`,
    requiredOutcome:outcome,
    source:"ROOM",
    sourceRef:roomId,
    owner,
    ownerRole:role,
    deadline:["BLOCKED","BED_BUG_CONTAINMENT"].includes(status)?"NOW":status==="INSPECTION_DUE"?"Before check-in":"Today",
    priority,
    status:status==="CLEANING"?"IN_PROGRESS":"OPEN",
    taskId:null,
    verificationPolicy:null,
    evidencePolicy:null,
    dependencies:[],
    escalation:escalationNotConfigured(),
    reason:"Recorded room state requires a controlled outcome before it can be treated as clear.",
    missingDefinitions:["Escalation timing is not configured.",...(status==="INSPECTION_DUE"?["The final VERIFIED READY physical acceptance standard is still pending Operations definition."]:[])],
  };
}

export function deriveHouseRequirements(state:RuntimeState):HouseRequirement[]{
  const requirements:HouseRequirement[]=[];
  const linkedTaskIds=new Set<string>();
  const coveredRefs=new Set<string>();

  for(const exception of state.exceptions??[]){
    if(exception.status==="RESOLVED")continue;
    const task=(exception.relatedTaskIds??[]).map(id=>state.tasks.find(item=>item.id===id&&item.status!=="VERIFIED")).find(Boolean);
    for(const id of exception.relatedTaskIds??[])linkedTaskIds.add(id);
    coveredRefs.add(exception.sourceRef);
    if(task){
      const requirement=taskRequirement(task,severityPriority[exception.severity],`${exception.severity} ${exception.kind.toLowerCase()} exception · ${exception.detail}`);
      requirements.push({...requirement,id:`REQ-EX-${safe(exception.id)}`,rule:"ACTIVE_EXCEPTION",source:sourceForException(exception.kind),sourceRef:exception.sourceRef,owner:exception.owner||requirement.owner,deadline:exception.deadline||requirement.deadline,requiredOutcome:exception.outcome||requirement.requiredOutcome});
    }else{
      requirements.push({
        id:`REQ-EX-${safe(exception.id)}`,
        rule:"ACTIVE_EXCEPTION",
        title:exception.title,
        requiredOutcome:exception.outcome,
        source:sourceForException(exception.kind),
        sourceRef:exception.sourceRef,
        owner:exception.owner||"Unassigned",
        ownerRole:exception.owner?ownerRole(exception.owner):null,
        deadline:exception.deadline||"Not configured",
        priority:severityPriority[exception.severity],
        status:exception.status==="MITIGATING"?"IN_PROGRESS":"OPEN",
        taskId:null,
        verificationPolicy:null,
        evidencePolicy:null,
        dependencies:[],
        escalation:escalationNotConfigured(),
        reason:`${exception.severity} ${exception.kind.toLowerCase()} exception · ${exception.detail}`,
        missingDefinitions:["No active work object is linked to this exception.","Escalation trigger and target are not configured."],
      });
    }
  }

  for(const task of state.tasks??[]){
    if(task.status==="VERIFIED"||linkedTaskIds.has(task.id))continue;
    requirements.push(taskRequirement(task));
    coveredRefs.add(task.sourceRef??task.id);
  }

  for(const [roomId,status] of Object.entries(state.rooms??{})){
    if(["UNKNOWN","READY","OCCUPIED"].includes(status)||coveredRefs.has(roomId))continue;
    requirements.push(roomRequirement(roomId,status));
  }

  for(const guest of state.guestCases??[]){
    if(guest.status==="RESOLVED"||guest.followUpStatus!=="DUE"||coveredRefs.has(guest.id))continue;
    const priority:RequirementPriority=guest.severity==="critical"?"CRITICAL":guest.severity==="high"?"AT_RISK":"ATTENTION";
    const owner=guest.opsOwner||guest.guestOwner||"Unassigned";
    requirements.push({
      id:`REQ-GUEST-${safe(guest.id)}`,
      rule:"GUEST_FOLLOW_UP",
      title:`Guest follow-up · ${guest.guest}`,
      requiredOutcome:`The required follow-up is completed and the guest outcome is recorded for ${guest.category}.`,
      source:"GUEST",
      sourceRef:guest.id,
      owner,
      ownerRole:owner!=="Unassigned"?ownerRole(owner):null,
      deadline:guest.followUpDue||"Not configured",
      priority,
      status:guest.status==="RECOVERY_IN_PROGRESS"?"IN_PROGRESS":"OPEN",
      taskId:null,
      verificationPolicy:null,
      evidencePolicy:null,
      dependencies:[],
      escalation:escalationNotConfigured(),
      reason:`Guest follow-up is explicitly marked DUE · ${guest.category} · ${guest.severity}.`,
      missingDefinitions:[...(!guest.followUpDue?["Follow-up deadline is not configured."]:[]),"Escalation rule for missed guest follow-up is not configured."],
    });
  }

  for(const [id,stateValue] of Object.entries(state.eventPreflight??{})){
    if(stateValue==="READY"||coveredRefs.has(id))continue;
    const eventItem=(state.eventItems??[]).find(item=>item.id===id);
    requirements.push({
      id:`REQ-EVENT-${safe(id)}`,
      rule:"EVENT_PREFLIGHT",
      title:`Event readiness · ${id.replaceAll("_"," ")}`,
      requiredOutcome:`${id.replaceAll("_"," ")} reaches READY or has an explicit accepted mitigation before the event proceeds.`,
      source:"EVENT",
      sourceRef:id,
      owner:eventItem?roleLabel(eventItem.ownerRole):"Unassigned",
      ownerRole:eventItem?.ownerRole??null,
      deadline:"Not configured",
      priority:eventPriority[stateValue],
      status:"OPEN",
      taskId:null,
      verificationPolicy:null,
      evidencePolicy:null,
      dependencies:[],
      escalation:escalationNotConfigured(),
      reason:`Recorded event preflight state is ${stateValue.replaceAll("_"," ")}.`,
      missingDefinitions:[...(!eventItem?["Responsible owner is not configured for this preflight item."]:[]),"Readiness deadline is not configured.","Escalation trigger and target are not configured."],
    });
  }

  for(const audit of state.standardAudits??[]){
    if(!["DUE","IN_PROGRESS","FAILED"].includes(audit.status))continue;
    const priority:RequirementPriority=audit.status==="FAILED"?"AT_RISK":audit.status==="IN_PROGRESS"?"ATTENTION":"ATTENTION";
    requirements.push({
      id:`REQ-AUDIT-${safe(audit.id)}`,
      rule:"STANDARD_AUDIT",
      title:`Standard audit · ${audit.area}`,
      requiredOutcome:audit.status==="FAILED"?(audit.correctiveAction||`${audit.area} is corrected and re-verified against the applicable standard.`):`${audit.area} is inspected and the result is recorded.`,
      source:"STANDARD",
      sourceRef:audit.id,
      owner:audit.verifier||"Unassigned",
      ownerRole:null,
      deadline:audit.due||"Not configured",
      priority,
      status:audit.status==="IN_PROGRESS"?"IN_PROGRESS":"OPEN",
      taskId:null,
      verificationPolicy:null,
      evidencePolicy:null,
      dependencies:[],
      escalation:escalationNotConfigured(),
      reason:`Standard audit is ${audit.status}.`,
      missingDefinitions:[...(!audit.correctiveAction&&audit.status==="FAILED"?["Corrective action has not been recorded."]:[]),"Escalation rule for missed or failed audits is not configured."],
    });
  }

  const rank:Record<RequirementPriority,number>={CRITICAL:4,AT_RISK:3,ATTENTION:2,NORMAL:1};
  return requirements.sort((a,b)=>rank[b.priority]-rank[a.priority]||a.title.localeCompare(b.title));
}

export function summarizeRequirements(requirements:HouseRequirement[]):RequirementSummary{
  return{
    total:requirements.length,
    critical:requirements.filter(item=>item.priority==="CRITICAL").length,
    atRisk:requirements.filter(item=>item.priority==="AT_RISK").length,
    attention:requirements.filter(item=>item.priority==="ATTENTION").length,
    normal:requirements.filter(item=>item.priority==="NORMAL").length,
    awaitingVerification:requirements.filter(item=>item.status==="AWAITING_VERIFICATION").length,
    unassigned:requirements.filter(item=>item.owner==="Unassigned").length,
    missingDefinitions:requirements.filter(item=>item.missingDefinitions.length>0).length,
  };
}
