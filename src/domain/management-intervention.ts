import type {OperatingMode} from "@/domain/operating-mode";
import {escalationRank,type EscalationDecision,type EscalationLevel} from "@/domain/escalation";
import type {RequirementResponseIntervention} from "@/domain/requirement-response";
import type {RequirementCoverageIntervention} from "@/domain/requirement-coverage";
import type {TurnoverArrivalAssessment} from "@/domain/turnover-arrival-risk";

export type ManagementInterventionSource="PUBLISHED_DEADLINE_POLICY"|"RESPONSE_SLA"|"OWNER_COVERAGE"|"TURNOVER_ARRIVAL_RISK"|"OPERATING_MODE"|"NONE";
export type ManagementInterventionContributor={source:Exclude<ManagementInterventionSource,"OPERATING_MODE"|"NONE">;level:Exclude<EscalationLevel,"NONE">;reason:string;notify:string[]};
export type ManagementInterventionDecision={
  level:EscalationLevel;
  observedLevel:EscalationLevel;
  required:boolean;
  reason:string;
  source:ManagementInterventionSource;
  notify:string[];
  contributors:ManagementInterventionContributor[];
};

const sourceOrder:Record<ManagementInterventionContributor["source"],number>={
  PUBLISHED_DEADLINE_POLICY:4,
  TURNOVER_ARRIVAL_RISK:3,
  RESPONSE_SLA:2,
  OWNER_COVERAGE:1,
};

function responseCandidate(input:RequirementResponseIntervention):ManagementInterventionContributor|null{
  if(input.level==="NONE")return null;
  return{source:"RESPONSE_SLA",level:input.level,reason:input.reason,notify:[]};
}
function coverageCandidate(input:RequirementCoverageIntervention):ManagementInterventionContributor|null{
  if(input.level==="NONE")return null;
  return{source:"OWNER_COVERAGE",level:input.level,reason:input.reason,notify:[]};
}
function deadlineCandidate(input:EscalationDecision):ManagementInterventionContributor|null{
  if(input.level==="NONE")return null;
  return{source:"PUBLISHED_DEADLINE_POLICY",level:input.level,reason:input.reason,notify:input.notify};
}
function arrivalCandidate(input?:TurnoverArrivalAssessment):ManagementInterventionContributor|null{
  const level=input?.intervention.level;
  if(level!=="MANAGER"&&level!=="GM")return null;
  return{source:"TURNOVER_ARRIVAL_RISK",level,reason:input!.intervention.reason,notify:[]};
}

/**
 * W3.13 canonical intervention matrix.
 *
 * It does not invent a new threshold. It combines only consequences already
 * produced by published Standard escalation, the approved response SLA,
 * confirmed owner coverage and the approved turnover-arrival timing ladder.
 * OWNER can therefore only originate from an explicit published escalation
 * policy; generic elapsed time, coverage or arrival risk never promotes itself
 * to Owner authority.
 */
export function managementInterventionDecision(input:{
  operatingMode:OperatingMode;
  deadline:EscalationDecision;
  response:RequirementResponseIntervention;
  coverage:RequirementCoverageIntervention;
  arrival?:TurnoverArrivalAssessment;
}):ManagementInterventionDecision{
  const contributors=[deadlineCandidate(input.deadline),responseCandidate(input.response),coverageCandidate(input.coverage),arrivalCandidate(input.arrival)]
    .filter((item):item is ManagementInterventionContributor=>Boolean(item))
    .sort((a,b)=>escalationRank(b.level)-escalationRank(a.level)||sourceOrder[b.source]-sourceOrder[a.source]);
  const primary=contributors[0]||null,observedLevel=primary?.level||"NONE",notify=[...new Set(contributors.flatMap(item=>item.notify))];
  if(input.operatingMode!=="LIVE")return{level:"NONE",observedLevel,required:false,reason:`${input.operatingMode} mode · intervention matrix is observational only${primary?` · would route ${primary.level}: ${primary.reason}`:""}`,source:"OPERATING_MODE",notify:[],contributors};
  if(!primary)return{level:"NONE",observedLevel:"NONE",required:false,reason:"No management intervention required",source:"NONE",notify:[],contributors:[]};
  return{level:primary.level,observedLevel:primary.level,required:true,reason:primary.reason,source:primary.source,notify,contributors};
}
