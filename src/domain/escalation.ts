import type {ControlItem} from "@/domain/control-item";

export type EscalationLevel="NONE"|"ATTENTION"|"MANAGER"|"GM"|"OWNER";
export type ControlAcknowledgement={controlId:string;acknowledgedAt:string;acknowledgedBy:string;note?:string};
export type EscalationDecision={level:EscalationLevel;reason:string;notify:string[];overdueMinutes:number|null;acknowledged:boolean};
export type EscalationPolicyStep={afterMinutes:number;level:Exclude<EscalationLevel,"NONE">;notify:string[]};

function mexicoClock(){const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(parts.find(x=>x.type==="hour")?.value||0)*60+Number(parts.find(x=>x.type==="minute")?.value||0)}
function parseDeadline(value:string){const absolute=Date.parse(value);if(Number.isFinite(absolute))return Math.max(0,Math.floor((Date.now()-absolute)/60_000));const match=value.match(/(?:T|^)(\d{1,2}):(\d{2})/);if(!match)return null;const h=Number(match[1]),m=Number(match[2]);if(h<0||h>23||m<0||m>59)return null;return Math.max(0,mexicoClock()-(h*60+m));}

/**
 * Compatibility evaluator. House OS no longer invents escalation timing or routing.
 * Callers must pass policy steps copied from a published Standard. With no policy,
 * an open/overdue item remains visible but is not escalated automatically.
 */
export function evaluateEscalation(item:ControlItem,ack?:ControlAcknowledgement|null,policy:EscalationPolicyStep[]=[]):EscalationDecision{
  if(["VERIFIED","RESOLVED"].includes(item.status))return{level:"NONE",reason:"Outcome closed",notify:[],overdueMinutes:null,acknowledged:Boolean(ack)};
  const overdueMinutes=parseDeadline(item.deadline);const steps=[...policy].filter(step=>Number.isFinite(step.afterMinutes)&&step.afterMinutes>=0).sort((a,b)=>a.afterMinutes-b.afterMinutes);
  if(!steps.length)return{level:"NONE",reason:"No published escalation policy",notify:[],overdueMinutes,acknowledged:Boolean(ack)};
  if(overdueMinutes===null)return{level:"NONE",reason:"Published policy exists; source deadline cannot yet be evaluated",notify:[],overdueMinutes:null,acknowledged:Boolean(ack)};
  const matched=steps.filter(step=>overdueMinutes>=step.afterMinutes).at(-1);if(!matched)return{level:"NONE",reason:"Within published escalation window",notify:[],overdueMinutes,acknowledged:Boolean(ack)};
  return{level:matched.level,reason:`Published escalation policy · ${overdueMinutes} min overdue`,notify:[...new Set(matched.notify)],overdueMinutes,acknowledged:Boolean(ack)};
}

export const escalationRank=(level:EscalationLevel)=>({OWNER:5,GM:4,MANAGER:3,ATTENTION:2,NONE:1}[level]);
