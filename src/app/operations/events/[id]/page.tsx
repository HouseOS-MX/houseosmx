"use client";

import {EventBriefContext} from '@/components/EventBriefContext';
import {EventCommandBrief} from '@/components/EventCommandBrief';
import {EventCommandExecution} from '@/components/EventCommandExecution';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {EventCloseoutStatus} from '@/components/EventCloseoutStatus';
import {useAccessSession} from '@/components/AccessGate';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import {previousOccurrenceLearning} from '@/domain/event-debrief';
import {acknowledgeEventResultsSave,eventResultsSnapshot,reconcileEventResultsDraft,sameEventResults} from '@/domain/event-results-draft';
import {eventNightPerformance,type EventNightBarRevenue} from '@/domain/event-night-bar-revenue';
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {useParams} from "next/navigation";
import {PageHeader} from "@/components/Primitives";
import type {CalendarEvent,EventDepartmentWork,EventPlan,MarketingItem,RosterPerson} from "@/domain/tools";
import type {Requirement} from "@/domain/requirement";
import type {OperationalEvent} from "@/server/binding-store";

import {canAccessProductionPath} from '@/config/access/production-route-permissions';

type Payload={ok:true;nightBarRevenue:EventNightBarRevenue;event:CalendarEvent;plan:EventPlan|null;canEditDebrief:boolean;canExecuteAssignedActions?:boolean;debriefPeople:RosterPerson[];approvedActions:EventDepartmentWork[];requirements:Requirement[]|null;requirementsState:"AVAILABLE"|"UNAVAILABLE";marketing:MarketingItem[];history:OperationalEvent[];planPublished:boolean;requirementCounts:{open:number;critical:number;high:number;waitingVerification:number}|null};
const block=(title:string,items:string[])=><section className="card"><div className="cardhead"><h3>{title}</h3><span>{items.length}</span></div>{items.length?<div className="rows">{items.map(item=><div className="row" key={item}><div><b>{item}</b></div></div>)}</div>:<p className="policy">Nothing has been published for this section.</p>}</section>;

function CommandResults({event,plan,nightBarRevenue,canEditDebrief,people,onSaved}:{event:CalendarEvent;plan:EventPlan;nightBarRevenue?:EventNightBarRevenue;canEditDebrief:boolean;people:RosterPerson[];onSaved:(plan:EventPlan)=>void}){
 const {state,refreshToolsConfirmed}=useToolsRuntime(),{profile,user}=useAccessSession();
 const canEdit=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(plan.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const canonical=(canEdit?state.eventPlans.find(row=>row.eventId===event.id&&row.id===plan.id):null)||plan;
 const canonicalFingerprint=JSON.stringify(canonical);
 const [editor,setEditor]=useState({draft:canonical,baseline:canonical,conflict:false}),[saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [draftLoaded,setDraftLoaded]=useState(false),draftKey=`houseos:event-results-draft:v1:${user.id}:${event.id}`;
 const [recoveryWarning,setRecoveryWarning]=useState('');
 const inFlight=useRef(false),mounted=useRef(true),editVersion=useRef(0);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{
  try{const raw=window.sessionStorage.getItem(draftKey),cached=raw?JSON.parse(raw):null;
   if(cached&&cached.planId===plan.id&&Date.now()-cached.savedAt<24*60*60*1000&&cached.baseline&&cached.draft&&(canEdit||canEditDebrief)){
    const baseline=canEdit?cached.baseline:{debrief:cached.baseline.debrief},draft=canEdit?cached.draft:{debrief:cached.draft.debrief};
    setEditor(reconcileEventResultsDraft({baseline:{...canonical,...baseline},draft:{...canonical,...draft},conflict:false},canonical));
    setNotice('Recovered your unsaved entries for this occurrence. Review before saving.');
   }
  }catch{setRecoveryWarning('Draft recovery is unavailable in this browser. Keep this page open until the save succeeds.')}finally{setDraftLoaded(true)}
 },[draftKey]);
 useEffect(()=>{if(!draftLoaded||!(canEdit||canEditDebrief))return;try{
  const baseline=canEdit?eventResultsSnapshot(editor.baseline):{debrief:editor.baseline.debrief},draft=canEdit?eventResultsSnapshot(editor.draft):{debrief:editor.draft.debrief};
  if(sameEventResults(baseline,draft))window.sessionStorage.removeItem(draftKey);
  else window.sessionStorage.setItem(draftKey,JSON.stringify({planId:plan.id,savedAt:Date.now(),baseline,draft}));
 }catch{setRecoveryWarning('Draft recovery is unavailable in this browser. Keep this page open until the save succeeds.')}},[editor,draftLoaded,draftKey,canEdit,canEditDebrief,plan.id]);
 useEffect(()=>setEditor(current=>reconcileEventResultsDraft(current,canonical)),[canonicalFingerprint]);
 const draft=editor.draft,setDraft=(next:EventPlan)=>{editVersion.current++;setEditor(current=>({...current,draft:next}))};
 const priorLearning=canEdit?previousOccurrenceLearning(state,event):null;
 const save=async()=>{if(inFlight.current)return;inFlight.current=true;const submitted=draft,version=editVersion.current;setSaving(true);setNotice('');setError('');let accepted=false;try{
  if(submitted.eventId!==event.id||editor.baseline.eventId!==event.id||submitted.id!==plan.id)throw Error('Occurrence changed. Reopen the selected date before saving. Your entries remain in this tab.');
  let saved:EventPlan,warning='';
  {
   const results=eventResultsSnapshot(draft);
   if(nightBarRevenue?.state==='VERIFIED_SOURCE')results.performance=eventNightPerformance(draft.performance||{},nightBarRevenue);
   const input=canEdit?{results,expectedResults:eventResultsSnapshot(editor.baseline)}:{debrief:draft.debrief,expectedPlan:editor.baseline};
   const response=await fetch(`/api/events/${encodeURIComponent(event.id)}/command`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(input)});
   const result=await response.json();if(!response.ok||!result.ok||!result.plan)throw new Error(result.error||'Results or debrief were not saved.');
   saved=result.plan;accepted=true;warning=result.auditWarning||'';
   if(saved.eventId!==event.id||saved.id!==plan.id)throw Error('The save response identifies a different occurrence.');
   const readback=await fetch(`/api/events/${encodeURIComponent(event.id)}/command`,{cache:'no-store'});
   const confirmed=await readback.json();
   if(!readback.ok||!confirmed.ok||confirmed.event?.id!==event.id||confirmed.plan?.eventId!==event.id||confirmed.plan?.id!==saved.id)throw Error('Canonical occurrence readback is unavailable.');
   if(!sameEventResults(canEdit?eventResultsSnapshot(saved):saved.debrief,canEdit?eventResultsSnapshot(confirmed.plan):confirmed.plan.debrief))throw Error('Canonical results changed before confirmation. Review the latest saved results before retrying.');
   saved=confirmed.plan;
   if(canEdit)try{await refreshToolsConfirmed()}catch{warning+=' Results persisted, but the shared view could not refresh. Reload before further editing.';}
  }
  if(!mounted.current)return;
  setEditor(current=>acknowledgeEventResultsSave(current,submitted,saved));onSaved(saved);
  setNotice(`${canEdit?'Results':'Debrief'} saved. Canonical readback confirmed for ${event.date}.${version!==editVersion.current?' Newer edits remain unsaved in this form.':''}${warning?` ${warning}`:''}`);
 }catch(reason){if(mounted.current)setError(`${accepted?'Save accepted, but persistence confirmation is incomplete. Your entries remain in this tab. ':''}${reason instanceof Error?reason.message:'Debrief was not saved.'}`);}finally{inFlight.current=false;if(mounted.current)setSaving(false)}};
 return <div style={{gridColumn:'1 / -1'}}>{recoveryWarning&&<p role='status'>{recoveryWarning}</p>}{editor.conflict&&(canEdit||canEditDebrief)&&<button className='btn' onClick={()=>{setEditor({draft:canonical,baseline:canonical,conflict:false});setError('');setNotice('Showing the latest saved results. Previous unsaved entries were discarded from this form.');}}>Use latest saved results</button>}<EventCloseoutStatus event={event} plan={draft}/><EventResultsPanel plan={draft} nightBarRevenue={nightBarRevenue} eventType={event.type} people={people} priorLearning={priorLearning} actorName={user.displayName} onChange={canEdit||canEditDebrief?setDraft:undefined} editable={canEdit} debriefEditable={canEdit||canEditDebrief}/>{editor.conflict&&<p role="alert">This event changed elsewhere while you were editing. Your entries remain on screen; save will not overwrite the newer version.</p>}{canEdit||canEditDebrief?<div className="actions"><button className="btn primary" disabled={saving} onClick={()=>void save()}>{saving?'Saving…':canEdit?'Save event results':'Save event debrief'}</button></div>:<p className="policy">You can view recorded results and debrief. Saving the debrief requires assignment as this event’s lead or existing Event edit authority.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>;
}

export default function EventCommandPage(){
 const {profile}=useAccessSession();
 const params=useParams<{id:string}>(),[data,setData]=useState<Payload|null>(null),[error,setError]=useState("");
 useEffect(()=>{
  const id=params.id,controller=new AbortController();let active=true;setData(null);setError('');
  void fetch(`/api/events/${encodeURIComponent(id)}/command`,{cache:'no-store',signal:controller.signal}).then(async response=>{
   const json=await response.json();if(!active)return;
   if(!response.ok||!json.ok)throw Error(json.error||'Event Command unavailable');
   if(json.event?.id!==id||json.plan&&json.plan.eventId!==id)throw Error('The response does not match the selected occurrence. Reopen the selected date.');
   setData(json);setError('');
  }).catch(err=>{if(active)setError(err instanceof Error?err.message:'Event Command unavailable')});
  return()=>{active=false;controller.abort()};
 },[params.id]);
 const selected=data?.event.id===params.id&&(!data.plan||data.plan.eventId===params.id)?data:null;
 const event=selected?.event,plan=selected?.plan;
 const acceptSaved=(saved:EventPlan)=>setData(current=>current?.event.id===params.id&&saved.eventId===params.id&&current.plan?.id===saved.id?{...current,plan:saved}:current);
 return <div className="page"><PageHeader eyebrow="Operations · Event Command" title={event?.title||"Event Command"} right={event?<>{event.date} · {event.start}–{event.end}<br/>{event.location}</>:"READING PUBLISHED EVENT STATE"}/>{error&&<section className="card"><p className="policy">{error}</p></section>}{event&&data&&<div className="grid">
  <section className="card"><div className="cardhead"><h3>Event instance</h3><span>{event.status.replaceAll("_"," ")}</span></div><div className="rows"><div className="row"><div><b>Owner</b><p>{event.owner||"Not assigned"}</p></div></div><div className="row"><div><b>Guest promise</b><p>{event.promise||"No guest-facing promise recorded."}</p></div></div><div className="row"><div><b>Plan</b><p>{plan?`${plan.status.replaceAll("_"," ")} · ${plan.intention||"No intention recorded"}`:"No Event Plan linked to this event instance."}</p></div>{canAccessProductionPath(profile,'/tools/events')&&<Link className="btn" href={"/tools/events?event="+encodeURIComponent(event.id)}>Open Event Builder</Link>}</div></div></section>
  <section className="card"><div className="cardhead"><h3>Requirement state</h3><span>{data.requirementCounts?`${data.requirementCounts.open} OPEN`:"UNAVAILABLE"}</span></div><div className="consequence-grid"><div className="consequence"><span>Critical</span><b>{data.requirementCounts?.critical??"Unknown"}</b></div><div className="consequence"><span>High</span><b>{data.requirementCounts?.high??"Unknown"}</b></div><div className="consequence"><span>Waiting verification</span><b>{data.requirementCounts?.waitingVerification??"Unknown"}</b></div></div>{data.requirementsState==="UNAVAILABLE"&&<p role="status">Requirements source unavailable. Current readiness is unconfirmed; the saved event plan below is still available.</p>}<p className="policy">This Command does not invent event-readiness criteria. Requirements appear only from source truth and published Standards.</p></section>
  {plan&&<><div style={{gridColumn:"1 / -1"}}><EventBriefContext plan={plan}/></div><div style={{gridColumn:"1 / -1"}}><EventCommandBrief plan={plan}/></div><EventCommandExecution key={event.id} event={event} plan={plan} approvedActions={data.approvedActions} canExecuteAssignedActions={data.canExecuteAssignedActions} onSaved={acceptSaved}/><CommandResults key={event.id} event={event} plan={plan} nightBarRevenue={data.nightBarRevenue} canEditDebrief={data.canEditDebrief} people={data.debriefPeople} onSaved={acceptSaved}/></>}
  {block("Close conditions",plan?.closeConditions||[])}{block("Content capture",plan?.contentCapture||[])}
  <section className="card"><div className="cardhead"><h3>Live Requirements</h3><span>{data.requirements?.length??"UNAVAILABLE"}</span></div>{data.requirements===null?<p className="policy">Live Requirements could not be refreshed. No zero count or readiness is inferred.</p>:data.requirements.length?<div className="rows">{data.requirements.map(requirement=><div className="row" key={requirement.id}><div><b>{requirement.observation}</b><p>{requirement.requiredOutcome}</p><small>{requirement.status} · {requirement.assignedPersonId||requirement.ownerFunction} · {requirement.deadline||"no automatic deadline"}</small></div><Link className="btn" href={`/operations/requirements/${encodeURIComponent(requirement.id)}`}>Open</Link></div>)}</div>:<p className="policy">No active Requirement is bound to this event. If the Event Plan is published but no executable Event Standard exists, House OS will not fabricate work.</p>}</section>
  <section className="card"><div className="cardhead"><h3>Marketing linkage</h3><span>{data.marketing.length}</span></div>{data.marketing.length?<div className="rows">{data.marketing.map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.stage} · {item.owner} · {item.due}</p><small>{item.operationalPromise?`Promise: ${item.operationalPromise} · ${item.promiseStatus}`:"No operational promise attached"}</small></div></div>)}</div>:<p className="policy">No marketing work is linked to this event.</p>}</section>
  <section className="card"><div className="cardhead"><h3>Operational history</h3><span>{data.history.length}</span></div>{data.history.length?<div className="rows">{data.history.map(item=><div className="row" key={item.id}><div><b>{item.eventType.replaceAll("_"," ")}</b><p>{new Date(item.occurredAt).toLocaleString()} · {item.actor}</p></div></div>)}</div>:<p className="policy">No permanent event history recorded yet.</p>}</section>
 </div>}</div>;
}
