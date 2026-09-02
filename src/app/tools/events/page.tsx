"use client";
import {useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {EventPerformance,EventPlan,ToolStatus} from "@/domain/tools";

const statusClass=(s:ToolStatus)=>s.toLowerCase();
const lines=(value:string)=>value.split("\n").map(x=>x.trim()).filter(Boolean);
const nullableNumber=(value:string)=>value.trim()===""?undefined:Number(value);
export default function EventBuilder(){
 const {state,saveEventPlan,setEventPlanStatus,generateMarketingForEvent}=useToolsRuntime();
 const eventChoices=state.calendarEvents.filter(e=>e.type==="EVENT"||e.type==="ACTIVITY"||e.type==="SPECIAL_DATE");
 const [eventId,setEventId]=useState(eventChoices[0]?.id||"");
 const event=eventChoices.find(e=>e.id===eventId),existing=state.eventPlans.find(p=>p.eventId===eventId);
 const empty=(id:string):EventPlan=>({id:`plan-${id||"new"}`,eventId:id,status:"DRAFT",intention:"",guestPromise:eventChoices.find(e=>e.id===id)?.promise||"",dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:"",performance:{}});
 const base=useMemo<EventPlan>(()=>existing||empty(eventId),[existing,eventId]);
 const [draft,setDraft]=useState<EventPlan>(base);
 const load=(id:string)=>{setEventId(id);const p=state.eventPlans.find(x=>x.eventId===id);setDraft(p||empty(id))};
 const save=()=>saveEventPlan(draft);
 const publish=()=>{saveEventPlan({...draft,status:"PUBLISHED"});setEventPlanStatus(draft.id,"PUBLISHED");generateMarketingForEvent(draft.eventId);setDraft({...draft,status:"PUBLISHED"})};
 const setPerformance=(key:keyof EventPerformance,value:string)=>setDraft(current=>({...current,performance:{...(current.performance||{}),[key]:key==="notes"?value:nullableNumber(value),recordedAt:new Date().toISOString()}}));
 const performance=draft.performance||{};
 const consequenceRows=[["Schedule","Event coverage and activity ownership."],["Event Command","Published dependencies and contingencies."],["Bar","Stock, payment, service and close requirements."],["Cleaning","Guest-load recovery work."],["Marketing","Promotion, capture and promise approval."],["Revenue Strategy","Special Dates / revenue-managed events become demand context."],["Reports","Recorded results feed Event Performance."]];
 return <div className="page tools-page"><PageHeader eyebrow="Tools / 03" title="Event Builder" right={<>intention → promise → plan → preflight → results → learn<br/>one event object · one measurable outcome record</>}/><ToolsNav/>
  <div className="tool-grid">
   <section className="card tool-main"><div className="tool-toolbar"><div className="tool-toolbar-left"><select value={eventId} onChange={e=>load(e.target.value)}>{eventChoices.map(e=><option key={e.id} value={e.id}>{e.date} · {e.title}{e.type==="SPECIAL_DATE"?" · SPECIAL DATE":""}</option>)}</select>{event&&<span className={`tool-status ${statusClass(draft.status)}`}>{draft.status.replaceAll("_"," ")}</span>}</div><div className="tool-toolbar-right"><button className="btn" onClick={save}>Save draft</button><button className="btn" onClick={()=>{const next={...draft,status:"IN_REVIEW" as const};setDraft(next);saveEventPlan(next)}}>Send to review</button><button className="btn primary" onClick={publish}>Publish event plan</button></div></div>
    {event?<><div className="builder-section"><h4>Event object</h4><div className="consequence-grid"><div className="consequence"><span>Event</span><b>{event.title}</b></div><div className="consequence"><span>When</span><b>{event.date} · {event.start}–{event.end}</b></div><div className="consequence"><span>Where / owner</span><b>{event.location} · {event.owner}</b></div></div></div>
    <div className="builder-section"><h4>Intention</h4><textarea value={draft.intention} onChange={e=>setDraft({...draft,intention:e.target.value})} placeholder="Why are we doing this event?"/></div>
    <div className="builder-section"><h4>Guest promise</h4><textarea value={draft.guestPromise} onChange={e=>setDraft({...draft,guestPromise:e.target.value})} placeholder="What experience are we promising?"/></div>
    <div className="builder-section"><h4>Dependencies / preflight · one per line</h4><textarea value={draft.dependencies.join("\n")} onChange={e=>setDraft({...draft,dependencies:lines(e.target.value)})}/></div>
    <div className="builder-section"><h4>Contingencies · one per line</h4><textarea value={draft.contingencies.join("\n")} onChange={e=>setDraft({...draft,contingencies:lines(e.target.value)})}/></div>
    <div className="builder-section"><h4>Content capture · one per line</h4><textarea value={draft.contentCapture.join("\n")} onChange={e=>setDraft({...draft,contentCapture:lines(e.target.value)})}/></div>
    <div className="builder-section"><h4>Return to baseline / close conditions</h4><textarea value={draft.closeConditions.join("\n")} onChange={e=>setDraft({...draft,closeConditions:lines(e.target.value)})}/></div>
    <div className="builder-section"><h4>Event results / performance</h4><p className="policy">Record what actually happened. Missing data stays missing; House OS will not infer attendance or sales.</p><div className="formgrid"><label><span className="eyebrow">Spots / tickets sold</span><input type="number" min="0" value={performance.spotsSold??""} onChange={e=>setPerformance("spotsSold",e.target.value)}/></label><label><span className="eyebrow">Actual participants</span><input type="number" min="0" value={performance.participants??""} onChange={e=>setPerformance("participants",e.target.value)}/></label><label><span className="eyebrow">Capacity · optional</span><input type="number" min="0" value={performance.capacity??""} onChange={e=>setPerformance("capacity",e.target.value)}/></label><label><span className="eyebrow">Event revenue · MXN</span><input type="number" min="0" value={performance.eventRevenue??""} onChange={e=>setPerformance("eventRevenue",e.target.value)}/></label></div><div className="field"><label>Result notes</label><textarea value={performance.notes??""} onChange={e=>setPerformance("notes",e.target.value)} placeholder="What worked? What did not? What should change next time?"/></div></div>
    <div className="builder-section"><h4>Notes / learning hypothesis</h4><textarea value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})}/></div></>:<p className="policy">Create an Event, Activity or Special Date in House Calendar first.</p>}
   </section>
   <section className="card tool-side"><div className="cardhead"><h3>Generated consequences</h3><span>publication routing</span></div><div className="rows">{consequenceRows.map(([name,note])=><div className="row" key={name}><div><b>{name}</b><p>{note}</p></div><span className="mini-tag green">linked</span></div>)}</div></section>
   <section className="card tool-full"><div className="cardhead"><h3>GO / NO-GO + learning</h3><span>EVIDENCE → RESULT</span></div><div className="rule"><strong>EVENT COMMAND IS OPERATIONS. EVENT PERFORMANCE IS LEARNING.</strong><br/><br/>Readiness still comes from published Standards and Requirements. After the event, sold spots, actual participation and event revenue are recorded against the same event object so House OS can identify what reliably creates participation and revenue.</div></section>
  </div>
 </div>;
}
