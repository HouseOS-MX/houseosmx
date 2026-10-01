import {summarizeOverviewRequirements,type OverviewRequirementSummary} from "@/domain/overview-house-condition";
import {getCurrentRequirementPopulation} from "@/server/current-requirement-demand";
import {evaluateRequirementEscalation} from "@/server/requirement-engine";

const PROPERTY_ID="8335835769864192";

export type OverviewRequirementTruth={ok:true;asOf:string;summary:OverviewRequirementSummary};

export async function getOverviewRequirementTruth():Promise<OverviewRequirementTruth>{
  const population=await getCurrentRequirementPopulation(),requirements=population.current;
  const summary=summarizeOverviewRequirements(requirements.map(requirement=>{
    const escalation=evaluateRequirementEscalation(requirement);
    return{
      priority:requirement.priority,
      status:requirement.status,
      policySource:requirement.policy.source,
      escalated:escalation.level!=="NONE",
      overdue:(escalation.overdueMinutes??0)>0,
      creationIncomplete:Boolean(requirement.policy.creationIssue),
      deadlineIncomplete:Boolean(requirement.policy.deadlineIssue),
    };
  }));
  if(!population.sourceEstablished)summary.population='INCOMPLETE';
  return{ok:true,asOf:new Date().toISOString(),summary};
}

