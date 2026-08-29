"use client";
import {useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {EventPlan,ToolStatus} from "@/domain/tools";

const statusClass=(s:ToolStatus)=>s.toLowerCase();
const lines=(value:string)=>value.split("\n").map(x=>x.trim()).filter(Boolean);
export default function EventBuilder(){
 const {state,saveEventPlan,setEventPlanStatus,generateMarketingForEvent}=useToolsRuntime();
 const eventChoices=state.calendarEvents.filter(e=>e.type==="EVENT"||e.type==="ACTIVITY");
 const [eventId,setEventId]=useState(eventChoices[0]?.id||"");
 const event=eventChoices.find(e=>e.id===eventId);
 const existing=state.eventPlans.find(p=>p.eventId===eventId);
 const base=useMemo<EventPlan>(()=>existing||{id:`plan-${eventId||"new"}`,eventId,status:"DRAFT",intention:"",guestPromise:event?.promise||"",dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:""},[existing,eventId,event?.promise]);
 const [draft,setDraft]=useState<EventPlan>(base);
 const load=(id:string)=>{setEventId(id);const e=eventChoices.find(x=>x.id===id);const p=state.eventPlans.find(x=>x.eventId===id);setDraft(p||{id:`plan-${id}`,eventId:id,status:"DRAFT",intention:"",guestPromise:e?.promise||"",dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:""})};
 const save=()=>saveEventPlan(draft);
 const publish=()=>{saveEventPlan({...draft,status:"PUBLISHED"});setEventPlanStatus(draft.id,"PUBLISHED");generateMarketingForEvent(draft.eventId);setDraft({...draft,status:"PUBLISHED"})};
 const consequenceRows=[
  ["Schedule","Event coverage and activity ownership become visible in staffing demand."],
  ["Event Command","Published dependencies and contingencies become preflight inputs."],
  ["Bar","Stock, payment, service and close requirements become event-sensitive."],
  ["Cleaning","Guest-load conditions can generate additional bathroom/common-area work."],
  ["Night","Quiet-hours and unresolved-event ownership carry into handover."],
  ["Marketing","Promotion, capture and promise-approval work is generated from this event."],
  ["Reports","Event outcomes can be compared against the event plan after close."],
 ];
 return <div className="page tools-page"><PageHeader eyebrow="Tools / 03" title="Event Builder" right={<>intention → guest promise → operating plan → preflight → close → learn<br/>an event is one shared object, not seven separate checklists</>}/><ToolsNav/>
  <div className="tool-grid">
    <section className="card tool-main"><div className="tool-toolbar"><div className="tool-toolbar-left"><select value={eventId} onChange={e=>load(e.target.value)}>{eventChoices.map(e=><option key={e.id} value={e.id}>{e.date} · {e.title}</option>)}</select>{event&&<span className={`tool-status ${statusClass(draft.status)}`}>{draft.status.replaceAll("_"," ")}</span>}</div><div className="tool-toolbar-right"><button className="btn" onClick={save}>Save draft</button><button className="btn" onClick={()=>{const next={...draft,status:"IN_REVIEW" as const};setDraft(next);saveEventPlan(next)}}>Send to review</button><button className="btn primary" onClick={publish}>Publish event plan</button></div></div>
      {event?<><div className="builder-section"><h4>Event object</h4><div className="consequence-grid"><div className="consequence"><span>Event</span><b>{event.title}</b></div><div className="consequence"><span>When</span><b>{event.date} · {event.start}–{event.end}</b></div><div className="consequence"><span>Where / owner</span><b>{event.location} · {event.owner}</b></div></div></div>
      <div className="builder-section"><h4>Intention</h4><textarea value={draft.intention} onChange={e=>setDraft({...draft,intention:e.target.value})} placeholder="Why are we doing this event?"/></div>
      <div className="builder-section"><h4>Guest promise</h4><textarea value={draft.guestPromise} onChange={e=>setDraft({...draft,guestPromise:e.target.value})} placeholder="What experience are we promising?"/><p className="policy">Marketing should not publish an operational promise the house has not accepted.</p></div>
      <div className="builder-section"><h4>Dependencies / preflight · one per line</h4><textarea value={draft.dependencies.join("\n")} onChange={e=>setDraft({...draft,dependencies:lines(e.target.value)})} placeholder="Sound path functionally tested\nPayment terminal path available\nBathrooms verified before peak"/></div>
      <div className="builder-section"><h4>Contingencies · one per line</h4><textarea value={draft.contingencies.join("\n")} onChange={e=>setDraft({...draft,contingencies:lines(e.target.value)})} placeholder="What happens if sound fails? Rain? Staff absence? Noise complaint?"/></div>
      <div className="builder-section"><h4>Content capture · one per line</h4><textarea value={draft.contentCapture.join("\n")} onChange={e=>setDraft({...draft,contentCapture:lines(e.target.value)})} placeholder="1 wide atmosphere shot\n1 guest interaction\n1 short vertical video"/></div>
      <div className="builder-section"><h4>Return to baseline / close conditions</h4><textarea value={draft.closeConditions.join("\n")} onChange={e=>setDraft({...draft,closeConditions:lines(e.target.value)})} placeholder="Rooftop cleared\nBathrooms recovered\nCash custody complete\nOpen incidents handed over"/></div>
      <div className="builder-section"><h4>Notes / learning hypothesis</h4><textarea value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})}/></div></>:<p className="policy">Create an Event or Activity in House Calendar first.</p>}
    </section>
    <section className="card tool-side"><div className="cardhead"><h3>Generated consequences</h3><span>publication routing</span></div><div className="rows">{consequenceRows.map(([name,note])=><div className="row" key={name}><div><b>{name}</b><p>{note}</p></div><span className="mini-tag green">linked</span></div>)}</div></section>
    <section className="card tool-full"><div className="cardhead"><h3>GO / NO-GO logic</h3><span>event readiness should be evidence-based</span></div><div className="consequence-grid"><div className="consequence"><span>GO</span><b>Critical dependencies functionally verified</b></div><div className="consequence"><span>AT RISK</span><b>Mitigated dependency remains open with named owner</b></div><div className="consequence"><span>NO-GO</span><b>Unmitigated safety / critical operating blocker remains</b></div></div></section>
  </div>
 </div>;
}
