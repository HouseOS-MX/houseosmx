import type {EventPlan} from './tools';
import type {EventPlanDraftState} from './event-execution-plan';
export type EventResultsSnapshot=Pick<EventPlan,'performance'|'successMeasures'|'debrief'>;
export const eventResultsSnapshot=(plan:EventResultsSnapshot):EventResultsSnapshot=>({performance:plan.performance,successMeasures:plan.successMeasures,debrief:plan.debrief});
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;
export const sameEventResults=(left:unknown,right:unknown)=>JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
/** Apply only edits made after submission over the acknowledged canonical result.
 * Unedited fields keep server-owned provenance and normalized values. */
function editsSince(submitted:unknown,current:unknown,saved:unknown):unknown{
 if(sameEventResults(submitted,current))return saved;
 if(Array.isArray(submitted)&&Array.isArray(current)&&Array.isArray(saved))return current.map((row,index)=>{
  const id=row&&typeof row==='object'?row.id:undefined;
  return editsSince(id?submitted.find(old=>old.id===id):submitted[index],row,id?saved.find(old=>old.id===id):saved[index]);
 });
 if(submitted&&current&&typeof submitted==='object'&&typeof current==='object'&&!Array.isArray(current)){
  const before=submitted as Record<string,unknown>,after=current as Record<string,unknown>,result={...(saved as Record<string,unknown>)};
  for(const key of new Set([...Object.keys(before),...Object.keys(after)]))if(!sameEventResults(before[key],after[key]))result[key]=editsSince(before[key],after[key],result[key]);
  return result;
 }
 return current;
}
export function acknowledgeEventResultsSave(current:EventPlanDraftState,submitted:EventPlan,saved:EventPlan):EventPlanDraftState{
 if(current.draft.eventId!==saved.eventId||current.draft.id!==saved.id)return current;
 const results=editsSince(eventResultsSnapshot(submitted),eventResultsSnapshot(current.draft),eventResultsSnapshot(saved)) as EventResultsSnapshot;
 return {baseline:saved,draft:{...saved,...results},conflict:false};
}
export function reconcileEventResultsDraft(current:EventPlanDraftState,incoming:EventPlan):EventPlanDraftState{
 if(current.baseline.eventId!==incoming.eventId)return {draft:incoming,baseline:incoming,conflict:false};
 const previous=eventResultsSnapshot(current.baseline),next=eventResultsSnapshot(incoming),draft=eventResultsSnapshot(current.draft);
 if(sameEventResults(previous,next))return {draft:{...incoming,...draft},baseline:incoming,conflict:false};
 if(sameEventResults(previous,draft))return {draft:incoming,baseline:incoming,conflict:false};
 return {...current,draft:{...incoming,...draft},conflict:true};
}
