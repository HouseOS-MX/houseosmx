import {activeRequirement,type Requirement} from "@/domain/requirement";

export interface RequirementEscalationDecision {
 level:"NONE"|"ATTENTION"|"MANAGER"|"GM"|"OWNER";
 reason:string;
 notify:string[];
 overdueMinutes:number|null;
 acknowledged:boolean;
}

/** Only explicit, dated timestamps may start a deadline escalation clock.
 * A bare clock, “Today”, or unzoned timestamp has no durable operating date/zone.
 * Response SLAs remain independent; missing deadline policy never suppresses them.
 */
export function evaluateRequirementEscalation(requirement:Requirement,acknowledged=false,at=new Date().toISOString()):RequirementEscalationDecision{
 const none=(reason:string,overdueMinutes:number|null=null):RequirementEscalationDecision=>({level:"NONE",reason,notify:[],overdueMinutes,acknowledged});
 if(!activeRequirement(requirement))return none("Outcome closed");
 const steps=[...requirement.policy.escalationPolicy].sort((a,b)=>a.afterMinutes-b.afterMinutes);
 if(!steps.length)return none("No published escalation policy");
 const deadline=requirement.deadline;
 if(!deadline||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(deadline))return none("Deadline requires an explicit operating date and time zone");
 const target=Date.parse(deadline),now=Date.parse(at);
 if(!Number.isFinite(target)||!Number.isFinite(now))return none("Deadline clock unavailable");
 if(now<target)return none("Before published deadline",0);
 const overdue=Math.floor((now-target)/60000);
 const matched=steps.filter(step=>Number.isFinite(step.afterMinutes)&&step.afterMinutes>=0&&overdue>=step.afterMinutes).at(-1);
 if(!matched)return none("Within published escalation window",overdue);
 return{level:matched.level,reason:`Published escalation policy · ${overdue} min overdue`,notify:[...new Set(matched.notify)],overdueMinutes:overdue,acknowledged};
}
