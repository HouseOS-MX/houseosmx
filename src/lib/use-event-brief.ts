'use client';
import {useEffect,useRef,useState} from 'react';
import {sameEventResults} from '@/domain/event-results-draft';
import type {EventBriefCore,EventBriefContext,EventBriefHistory} from '@/domain/event-brief-read';
import type {EventPlan} from '@/domain/tools';
export type EventBriefReading=Omit<EventBriefCore,'contextVersion'>&{identity:string;contextVersion:string|null;contextState:'LOADING'|'AVAILABLE'|'UNAVAILABLE'|'STALE'|'DENIED';historyState:'NOT_LOADED'|'LOADING'|'AVAILABLE'|'UNAVAILABLE';contextError?:string;historyError?:string;nightBarRevenue:EventBriefContext['nightBarRevenue'];requirements:EventBriefContext['requirements'];requirementsState:'LOADING'|'AVAILABLE'|'UNAVAILABLE';requirementCounts:EventBriefContext['requirementCounts'];marketing:EventBriefContext['marketing'];history:EventBriefHistory['history']|null};
const object=(v:unknown):v is Record<string,any>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const revision=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const deniedMessage='Current brief access could not be confirmed. Revalidate your access before editing.';
const denyReading=(value:EventBriefReading):EventBriefReading=>({...value,contextState:'DENIED',contextError:deniedMessage,...(value.historyState==='LOADING'?{historyState:'UNAVAILABLE' as const,historyError:deniedMessage}:{})});
function initialReading(value:unknown,id:string,identity:string):EventBriefReading{
 if(!object(value)||!value.ok||!revision(value.revision)||value.event?.id!==id||typeof value.event?.date!=='string'||!(value.plan===null||object(value.plan)&&typeof value.plan.id==='string'&&value.plan.eventId===id)||!Array.isArray(value.approvedActions)||!Array.isArray(value.debriefPeople)||typeof value.canEditDebrief!=='boolean')throw Error('The response does not identify the authorized saved brief.');
 if(typeof value.contextVersion==='string'&&/^[a-f0-9]{64}$/.test(value.contextVersion))return{...value,identity,contextState:'LOADING',historyState:'NOT_LOADED',nightBarRevenue:{state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',serviceDate:value.event.date,explanation:'Canonical Bar context is still loading. No new total is inferred.'},requirements:null,requirementsState:'LOADING',requirementCounts:null,marketing:null,history:null} as EventBriefReading;
 // Rolling deployments and existing complete API fixtures remain compatible;
 // an incomplete response is never mistaken for a complete empty source.
 if(!Array.isArray(value.history)||!Array.isArray(value.marketing)||!(value.requirements===null||Array.isArray(value.requirements))||!['AVAILABLE','UNAVAILABLE'].includes(value.requirementsState)||!object(value.nightBarRevenue))throw Error('Saved brief context could not be established.');
 return{...value,identity,contextVersion:null,contextState:'AVAILABLE',historyState:'AVAILABLE'} as EventBriefReading;
}
const sameTarget=(a:EventBriefReading,b:EventBriefReading)=>a.identity===b.identity&&a.event.id===b.event.id&&a.event.date===b.event.date&&a.plan?.id===b.plan?.id;
const sameCore=(a:EventBriefReading,b:EventBriefReading)=>sameTarget(a,b)&&a.revision===b.revision&&a.contextVersion===b.contextVersion&&sameEventResults(a.plan,b.plan);
function validContext(value:unknown,core:EventBriefReading):value is EventBriefContext{
 if(!object(value)||!value.ok||!revision(value.revision)||value.revision<core.revision||value.contextVersion!==core.contextVersion||value.eventId!==core.event.id||value.date!==core.event.date||value.planId!==(core.plan?.id??null))return false;
 const night=value.nightBarRevenue;if(!object(night)||!['UNKNOWN','VERIFIED_SOURCE'].includes(night.state)||night.basis!=='NET_FINISHED_ORDER_SALES'||night.serviceDate!==null&&night.serviceDate!==core.event.date||typeof night.explanation!=='string')return false;
 if(night.state==='VERIFIED_SOURCE'&&(!object(night.fact)||!Number.isFinite(night.fact.value)||night.fact.verification!=='VERIFIED_SOURCE'||night.fact.revenueSalesBasis!=='NET_FINISHED_ORDER_SALES'||typeof night.fact.source!=='string'||!Number.isFinite(Date.parse(night.fact.recordedAt))))return false;
 if(value.marketing!==null&&(!Array.isArray(value.marketing)||value.marketing.some((row:unknown)=>!object(row)||row.eventId!==core.event.id||typeof row.id!=='string')))return false;
 if(value.requirementsState==='UNAVAILABLE')return value.requirements===null&&value.requirementCounts===null;
 if(value.requirementsState!=='AVAILABLE'||!Array.isArray(value.requirements)||value.requirements.some((row:unknown)=>!object(row)||typeof row.id!=='string'||!(row.eventId===core.event.id||row.subjectType==='EVENT'&&row.subjectId===core.event.id))||!object(value.requirementCounts))return false;
 const rows=value.requirements,counts=value.requirementCounts;
 return counts.open===rows.length&&counts.critical===rows.filter((row:any)=>row.priority==='CRITICAL').length&&counts.high===rows.filter((row:any)=>row.priority==='HIGH').length&&counts.waitingVerification===rows.filter((row:any)=>row.status==='WAITING_VERIFICATION').length;
}
export function useEventBrief(eventId:string,identity:string){
 const [data,setData]=useState<EventBriefReading|null>(null),[error,setError]=useState(''),[refreshing,setRefreshing]=useState(false);
 const current=useRef(data);current.current=data;
 const scope=useRef({eventId,identity});scope.current={eventId,identity};
 const sequence=useRef(0),controller=useRef<AbortController|null>(null),historyController=useRef<AbortController|null>(null),historyBusy=useRef(false);
 const coreBusy=useRef(false);
 const isCurrent=(id:string,who:string,run:number)=>scope.current.eventId===id&&scope.current.identity===who&&sequence.current===run;
 const context=async(core:EventBriefReading,run:number,signal:AbortSignal)=>{
  let denied=false;
  try{const response=await fetch(`/api/events/${encodeURIComponent(eventId)}/command?view=brief-context&contextVersion=${core.contextVersion}`,{cache:'no-store',signal});denied=[401,403].includes(response.status);if(denied)throw Error(deniedMessage);const body=await response.json();
   if(!response.ok||!validContext(body,core))throw Error(response.status===409?'The saved brief changed before its supporting context was read.':'Supporting context could not be confirmed.');
   if(!isCurrent(eventId,identity,run))return;
   setData(latest=>latest&&latest.contextState!=='DENIED'&&sameCore(latest,core)?{...latest,contextState:'AVAILABLE',contextError:undefined,requirements:body.requirements,requirementsState:body.requirementsState,requirementCounts:body.requirementCounts,marketing:body.marketing,nightBarRevenue:body.nightBarRevenue}:latest);
  }catch(reason){if(isCurrent(eventId,identity,run)&&!signal.aborted)setData(latest=>latest&&(denied?sameTarget(latest,core):sameCore(latest,core))?denied?denyReading(latest):latest.contextState==='DENIED'?latest:{...latest,contextState:'UNAVAILABLE',requirementsState:'UNAVAILABLE',contextError:reason instanceof Error?reason.message:'Supporting context unavailable.'}:latest);}
 };
 const reload=async(retain=true)=>{
  if(retain&&coreBusy.current)return;coreBusy.current=true;setRefreshing(true);
  const run=++sequence.current;controller.current?.abort();historyController.current?.abort();historyBusy.current=false;const abort=new AbortController();controller.current=abort;setError('');if(!retain)setData(null);
  else setData(latest=>latest?.historyState==='LOADING'?{...latest,historyState:'UNAVAILABLE',historyError:'The history read was superseded by a saved-context refresh.'}:latest);
  let denied=false;
  try{const response=await fetch(`/api/events/${encodeURIComponent(eventId)}/command?view=brief`,{cache:'no-store',signal:abort.signal});denied=[401,403].includes(response.status);if(denied)throw Error(deniedMessage);const body=await response.json();if(!response.ok)throw Error(body.error||'The saved brief is unavailable.');const core=initialReading(body,eventId,identity);if(!isCurrent(eventId,identity,run))return;setData(core);if(core.contextVersion)void context(core,run,abort.signal);}
  catch(reason){if(isCurrent(eventId,identity,run)&&!abort.signal.aborted){setError(reason instanceof Error?reason.message:'The saved brief is unavailable.');if(denied)setData(latest=>latest?denyReading(latest):latest);}}
  finally{if(isCurrent(eventId,identity,run)){coreBusy.current=false;setRefreshing(false);}}
 };
 useEffect(()=>{
  if(typeof window==='undefined'||typeof window.addEventListener!=='function')return;
  const changed=(e:Event)=>{if((e as CustomEvent).detail===eventId)void reload(true)};
  window.addEventListener('event-date-changed',changed);
  return()=>window.removeEventListener('event-date-changed',changed);
 },[eventId,identity]);
 useEffect(()=>{void reload(false);return()=>{sequence.current++;controller.current?.abort();historyController.current?.abort();};
 // Every request is scoped to the actual current identity and occurrence.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[eventId,identity]);
 const loadHistory=async()=>{
  const core=current.current;if(!core||historyBusy.current||core.identity!==identity||core.event.id!==eventId)return;
  const run=sequence.current,abort=new AbortController();historyController.current=abort;historyBusy.current=true;setData(latest=>latest&&sameTarget(latest,core)?{...latest,historyState:'LOADING',historyError:undefined}:latest);
  let denied=false;
  const query=new URLSearchParams({view:'history',date:core.event.date,planId:core.plan?.id??'',minimumRevision:String(core.revision)});
  try{const response=await fetch(`/api/events/${encodeURIComponent(eventId)}/command?${query}`,{cache:'no-store',signal:abort.signal});
   denied=[401,403].includes(response.status);if(denied)throw Error(deniedMessage);const body=await response.json();
   if(!response.ok||!body?.ok||body.eventId!==eventId||body.date!==core.event.date||body.planId!==(core.plan?.id??null)||!revision(body.revision)||body.revision<core.revision||!Array.isArray(body.history)||body.history.some((row:any)=>!object(row)||row.entityType!=='EVENT'||row.entityId!==eventId||typeof row.id!=='string'||typeof row.actor!=='string'||typeof row.eventType!=='string'||!Number.isFinite(Date.parse(row.occurredAt))))throw Error('The selected occurrence history could not be confirmed.');
   if(isCurrent(eventId,identity,run))setData(latest=>latest&&latest.contextState!=='DENIED'&&sameTarget(latest,core)?body.revision>=latest.revision?{...latest,historyState:'AVAILABLE',history:body.history}:{...latest,historyState:'UNAVAILABLE',historyError:'The brief changed while history was loading. Retry its current history.'}:latest);
  }catch(reason){if(isCurrent(eventId,identity,run)&&!abort.signal.aborted)setData(latest=>latest&&sameTarget(latest,core)?{...(denied?denyReading(latest):latest),historyState:'UNAVAILABLE',historyError:denied?deniedMessage:reason instanceof Error?reason.message:'History unavailable.'}:latest);}
  finally{if(isCurrent(eventId,identity,run))historyBusy.current=false;}
 };
 const acceptSaved=(plan:EventPlan,revision:number)=>setData(latest=>latest?.identity===identity&&latest.event.id===eventId&&plan.eventId===eventId&&latest.plan?.id===plan.id&&Number.isSafeInteger(revision)&&revision>=latest.revision?{...latest,plan,revision,contextState:latest.contextState==='DENIED'?'DENIED':latest.contextVersion?'STALE':latest.contextState}:latest);
 return{data:data?.identity===identity&&data.event.id===eventId?data:null,error,refreshing,reload:()=>reload(true),loadHistory,acceptSaved};
}
