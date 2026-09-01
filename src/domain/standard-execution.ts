import type {RequirementEscalationStep} from "@/domain/requirement";

export type StandardTriggerType="CLOUDBEDS_TURNOVER"|"CLOUDBEDS_ARRIVAL_READINESS"|"RUNTIME_TASK"|"GUEST_CASE"|"MAINTENANCE_TICKET"|"EVENT_INSTANCE"|"HANDOVER";
export type StandardDeadlinePolicy={source:"SOURCE"}|{source:"FIXED_OFFSET";offsetMinutes:number}|{source:"NONE"};

export interface ExecutableStandardConfig{
  enabled:boolean;
  trigger:StandardTriggerType;
  checklistId:string;
  requiredOutcome:string;
  ownerFunction:string;
  assignmentCapability?:string;
  evidencePolicy:string[];
  verificationPolicy:string;
  independentVerification:boolean;
  deadline:StandardDeadlinePolicy;
  escalation:RequirementEscalationStep[];
}

export interface ExecutableStandardLike{
  id:string;
  title:string;
  version:number;
  status:string;
  execution?:ExecutableStandardConfig;
}

export function executableStandardErrors(standard:ExecutableStandardLike){
  const execution=standard.execution;if(!execution?.enabled)return[];
  const errors:string[]=[];
  if(standard.status!=="PUBLISHED")errors.push("Standard must be published before it can execute.");
  if(!execution.trigger)errors.push("Execution trigger is required.");
  if(!execution.checklistId.trim())errors.push("Published checklist is required.");
  if(!execution.requiredOutcome.trim())errors.push("Required outcome is required.");
  if(!execution.ownerFunction.trim())errors.push("Owner function is required.");
  if(!execution.verificationPolicy.trim())errors.push("Verification policy is required.");
  if(execution.deadline.source==="FIXED_OFFSET"&&(!Number.isFinite(execution.deadline.offsetMinutes)||execution.deadline.offsetMinutes<0))errors.push("Fixed deadline offset must be zero or greater.");
  for(const step of execution.escalation){if(!Number.isFinite(step.afterMinutes)||step.afterMinutes<0)errors.push("Escalation timing must be zero or greater.");if(!step.notify.length)errors.push("Every escalation step must identify at least one notification target.");}
  return errors;
}

export function isExecutablePublishedStandard(standard:ExecutableStandardLike):standard is ExecutableStandardLike&{execution:ExecutableStandardConfig}{return standard.status==="PUBLISHED"&&Boolean(standard.execution?.enabled)&&executableStandardErrors(standard).length===0;}
