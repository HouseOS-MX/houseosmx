import type {RequirementEscalationStep} from "@/domain/requirement";

export type StandardTriggerType="GUEST_BIRTHDAY_ACTIVATION"|"CLOUDBEDS_TURNOVER"|"CLOUDBEDS_ARRIVAL_READINESS"|"CLOUDBEDS_STAYOVER"|"CLOUDBEDS_CAPACITY"|"CLOUDBEDS_GUEST_DOB_CAPTURE"|"CLOUDBEDS_GUEST_NATIONALITY_CAPTURE"|"CLOUDBEDS_FUTURE_OCCUPANCY"|"PARROT_BAR_REVENUE_PACE"|"RUNTIME_TASK"|"ROOM_STATE"|"ROSTER_STATE"|"GUEST_CASE"|"MAINTENANCE_TICKET"|"EVENT_INSTANCE"|"HANDOVER"|"STANDARD_AUDIT";
export type StandardConditionOperator="EQ"|"NEQ"|"IN"|"NOT_IN"|"CONTAINS"|"NOT_CONTAINS"|"EXISTS"|"NOT_EXISTS"|"GT"|"GTE"|"LT"|"LTE";
export interface StandardCondition{field:string;operator:StandardConditionOperator;value?:string;}
export type StandardDeadlinePolicy={source:"SOURCE"}|{source:"FIXED_OFFSET";offsetMinutes:number}|{source:"NONE"};

export interface ExecutableStandardConfig{
  enabled:boolean;
  trigger:StandardTriggerType;
  conditions?:StandardCondition[];
  checklistId:string;
  requiredOutcome:string;
  ownerFunction:string;
  assignmentCapability?:string;
  /** Defaults to true. False keeps accountability at the function level. */
  automaticAssignment?:boolean;
  evidencePolicy:string[];
  verificationPolicy:string;
  independentVerification:boolean;
  deadline:StandardDeadlinePolicy;
  escalation:RequirementEscalationStep[];
}

export interface ExecutableStandardLike{id:string;title:string;version:number;status:string;execution?:ExecutableStandardConfig;}

const operators=new Set<StandardConditionOperator>(["EQ","NEQ","IN","NOT_IN","CONTAINS","NOT_CONTAINS","EXISTS","NOT_EXISTS","GT","GTE","LT","LTE"]);
const readPath=(context:Record<string,unknown>,path:string)=>path.split(".").filter(Boolean).reduce<unknown>((value,key)=>value&&typeof value==="object"&&!Array.isArray(value)?(value as Record<string,unknown>)[key]:undefined,context);
const scalar=(value:unknown)=>typeof value==="string"||typeof value==="number"||typeof value==="boolean"?String(value).trim():"";
const list=(value:unknown)=>Array.isArray(value)?value.map(scalar).filter(Boolean):scalar(value).split(",").map(item=>item.trim()).filter(Boolean);
const number=(value:unknown)=>{const parsed=Number(scalar(value));return Number.isFinite(parsed)?parsed:null;};
const exists=(value:unknown)=>value!==undefined&&value!==null&&(!(typeof value==="string")||Boolean(value.trim()));

export function standardConditionMatches(condition:StandardCondition,context:Record<string,unknown>){
  const actual=readPath(context,condition.field),expected=condition.value??"";
  switch(condition.operator){
    case"EXISTS":return exists(actual);
    case"NOT_EXISTS":return !exists(actual);
    case"EQ":return scalar(actual).toLocaleLowerCase()===expected.trim().toLocaleLowerCase();
    case"NEQ":return scalar(actual).toLocaleLowerCase()!==expected.trim().toLocaleLowerCase();
    case"IN":return list(expected).map(v=>v.toLocaleLowerCase()).includes(scalar(actual).toLocaleLowerCase());
    case"NOT_IN":return !list(expected).map(v=>v.toLocaleLowerCase()).includes(scalar(actual).toLocaleLowerCase());
    case"CONTAINS":return Array.isArray(actual)?list(actual).map(v=>v.toLocaleLowerCase()).includes(expected.trim().toLocaleLowerCase()):scalar(actual).toLocaleLowerCase().includes(expected.trim().toLocaleLowerCase());
    case"NOT_CONTAINS":return Array.isArray(actual)?!list(actual).map(v=>v.toLocaleLowerCase()).includes(expected.trim().toLocaleLowerCase()):!scalar(actual).toLocaleLowerCase().includes(expected.trim().toLocaleLowerCase());
    case"GT":{const a=number(actual),b=number(expected);return a!==null&&b!==null&&a>b;}
    case"GTE":{const a=number(actual),b=number(expected);return a!==null&&b!==null&&a>=b;}
    case"LT":{const a=number(actual),b=number(expected);return a!==null&&b!==null&&a<b;}
    case"LTE":{const a=number(actual),b=number(expected);return a!==null&&b!==null&&a<=b;}
  }
}

export function standardMatchesContext(standard:ExecutableStandardLike,context:Record<string,unknown>){return (standard.execution?.conditions||[]).every(condition=>standardConditionMatches(condition,context));}

export function executableStandardErrors(standard:ExecutableStandardLike){
  const execution=standard.execution;if(!execution?.enabled)return[];
  const errors:string[]=[];
  if(standard.status!=="PUBLISHED")errors.push("Standard must be published before it can execute.");
  if(!execution.trigger)errors.push("Execution trigger is required.");
  for(const condition of execution.conditions||[]){if(!condition.field.trim())errors.push("Every rule condition requires a source field.");if(!operators.has(condition.operator))errors.push(`Unsupported rule operator: ${condition.operator}.`);if(!["EXISTS","NOT_EXISTS"].includes(condition.operator)&&!condition.value?.trim())errors.push(`Rule ${condition.field} ${condition.operator} requires a value.`);}
  if(!execution.checklistId.trim()&&!execution.verificationPolicy.toUpperCase().startsWith("SYSTEM"))errors.push("Published checklist is required unless authoritative system evidence performs verification.");
  if(!execution.requiredOutcome.trim())errors.push("Required outcome is required.");
  if(!execution.ownerFunction.trim())errors.push("Owner function is required.");
  if(!execution.verificationPolicy.trim())errors.push("Verification policy is required.");
  if(execution.deadline.source==="FIXED_OFFSET"&&(!Number.isFinite(execution.deadline.offsetMinutes)||execution.deadline.offsetMinutes<0))errors.push("Fixed deadline offset must be zero or greater.");
  for(const step of execution.escalation){if(!Number.isFinite(step.afterMinutes)||step.afterMinutes<0)errors.push("Escalation timing must be zero or greater.");if(!step.notify.length)errors.push("Every escalation step must identify at least one notification target.");}
  return errors;
}

export function isExecutablePublishedStandard(standard:ExecutableStandardLike):standard is ExecutableStandardLike&{execution:ExecutableStandardConfig}{return standard.status==="PUBLISHED"&&Boolean(standard.execution?.enabled)&&executableStandardErrors(standard).length===0;}
