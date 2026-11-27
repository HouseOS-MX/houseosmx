import type {EventPlan} from './tools';
import type {EventPlanDraftState} from './event-execution-plan';
import {EMPTY_EVENT_DEBRIEF} from './event-debrief';
import {humanAttributionOf} from './human-attribution';
export type EventResultsSnapshot=Pick<EventPlan,'performance'|'successMeasures'|'debrief'>;
export const eventResultsSnapshot=(plan:EventResultsSnapshot):EventResultsSnapshot=>({performance:plan.performance,successMeasures:plan.successMeasures,debrief:plan.debrief});
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;
export const sameEventResults=(left:unknown,right:unknown)=>JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
export type EventResultsConflict={key:string;label:string;local:unknown;saved:unknown;allowLocal:boolean};
export type EventResultsEditorState=EventPlanDraftState&{conflicts?:EventResultsConflict[]};
const bare=(value:unknown):unknown=>Array.isArray(value)?value.map(bare):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='humanAttribution').map(([key,v])=>[key,bare(v)])):value;
const sameValue=(a:unknown,b:unknown)=>sameEventResults(bare(a),bare(b));
const attributed=(value:unknown,saved:unknown)=>value&&typeof value==='object'&&!Array.isArray(value)?{...bare(value) as object,...humanAttributionOf(saved)}:value;
/** Explicit three-way review. Facts are atomic so values never acquire another
 * user's verification/source. Only disjoint edits combine without a choice. */
export function reviewEventResultsDraft(current:EventResultsEditorState,incoming:EventPlan):EventResultsEditorState{
 if(current.baseline.eventId!==incoming.eventId||current.baseline.id!==incoming.id)return {...current,conflict:true};
 const before=current.baseline,local=current.draft,conflicts:EventResultsConflict[]=[];
 const merge=(key:string,label:string,a:unknown,b:unknown,c:unknown,allowLocal=true)=>{
  const pending=current.conflicts?.find(row=>row.key===key);
  if(sameValue(b,c)||!pending&&sameValue(a,b))return c;
  if(!pending&&sameValue(a,c))return attributed(b,c);
  conflicts.push({key,label,local:b,saved:c,allowLocal:allowLocal&&(pending?.allowLocal??true)});return attributed(b,c);
 };
 const performance={...incoming.performance} as NonNullable<EventPlan['performance']>;
 const fields=new Set([...Object.keys(before.performance||{}),...Object.keys(local.performance||{}),...Object.keys(incoming.performance||{})]);
 for(const field of fields){if(['facts','humanAttribution','recordedAt'].includes(field))continue;const key=field as keyof typeof performance;
  Object.assign(performance,{[key]:merge('performance.'+key,key==='notes'?'Result notes':key,before.performance?.[key],local.performance?.[key],incoming.performance?.[key])});}
 const facts={...incoming.performance?.facts},factKeys=new Set([...Object.keys(before.performance?.facts||{}),...Object.keys(local.performance?.facts||{}),...Object.keys(facts)]);
 for(const field of factKeys){if(field==='humanAttribution')continue;const key=field as keyof typeof facts;
  facts[key]=merge('fact.'+key,key.toLowerCase().replaceAll('_',' '),before.performance?.facts?.[key],local.performance?.facts?.[key],incoming.performance?.facts?.[key]) as never;}
 if(factKeys.size)performance.facts=facts;
 const measures=incoming.successMeasures?.map(saved=>{const a=before.successMeasures?.find(row=>row.id===saved.id),b=local.successMeasures?.find(row=>row.id===saved.id);
  const actual=new Set(['actual','actualVerification','actualSource','actualActor','actualRecordedAt','explanation','humanAttribution']);
  const definition=(row:unknown)=>row&&typeof row==='object'?Object.fromEntries(Object.entries(row).filter(([key])=>!actual.has(key))):row;
  return merge('measure.'+saved.id,saved.name,a,b,saved,sameValue(definition(a),definition(saved))) as typeof saved;});
 let debrief=incoming.debrief;
 if(!sameValue(before.debrief,local.debrief)){
  const a={...EMPTY_EVENT_DEBRIEF,...before.debrief},b={...EMPTY_EVENT_DEBRIEF,...local.debrief},c={...EMPTY_EVENT_DEBRIEF,...incoming.debrief};
  debrief={...c};
  for(const key of ['worked','improve','surprised','nextChange','standardRevision','standardRevisionNeeded'] as const){
   const labels={worked:'What worked?',improve:'What needs improvement?',surprised:'What surprised us?',nextChange:'What should change next time?',standardRevision:'Standard revision review note',standardRevisionNeeded:'Standard revision needed'};
   Object.assign(debrief,{[key]:merge('debrief.'+key,labels[key],a[key],b[key],c[key])});}
  const owner=(row:typeof a)=>({improvementOwner:row.improvementOwner,improvementOwnerId:row.improvementOwnerId});
  // Legacy missing Notes and an explicitly blank field mean the same content.
  // Preserve absent legacy fields while giving competing text the normal review.
  const notes=merge('debrief.notes','Notes',a.notes??'',b.notes??'',c.notes??'');
  if([a,b,c].some(row=>row.notes!==undefined))Object.assign(debrief,{notes});
  Object.assign(debrief,merge('debrief.owner','Improvement owner',owner(a),owner(b),owner(c)));
 }
 // Removed targets with local edits require review; never restore old definitions.
 for(const row of local.successMeasures||[])if(!incoming.successMeasures?.some(saved=>saved.id===row.id)&&!sameValue(row,before.successMeasures?.find(old=>old.id===row.id)))conflicts.push({key:'removed.'+row.id,label:row.name+' (removed target)',local:row,saved:undefined,allowLocal:false});
 for(const pending of current.conflicts||[])if(pending.key.startsWith('removed.')&&!incoming.successMeasures?.some(row=>'removed.'+row.id===pending.key)&&!conflicts.some(row=>row.key===pending.key))conflicts.push(pending);
 return {baseline:incoming,draft:{...incoming,performance:fields.size||factKeys.size?performance:incoming.performance,successMeasures:measures,debrief},conflict:conflicts.length>0,conflicts};
}
export function resolveEventResultsConflict(current:EventResultsEditorState,key:string,choice:'local'|'saved'):EventResultsEditorState{
 const item=current.conflicts?.find(row=>row.key===key);if(!item||choice==='local'&&!item.allowLocal)return current;
 const draft=structuredClone(current.draft);
 if(choice==='saved'){
  const [kind,...parts]=key.split('.'),field=parts.join('.');
  if(kind==='fact')draft.performance={...draft.performance,facts:{...draft.performance?.facts,[field]:item.saved}};
  else if(kind==='performance')draft.performance={...draft.performance,[field]:item.saved};
  else if(kind==='measure')draft.successMeasures=draft.successMeasures?.map(row=>row.id===field?item.saved as typeof row:row);
  else if(kind==='debrief')draft.debrief=field==='owner'?{...EMPTY_EVENT_DEBRIEF,...draft.debrief,...item.saved as object}:{...EMPTY_EVENT_DEBRIEF,...draft.debrief,[field]:item.saved};
 }
 const conflicts=current.conflicts!.filter(row=>row.key!==key);return {...current,draft,conflicts,conflict:conflicts.length>0};
}
export function eventResultsConflictText(value:unknown):string{
 if(value===undefined||value===null||value==='')return 'Not recorded';
 if(typeof value!=='object')return String(value);
 const row=value as Record<string,unknown>;
 if('verification' in row)return `Value: ${row.value??'Unknown'} · Verification: ${row.verification} · Source: ${row.source||'Not recorded'} · Actor: ${row.actor||'Not recorded'} · Recorded: ${row.recordedAt||'Not recorded'}`;
 if('improvementOwner' in row)return String(row.improvementOwner||'Unassigned');
 return `Actual: ${row.actual??'Unknown'} · Source: ${row.actualSource||'Not recorded'} · ${row.explanation||''}`;
}
export function eventResultsConflictValue(plan:EventPlan,key:string):unknown{
 const [kind,...parts]=key.split('.'),field=parts.join('.');
 if(kind==='fact')return plan.performance?.facts?.[field as keyof NonNullable<NonNullable<EventPlan['performance']>['facts']>];
 if(kind==='performance')return plan.performance?.[field as keyof NonNullable<EventPlan['performance']>];
 if(kind==='measure'||kind==='removed')return plan.successMeasures?.find(row=>row.id===field);
 if(kind==='debrief')return field==='owner'?{improvementOwner:plan.debrief?.improvementOwner,improvementOwnerId:plan.debrief?.improvementOwnerId}:plan.debrief?.[field as keyof NonNullable<EventPlan['debrief']>];
}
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
export function reconcileEventResultsDraft(current:EventResultsEditorState,incoming:EventPlan):EventResultsEditorState{
 if(current.baseline.eventId!==incoming.eventId)return {draft:incoming,baseline:incoming,conflict:false};
 const previous=eventResultsSnapshot(current.baseline),next=eventResultsSnapshot(incoming),draft=eventResultsSnapshot(current.draft);
 if(sameEventResults(previous,next))return {...current,draft:{...incoming,...draft},baseline:incoming,conflict:Boolean(current.conflicts?.length)};
 if(sameEventResults(previous,draft))return {draft:incoming,baseline:incoming,conflict:false};
 return {...current,draft:{...incoming,...draft},conflict:true};
}
