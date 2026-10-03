import type {EventActualFact,EventPerformance,EventSuccessMeasure,StandardTemplateDefinition,ToolsState} from './tools';

/** Approved Lane C definition. These facts describe the same event population. */
export const AVERAGE_GUEST_SPEND_DEFINITION={
 metric:'averageGuestSpend',measurementScope:'EVENT_ATTRIBUTED_BAR',
 numerator:'EVENT_ATTRIBUTED_BAR_REVENUE',denominator:'UNIQUE_EVENT_PARTICIPANTS',unit:'MXN per participant',
} as const;
export const AVERAGE_GUEST_SPEND_CHANGE_NOTE='Governed Average Guest Spend: event-attributed Bar revenue / unique event participants; MXN per participant. No full-night revenue or attendance substitution.';

export function hasAverageGuestSpendBasis(measure:EventSuccessMeasure){
 return measure.metric==='averageGuestSpend'&&measure.measurementScope===AVERAGE_GUEST_SPEND_DEFINITION.measurementScope&&measure.numerator===AVERAGE_GUEST_SPEND_DEFINITION.numerator&&measure.denominator===AVERAGE_GUEST_SPEND_DEFINITION.denominator;
}
export function averageGuestSpendDefinitionError(measure:EventSuccessMeasure){
 return measure.metric==='averageGuestSpend'&&(!hasAverageGuestSpendBasis(measure)||measure.unit!==AVERAGE_GUEST_SPEND_DEFINITION.unit)?'Average Guest Spend requires event-attributed Bar revenue / unique event participants, EVENT_ATTRIBUTED_BAR scope and MXN per participant.':null;
}
export function averageGuestSpendDefinition(measure:EventSuccessMeasure){
 return JSON.stringify([measure.metric,measure.measurementScope,measure.numerator,measure.denominator,measure.unit]);
}
export function eligibleAverageGuestSpendFact(fact:EventActualFact|undefined):fact is EventActualFact&{value:number}{
 return Boolean(fact&&['VERIFIED_SOURCE','VERIFIED_MANUAL'].includes(fact.verification)&&typeof fact.value==='number'&&Number.isFinite(fact.value)&&fact.value>=0&&fact.source?.trim()&&fact.recordedAt&&Number.isFinite(Date.parse(fact.recordedAt))&&(fact.verification!=='VERIFIED_MANUAL'||fact.actor?.trim()));
}
export function averageGuestSpendActual(measure:EventSuccessMeasure,performance:EventPerformance={}){
 if(!hasAverageGuestSpendBasis(measure))return undefined;
 const revenue=performance.facts?.EVENT_ATTRIBUTED_BAR_REVENUE,participants=performance.facts?.UNIQUE_EVENT_PARTICIPANTS;
 if(!eligibleAverageGuestSpendFact(revenue)||!eligibleAverageGuestSpendFact(participants)||participants.value<=0)return undefined;
 const actual=revenue.value/participants.value;
 return Number.isFinite(actual)?actual:undefined;
}

/** The normal clone/review/publish path creates a new version; it never edits its source or any occurrence. */
export function averageGuestSpendStandardRevision(state:Pick<ToolsState,'standards'>,sourceId:string,newId:string,actor:string,at:string):StandardTemplateDefinition{
 const source=state.standards.find(row=>row.id===sourceId);
 if(!source||source.status!=='PUBLISHED'||!source.activityDefinition?.successMeasures?.some(row=>row.metric==='averageGuestSpend'))throw new Error('Choose a published Activity Standard containing Average Guest Spend.');
 if(!newId||state.standards.some(row=>row.id===newId))throw new Error('A new Standard identity is required.');
 if(!actor.trim()||!Number.isFinite(Date.parse(at)))throw new Error('A revision actor and timestamp are required.');
 const revision=structuredClone(source),key=source.activityDefinition.activityKey;
 revision.id=newId;revision.version=Math.max(...state.standards.filter(row=>row.activityDefinition?.activityKey===key).map(row=>row.version))+1;revision.status='DRAFT';
 revision.changeNote=`${AVERAGE_GUEST_SPEND_CHANGE_NOTE} Based on ${source.id} v${source.version}. Prepared ${at} by ${actor}.`;
 revision.activityDefinition!.successMeasures=source.activityDefinition.successMeasures.map(({actual:_actual,actualVerification:_verification,actualSource:_source,actualActor:_actor,actualRecordedAt:_at,explanation:_explanation,...measure})=>({...measure,...(measure.metric==='averageGuestSpend'?AVERAGE_GUEST_SPEND_DEFINITION:{}),explanation:''}));
 return revision;
}
