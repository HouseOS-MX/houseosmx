import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {eventResultsError} from '@/domain/event-execution-plan';
import {eventResultsSnapshot,sameEventResults,type EventResultsSnapshot} from '@/domain/event-results-draft';
import {preserveEventCloseoutCompletion} from '@/domain/event-closeout';
import type {EventPerformanceFactKey,EventPlan,ToolsState} from '@/domain/tools';
import {validDebrief} from './event-debrief-save';
import {appendAuditLedger} from './audit-ledger';
import {getSharedDocument,saveSharedDocument,type StoredUser} from './house-store';
import {getEventNightBarRevenue} from './event-night-bar-revenue';
import {authorizeDataAccess} from './data-access';
import {humanAttributionOf} from '@/domain/human-attribution';
import {eventResultsSaveIssues,type EventResultsSaveIssue} from '@/domain/event-results-feedback';
import {eventSaveRequestId} from '@/domain/event-save-intent';
import {commitEventSave,eventSaveBinding,eventSaveHash,replayEventSave} from './event-save-receipt';
const record=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const fail=(status:number,error:string,validationIssues?:EventResultsSaveIssue[])=>Response.json({ok:false,error,saveState:'REJECTED',...(validationIssues?.length?{validationIssues}:{})},{status,headers:{'cache-control':'no-store'}});
const actualFields=new Set(['actual','actualVerification','actualSource','actualActor','actualRecordedAt','explanation','humanAttribution']);
const definition=(row:Record<string,unknown>)=>Object.fromEntries(Object.entries(row).filter(([k])=>!actualFields.has(k)));
const performanceFields=new Set(['spotsSold','participants','eventRevenue','capacity','guestsInHouse','ticketPrice','commissionAmount','recordedAt','notes','facts']);
function preserveResultsBoundary(planId:string,before:unknown,submitted:unknown,attributed:unknown){
 const previous=before as ToolsState,requested=submitted as ToolsState,stamped=attributed as ToolsState;
 return {...previous,eventPlans:previous.eventPlans.map(plan=>{
  if(plan.id!==planId)return plan;
  const next=requested.eventPlans.find(p=>p.id===planId)!,saved=stamped.eventPlans.find(p=>p.id===planId)!;
  const facts=next.performance?.facts;
  return {...saved,departmentWork:plan.departmentWork,
   successMeasures:plan.successMeasures?.map(prior=>sameEventResults(prior,next.successMeasures?.find(m=>m.id===prior.id))?prior:saved.successMeasures!.find(m=>m.id===prior.id)!),
   debrief:sameEventResults(plan.debrief,next.debrief)?plan.debrief:saved.debrief,
   performance:saved.performance&&{...saved.performance,...(facts?{facts:{...Object.fromEntries(Object.entries(facts).filter(([key])=>key!=='humanAttribution').map(([key,fact])=>[key,sameEventResults(fact,plan.performance?.facts?.[key as EventPerformanceFactKey])?plan.performance!.facts![key as EventPerformanceFactKey]:saved.performance!.facts![key as EventPerformanceFactKey]])),...humanAttributionOf(plan.performance?.facts)}}:{} )}};
 })};
}
function validateResults(value:unknown,plan:EventPlan):string|null{
 const r=record(value);if(!r||Object.keys(r).some(k=>!['performance','successMeasures','debrief'].includes(k)))return 'Only occurrence results and debrief may be saved.';
 if(r.performance!==undefined){const p=record(r.performance);if(!p||Object.keys(p).some(k=>!performanceFields.has(k)))return 'Invalid occurrence performance.';
  if(Object.entries(p).some(([k,v])=>!['facts','notes','recordedAt'].includes(k)&&v!==undefined&&(typeof v!=='number'||!Number.isFinite(v))))return 'Occurrence performance requires finite numeric values.';
  if(p.notes!==undefined&&typeof p.notes!=='string'||p.recordedAt!==undefined&&typeof p.recordedAt!=='string')return 'Invalid occurrence performance text.';
  for(const key of ['participants','eventRevenue','guestsInHouse'])if(!sameEventResults(p[key],(plan.performance as unknown as Record<string,unknown>|undefined)?.[key]))return 'Legacy occurrence totals must remain unchanged.';
  if(p.facts!==undefined){const facts=record(p.facts);if(!facts)return 'Invalid occurrence facts.';
   if('humanAttribution' in facts&&!sameEventResults(facts.humanAttribution,humanAttributionOf(plan.performance?.facts).humanAttribution))return 'Occurrence fact attribution is server-owned.';
   const entries=Object.entries(facts).filter(([key])=>key!=='humanAttribution');
   if(entries.some(([,f])=>!record(f)||Object.keys(record(f)!).some(k=>!['value','verification','source','actor','recordedAt','revenueSalesBasis','humanAttribution'].includes(k))))return 'Invalid occurrence facts.';
   for(const [,f] of entries){const fact=record(f)!;if(['source','actor','recordedAt'].some(k=>fact[k]!==undefined&&typeof fact[k]!=='string'))return 'Invalid occurrence fact provenance.';if(fact.revenueSalesBasis!==undefined&&!['NET_FINISHED_ORDER_SALES','GROSS_BEFORE_DISCOUNTS'].includes(String(fact.revenueSalesBasis)))return 'Invalid nightly Bar sales basis.';}
  }
 }
 if(r.successMeasures!==undefined&&(!Array.isArray(r.successMeasures)||r.successMeasures.some(m=>!record(m))))return 'Invalid occurrence target results.';
 const measures=(r.successMeasures??[]) as Record<string,unknown>[],previous=plan.successMeasures??[];
 if(measures.some(m=>['actualSource','actualActor','actualRecordedAt','explanation'].some(k=>m[k]!==undefined&&typeof m[k]!=='string')))return 'Invalid target result provenance.';
 if(measures.length!==previous.length||new Set(measures.map(m=>m.id)).size!==measures.length||measures.some(m=>!previous.some(old=>old.id===m.id&&sameEventResults(definition(m),definition(old as unknown as Record<string,unknown>)))))return 'Planning target definitions must remain unchanged. Use Event Builder for planning.';
 if(r.debrief!==undefined&&!validDebrief(r.debrief))return 'Invalid occurrence debrief.';
 try{return eventResultsError(r as EventResultsSnapshot)}catch{return 'Invalid occurrence results. Nothing was saved.';}
}
/** Merge only occurrence results into fresh canonical state; task saves are independent. */
export async function saveEventResults(eventId:string,input:unknown,user:StoredUser,profile:AccessProfile){
 const body=record(structuredClone(input));if(!body||!record(body.expectedResults)||Object.keys(body).some(k=>!['results','expectedResults','requestId','occurrenceDate'].includes(k))||body.requestId!==undefined&&!eventSaveRequestId(body.requestId))return fail(400,'Results and their original occurrence snapshot are required. Nothing was saved.');
 const requestId=body.requestId as string|undefined,intentHash=eventSaveHash(body);
 for(let attempt=0;attempt<3;attempt++){
  const access=await authorizeDataAccess(['EVENT_EDIT']);if('response' in access)return access.response;
  if(access.user.id!==user.id)return fail(401,'Authenticated identity changed. Nothing was saved.');
  profile=access.profile;
  const doc=await getSharedDocument('tools'),state=record(doc?.state) as Partial<ToolsState>|null;
  const events=state?.calendarEvents?.filter(e=>e.id===eventId)??[],plans=state?.eventPlans?.filter(p=>p.eventId===eventId)??[];
  if(events.length!==1||plans.length!==1||state!.eventPlans!.filter(p=>p.id===plans[0].id).length!==1)return fail(404,'A unique canonical Event and plan are required. Nothing was saved.');
  const event=events[0],plan=plans[0];
  if(body.occurrenceDate!==undefined&&body.occurrenceDate!==event.date)return fail(409,'The occurrence date changed. Reopen and review before saving.');
  if(!hasPermission(profile,'EVENT_EDIT')||plan.status==='PUBLISHED'&&!hasPermission(profile,'EVENT_PUBLISH'))return fail(403,'Existing Event edit and published-plan authority are required to save results.');
  if(requestId){const replay=await replayEventSave(eventSaveBinding(user,eventId,plan,doc!,requestId,input));if(replay)return replay;}
  if(event.briefArchive||event.status==='ARCHIVED'||plan.status==='ARCHIVED')return fail(409,'Archived occurrences cannot be edited. Nothing was saved.');
  if(!sameEventResults(eventResultsSnapshot(plan),body.expectedResults)){
   if(requestId){const fenced=await commitEventSave({user,eventId,planId:plan.id,kind:'RESULTS',requestId,intentHash,state:state as ToolsState,revision:doc!.revision,rejected:true});if(!fenced.ok)continue;}
   return fail(409,'These occurrence results changed while you were editing. Your entries were not saved; review the newer results before retrying.');
  }
  const invalid=validateResults(body.results,plan);if(invalid)return fail(400,invalid,eventResultsSaveIssues(body.results as EventResultsSnapshot,plan));
  const results=body.results as EventResultsSnapshot;
  if(results.debrief?.improvementOwnerId&&!sameEventResults(results.debrief,plan.debrief)){const owners=state?.people?.filter(p=>p.id===results.debrief!.improvementOwnerId)??[];if(owners.length!==1||!owners[0].active&&plan.debrief?.improvementOwnerId!==owners[0].id)return fail(400,'Select an available improvement owner. Nothing was saved.');results.debrief={...results.debrief,improvementOwner:owners[0].name};}
  const performance=results.performance?{...plan.performance,...structuredClone(results.performance),facts:{...plan.performance?.facts,...structuredClone(results.performance.facts??{})}}:plan.performance;
  let canonicalNight=false;
  const suppliedNight=performance?.facts?.FULL_NIGHT_BAR_REVENUE;
  if(suppliedNight&&!sameEventResults(suppliedNight,plan.performance?.facts?.FULL_NIGHT_BAR_REVENUE)){
   if(suppliedNight.verification!=='UNKNOWN'&&suppliedNight.revenueSalesBasis!=='NET_FINISHED_ORDER_SALES')return fail(400,'Verified full-night Bar revenue requires the net finished-order sales basis.',eventResultsSaveIssues(results,plan));
   const night=await getEventNightBarRevenue(event);
   if(night.state==='VERIFIED_SOURCE'&&night.fact){if(suppliedNight.verification!=='VERIFIED_SOURCE'||suppliedNight.value!==night.fact.value||suppliedNight.source!==night.fact.source)return fail(400,'Full-night Bar revenue must use the canonical net Parrot report displayed for this occurrence.');performance!.facts!.FULL_NIGHT_BAR_REVENUE={...night.fact};canonicalNight=true;}
   else if(suppliedNight.verification==='VERIFIED_SOURCE')return fail(503,'The canonical full-night Bar source could not be verified. Your entries were not saved; retry when the source is available or record an explicitly verified manual net fact.');
  }
  for(const [key,fact] of Object.entries(performance?.facts??{})){if(key==='humanAttribution'||canonicalNight&&key==='FULL_NIGHT_BAR_REVENUE'||fact.verification==='UNKNOWN'||sameEventResults(fact,plan.performance?.facts?.[key as EventPerformanceFactKey]))continue;fact.actor=user.displayName;fact.recordedAt=new Date().toISOString();}
  const successMeasures=plan.successMeasures?.map(prior=>{const submitted=results.successMeasures?.find(m=>m.id===prior.id)!;return {...prior,...Object.fromEntries(Object.entries(submitted).filter(([k])=>actualFields.has(k)&&k!=='humanAttribution'))};});
  const savedPlan=preserveEventCloseoutCompletion(event,{...plan,...results,performance,successMeasures});
  const next={...state,eventPlans:state!.eventPlans!.map(p=>p.id===plan.id?savedPlan:p)} as ToolsState;
  const preserve=(before:unknown,submitted:unknown,attributed:unknown)=>preserveResultsBoundary(plan.id,before,submitted,attributed);
  const saved=requestId?await commitEventSave({user,eventId,planId:plan.id,kind:'RESULTS',requestId,intentHash,state:next,revision:doc!.revision,preserve}):await saveSharedDocument('tools',next,doc!.revision,user.displayName,preserve);if(!saved.ok)continue;
  const persisted=(saved.document.state as ToolsState).eventPlans.find(p=>p.id===plan.id);if(!persisted)throw Error('Canonical storage returned no saved Event Plan.');
  let auditWarning:string|undefined;try{await appendAuditLedger({actor:user.displayName,action:'UPDATE_EVENT_RESULTS',scope:'tools',target:plan.id,changedKeys:['eventPlans'],source:'HOUSE_OS',beforeRevision:doc!.revision,afterRevision:saved.document.revision,note:`Occurrence results saved for ${eventId}.`});}catch{auditWarning='Results saved; audit history is temporarily unavailable.';}
  return Response.json({ok:true,plan:persisted,revision:saved.document.revision,auditWarning},{headers:{'cache-control':'no-store'}});
 }
 return fail(409,'Shared state changed while saving. Your entries were not saved; refresh and retry.');
}
