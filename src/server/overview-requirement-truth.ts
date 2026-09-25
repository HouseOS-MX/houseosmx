import {summarizeOverviewRequirements,type OverviewRequirementSummary} from "@/domain/overview-house-condition";
import {activeRequirement} from "@/domain/requirement";
import {applyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {listAllRequirements} from "@/server/binding-store";
import {evaluateRequirementEscalation} from "@/server/requirement-engine";
import {listRequirementLifecycleControls} from "@/server/requirement-lifecycle-store";

const PROPERTY_ID="8335835769864192";

export type OverviewRequirementTruth={ok:true;asOf:string;summary:OverviewRequirementSummary};

export async function getOverviewRequirementTruth():Promise<OverviewRequirementTruth>{
  const [rows,controls]=await Promise.all([
    listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true}),
    listRequirementLifecycleControls(),
  ]);
  const requirements=rows.map(row=>applyRequirementLifecycle(row,controls[row.id])).filter(activeRequirement);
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
  return{ok:true,asOf:new Date().toISOString(),summary};
}

