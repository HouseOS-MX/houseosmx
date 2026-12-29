import {guestAccessFields,type BriefGuestAccess} from './brief-guest-access';
import type {ActivityStandardDefinition,EventPlan,EventSuccessMeasure} from "@/domain/tools";

export const EVENT_BRIEF_SECTION_ORDER=[
  "Intention",
  "What this event must not become",
  "What makes this activity uniquely Apapacho",
  "Decision Rules",
  "Targets",
  "Master Execution Plan",
] as const;

export function activityBriefFields(plan:EventPlan):Pick<ActivityStandardDefinition,"propertyExpression"|"experienceStandards"|"antiStandards"|"decisionRules">&BriefGuestAccess{
  return{
    ...guestAccessFields(plan),
    propertyExpression:plan.propertyExpression||"",
    experienceStandards:[...(plan.experienceStandards||[])],
    antiStandards:[...(plan.antiStandards||[])],
    decisionRules:[...(plan.decisionRules||[])],
  };
}

export function planBriefFields(definition:ActivityStandardDefinition):Pick<EventPlan,"propertyExpression"|"experienceStandards"|"antiStandards"|"decisionRules">&BriefGuestAccess{
  return{
    ...guestAccessFields(definition),
    propertyExpression:definition.propertyExpression||"",
    experienceStandards:[...(definition.experienceStandards||[])],
    antiStandards:[...(definition.antiStandards||[])],
    decisionRules:[...(definition.decisionRules||[])],
  };
}

export function activityPlanningMeasures(plan:EventPlan):EventSuccessMeasure[]{
  return(plan.successMeasures||[]).map(({actual:_actual,actualVerification:_actualVerification,actualSource:_actualSource,actualActor:_actualActor,actualRecordedAt:_actualRecordedAt,explanation:_explanation,...measure})=>({...measure,explanation:""}));
}

export function occurrenceMeasures(definition:ActivityStandardDefinition,existing?:EventPlan):EventSuccessMeasure[]{
  return(definition.successMeasures||existing?.successMeasures||[]).map(measure=>{
    const result=existing?.successMeasures?.find(row=>row.id===measure.id);
    return{...measure,actual:result?.actual,actualVerification:result?.actualVerification,actualSource:result?.actualSource,actualActor:result?.actualActor,actualRecordedAt:result?.actualRecordedAt,explanation:result?.explanation||""};
  });
}
