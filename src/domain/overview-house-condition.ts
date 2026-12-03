import type {RequirementPolicySource,RequirementPriority,RequirementStatus} from "@/domain/requirement";

export type OverviewRequirementTruthState="COMPLETE"|"INCOMPLETE"|"UNAVAILABLE";
export type OverviewHouseCondition="STABLE"|"ATTENTION_REQUIRED"|"ACTION_REQUIRED"|"INCOMPLETE";
export type OverviewInputState="CURRENT"|"PROVISIONAL"|"LAST_CONFIRMED"|"INCOMPLETE"|"UNAVAILABLE";

export type OverviewRequirementRiskItem={
  priority:RequirementPriority;
  status:RequirementStatus;
  policySource:RequirementPolicySource;
  escalated:boolean;
  overdue:boolean;
  pausedAlert?:boolean;
  creationIncomplete?:boolean;
  deadlineIncomplete?:boolean;
};

export type OverviewRequirementSummary={
  population:OverviewRequirementTruthState;
  active:number;
  atRisk:number;
  criticalAtRisk:number;
  overdue:number;
  escalated:number;
  verificationRequired:number;
  governed:number;
  sourceTruth:number;
  governanceGaps:number;
  ambiguous:number;
  alertCounts?:{atRisk:number;verificationRequired:number;escalated:number;overdue:number};
};

export type OverviewHouseConditionInput={
  requirements:OverviewRequirementSummary|null;
  controls:{failed:number;watch:number};
  requiredSources:OverviewInputState[];
  optionalSources?:OverviewInputState[];
};

export type OverviewHouseConditionResult={
  condition:OverviewHouseCondition;
  dataHealth:"COMPLETE"|"PROVISIONAL"|"LAST_CONFIRMED"|"PARTIAL"|"INCOMPLETE";
  reason:string;
};

const materialStatus=new Set<RequirementStatus>(["REJECTED","BLOCKED","DISPUTED"]);
const badSource=(state:OverviewInputState)=>state==="INCOMPLETE"||state==="UNAVAILABLE";

export function summarizeOverviewRequirements(items:OverviewRequirementRiskItem[],includeAlertCounts=false):OverviewRequirementSummary{
  const atRisk=items.filter(item=>item.priority==="CRITICAL"||item.priority==="HIGH"||item.escalated||materialStatus.has(item.status));
  return{
    population:"COMPLETE",
    active:items.length,
    atRisk:atRisk.length,
    ...(includeAlertCounts?{alertCounts:items.reduce((counts,item)=>{
      if(!item.pausedAlert){
        if(item.status==='WAITING_VERIFICATION')counts.verificationRequired++;
        if(item.overdue)counts.overdue++;
        if(item.escalated)counts.escalated++;
      }
      return counts;
    },{atRisk:atRisk.filter(item=>!item.pausedAlert).length,overdue:0,escalated:0,verificationRequired:0})}:{}),
    criticalAtRisk:atRisk.filter(item=>item.priority==="CRITICAL").length,
    overdue:items.filter(item=>item.overdue).length,
    escalated:items.filter(item=>item.escalated).length,
    verificationRequired:items.filter(item=>item.status==="WAITING_VERIFICATION").length,
    governed:items.filter(item=>item.policySource==="PUBLISHED_STANDARD").length,
    sourceTruth:items.filter(item=>item.policySource==="SOURCE_TRUTH").length,
    governanceGaps:items.filter(item=>item.policySource==="LEGACY_UNBOUND").length,
    ambiguous:items.filter(item=>item.creationIncomplete||item.deadlineIncomplete).length,
  };
}

export function deriveOverviewHouseCondition(input:OverviewHouseConditionInput):OverviewHouseConditionResult{
  const required=input.requiredSources;
  if(!input.requirements||input.requirements.population!=="COMPLETE"||required.some(badSource))return{
    condition:"INCOMPLETE",
    dataHealth:"INCOMPLETE",
    reason:"Required operating sources are unavailable or incomplete, so House OS cannot establish the overall condition.",
  };
  const optional=input.optionalSources??[];
  const dataHealth=required.includes("LAST_CONFIRMED")?"LAST_CONFIRMED":required.includes("PROVISIONAL")?"PROVISIONAL":optional.some(badSource)||optional.includes("LAST_CONFIRMED")?"PARTIAL":"COMPLETE";
  if(input.controls.failed>0||input.requirements.criticalAtRisk>0)return{
    condition:"ACTION_REQUIRED",dataHealth,
    reason:input.requirements.criticalAtRisk>0?`${input.requirements.criticalAtRisk} critical Requirement${input.requirements.criticalAtRisk===1?"":"s"} require action.`:`${input.controls.failed} House control${input.controls.failed===1?"":"s"} failed.`,
  };
  if(input.requirements.atRisk>0||input.requirements.verificationRequired>0||input.controls.watch>0||dataHealth==="LAST_CONFIRMED")return{
    condition:"ATTENTION_REQUIRED",dataHealth,
    reason:input.requirements.atRisk>0?`${input.requirements.atRisk} governed or canonically at-risk Requirement${input.requirements.atRisk===1?"":"s"} require attention.`:input.requirements.verificationRequired>0?`${input.requirements.verificationRequired} Requirement${input.requirements.verificationRequired===1?"":"s"} await verification.`:input.controls.watch>0?`${input.controls.watch} House control${input.controls.watch===1?"":"s"} need attention.`:"A required source is available only as last-confirmed truth.",
  };
  return{condition:"STABLE",dataHealth,reason:"Required operating sources are complete, House controls are clear, and no material Requirement risk is active."};
}

