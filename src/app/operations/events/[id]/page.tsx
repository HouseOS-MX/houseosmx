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
import {reconcileEventPlanDraft} from '@/domain/event-execution-plan';
import type {EventNightBarRevenue} from '@/domain/event-night-bar-revenue';
import {preserveEventCloseoutCompletion} from '@/domain/event-closeout';
import Link from "next/link";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {PageHeader} from "@/components/Primitives";
import type {CalendarEvent,EventDepartmentWork,EventPlan,MarketingItem} from "@/domain/tools";
import type {Requirement} from "@/domain/requirement";
import type {OperationalEvent} from "@/server/binding-store";

type Payload={ok:true;nightBarRevenue:EventNightBarRevenue;event:CalendarEvent;plan:EventPlan|null;approvedActions:EventDepartmentWork[];requirements:Requirement[]|null;requirementsState:"AVAILABLE"|"UNAVAILABLE";marketing:MarketingItem[];history:OperationalEvent[];planPublished:boolean;requirementCounts:{open:number;critical:number;high:number;waitingVerification:number}|null};
const block=(title:string,items:string[])=><section className="card"><div className="cardhead"><h3>{title}</h3><span>{items.length}</span></div>{items.length?<div className="rows">{items.map(item=><div className="row" key={item}><div><b>{item}</b></div></div>)}</div>:<p className="policy">Nothing has been published for this section.</p>}</section>;

function CommandResults({event,plan,nightBarRevenue}:{event:CalendarEvent;plan:EventPlan;nightBarRevenue?:EventNightBarRevenue}){
 const {state,saveEventPlanConfirmed}=useToolsRuntime(),{profile,user}=useAccessSession();
 const canonical=state.eventPlans.find(row=>row.eventId===plan.eventId)||plan;
 const canonicalFingerprint=JSON.stringify(canonical);
 const [editor,setEditor]=useState({draft:canonical,baseline:canonical,conflict:false}),[saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 useEffect(()=>setEditor(current=>reconcileEventPlanDraft(current,canonical)),[canonicalFingerprint]);
 const draft=editor.draft,setDraft=(next:EventPlan)=>setEditor(current=>({...current,draft:next}));
 const canEdit=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(canonical.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const priorLearning=canEdit?previousOccurrenceLearning(state,event):null;
 const save=async()=>{setSaving(true);setNotice('');setError('');try{const saved=preserveEventCloseoutCompletion(event,draft);await saveEventPlanConfirmed(saved,editor.baseline);setEditor({draft:saved,baseline:saved,conflict:false});setNotice('Results saved. They remain attached to this event after refresh and re-login.');}catch(reason){setError(reason instanceof Error?reason.message:'Results were not saved.');}finally{setSaving(false)}};
 return <div style={{gridColumn:'1 / -1'}}><EventCloseoutStatus event={event} plan={draft}/><EventResultsPanel plan={draft} nightBarRevenue={nightBarRevenue} eventType={event.type} people={state.people} priorLearning={priorLearning} actorName={user.displayName} onChange={canEdit?setDraft:undefined} editable={canEdit}/>{editor.conflict&&<p role="alert">This event changed elsewhere while you were editing. Your entries remain on screen; save will not overwrite the newer version.</p>}{canEdit?<div className="actions"><button className="btn primary" disabled={saving} onClick={()=>void save()}>{saving?'Saving…':'Save event results'}</button></div>:<p className="policy">You can view recorded results and debrief. Recording or changing them requires Event edit authority{canonical.status==='PUBLISHED'?' and Event publish authority':''}.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>;
}

export default function EventCommandPage(){
 const params=useParams<{id:string}>(),[data,setData]=useState<Payload|null>(null),[error,setError]=useState("");
 useEffect(()=>{void fetch(`/api/events/${encodeURIComponent(params.id)}/command`,{cache:"no-store"}).then(async response=>{const json=await response.json();if(!response.ok)throw new Error(json.error||"Event Command unavailable");setData(json);setError("")}).catch(err=>setError(err instanceof Error?err.message:"Event Command unavailable"))},[params.id]);
 const event=data?.event,plan=data?.plan;
 return <div className="page"><PageHeader eyebrow="Operations · Event Command" title={event?.title||"Event Command"} right={event?<>{event.date} · {event.start}–{event.end}<br/>{event.location}</>:"READING PUBLISHED EVENT STATE"}/>{error&&<section className="card"><p className="policy">{error}</p></section>}{event&&data&&<div className="grid">
  <section className="card"><div className="cardhead"><h3>Event instance</h3><span>{event.status.replaceAll("_"," ")}</span></div><div className="rows"><div className="row"><div><b>Owner</b><p>{event.owner||"Not assigned"}</p></div></div><div className="row"><div><b>Guest promise</b><p>{event.promise||"No guest-facing promise recorded."}</p></div></div><div className="row"><div><b>Plan</b><p>{plan?`${plan.status.replaceAll("_"," ")} · ${plan.intention||"No intention recorded"}`:"No Event Plan linked to this event instance."}</p></div><Link className="btn" href="/tools/events">Open Event Builder</Link></div></div></section>
  <section className="card"><div className="cardhead"><h3>Requirement state</h3><span>{data.requirementCounts?`${data.requirementCounts.open} OPEN`:"UNAVAILABLE"}</span></div><div className="consequence-grid"><div className="consequence"><span>Critical</span><b>{data.requirementCounts?.critical??"Unknown"}</b></div><div className="consequence"><span>High</span><b>{data.requirementCounts?.high??"Unknown"}</b></div><div className="consequence"><span>Waiting verification</span><b>{data.requirementCounts?.waitingVerification??"Unknown"}</b></div></div>{data.requirementsState==="UNAVAILABLE"&&<p role="status">Requirements source unavailable. Current readiness is unconfirmed; the saved event plan below is still available.</p>}<p className="policy">This Command does not invent event-readiness criteria. Requirements appear only from source truth and published Standards.</p></section>
  {plan&&<><div style={{gridColumn:"1 / -1"}}><EventBriefContext plan={plan}/></div><div style={{gridColumn:"1 / -1"}}><EventCommandBrief plan={plan}/></div><EventCommandExecution event={event} plan={plan} approvedActions={data.approvedActions}/><CommandResults event={event} plan={plan} nightBarRevenue={data.nightBarRevenue}/></>}
  {block("Close conditions",plan?.closeConditions||[])}{block("Content capture",plan?.contentCapture||[])}
  <section className="card"><div className="cardhead"><h3>Live Requirements</h3><span>{data.requirements?.length??"UNAVAILABLE"}</span></div>{data.requirements===null?<p className="policy">Live Requirements could not be refreshed. No zero count or readiness is inferred.</p>:data.requirements.length?<div className="rows">{data.requirements.map(requirement=><div className="row" key={requirement.id}><div><b>{requirement.observation}</b><p>{requirement.requiredOutcome}</p><small>{requirement.status} · {requirement.assignedPersonId||requirement.ownerFunction} · {requirement.deadline||"no automatic deadline"}</small></div><Link className="btn" href={`/operations/requirements/${encodeURIComponent(requirement.id)}`}>Open</Link></div>)}</div>:<p className="policy">No active Requirement is bound to this event. If the Event Plan is published but no executable Event Standard exists, House OS will not fabricate work.</p>}</section>
  <section className="card"><div className="cardhead"><h3>Marketing linkage</h3><span>{data.marketing.length}</span></div>{data.marketing.length?<div className="rows">{data.marketing.map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.stage} · {item.owner} · {item.due}</p><small>{item.operationalPromise?`Promise: ${item.operationalPromise} · ${item.promiseStatus}`:"No operational promise attached"}</small></div></div>)}</div>:<p className="policy">No marketing work is linked to this event.</p>}</section>
  <section className="card"><div className="cardhead"><h3>Operational history</h3><span>{data.history.length}</span></div>{data.history.length?<div className="rows">{data.history.map(item=><div className="row" key={item.id}><div><b>{item.eventType.replaceAll("_"," ")}</b><p>{new Date(item.occurredAt).toLocaleString()} · {item.actor}</p></div></div>)}</div>:<p className="policy">No permanent event history recorded yet.</p>}</section>
 </div>}</div>;
}
