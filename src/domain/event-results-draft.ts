import type {EventPlan} from './tools';
import type {EventPlanDraftState} from './event-execution-plan';
export type EventResultsSnapshot=Pick<EventPlan,'performance'|'successMeasures'|'debrief'>;
export const eventResultsSnapshot=(plan:EventResultsSnapshot):EventResultsSnapshot=>({performance:plan.performance,successMeasures:plan.successMeasures,debrief:plan.debrief});
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;
export const sameEventResults=(left:unknown,right:unknown)=>JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
export function reconcileEventResultsDraft(current:EventPlanDraftState,incoming:EventPlan):EventPlanDraftState{
 if(current.baseline.eventId!==incoming.eventId)return {draft:incoming,baseline:incoming,conflict:false};
 const previous=eventResultsSnapshot(current.baseline),next=eventResultsSnapshot(incoming),draft=eventResultsSnapshot(current.draft);
 if(sameEventResults(previous,next))return {draft:{...incoming,...draft},baseline:incoming,conflict:false};
 if(sameEventResults(previous,draft))return {draft:incoming,baseline:incoming,conflict:false};
 return {...current,draft:{...incoming,...draft},conflict:true};
}
