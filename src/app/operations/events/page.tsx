"use client";
import {EventDocuments} from '@/components/EventDocumentsButton';
import {useStaffDraft} from "@/lib/use-staff-draft";
import Link from "next/link";
import styles from "./performance.module.css";
import {useEffect,useState,type FormEvent} from "react";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import ui from "../operations-review.module.css";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {eventPerformanceRows,eventPerformanceSummary} from "@/domain/event-performance";
import {eventCommandPeriodLabels,filterEventCommandPeriod,nextEventCommandBoundary,type EventCommandPeriod} from '@/domain/event-command-period';
import {operatingDateFor} from '@/domain/operating-day';

type RevenueOverview={ok:true;status:string;policy:null|{standardTitle:string;standardVersion:number};eventCheckpoints:Array<{eventId:string;title:string;daysUntil:number;cumulativeReleaseTargetPct:number;priceIncreasePct:number}>};
const pesos=new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"});
const money=(value:number|null)=>value===null?"—":pesos.format(value);
export default function EventsPage(){
 const draft=useStaffDraft("events-create");
 const {state,addCalendarEvent,sync}=useToolsRuntime();
 const {profile}=useAccessSession();
 const canCreate=!!profile&&hasPermission(profile,'EVENT_CREATE');
 const canBuilder=canAccessProductionPath(profile,'/tools/events'),canCalendar=canAccessProductionPath(profile,'/tools/calendar');
 const canRevenue=!!profile&&(['OPERATING_REVENUE_VIEW','MONEY_CONTROL'] as const).some(permission=>hasPermission(profile,permission));
 const [query,setQuery]=useState("");
 const [period,setPeriod]=useState<EventCommandPeriod>('CURRENT'),[at,setAt]=useState(()=>new Date());
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>;
  const update=()=>{const now=new Date();setAt(now);clearTimeout(timer);timer=setTimeout(update,Math.max(1,nextEventCommandBoundary(state.calendarEvents,now)-now.getTime()+1));};
  update();window.addEventListener('focus',update);window.addEventListener('pageshow',update);document.addEventListener('visibilitychange',update);
  return()=>{clearTimeout(timer);window.removeEventListener('focus',update);window.removeEventListener('pageshow',update);document.removeEventListener('visibilitychange',update);};
 },[state.calendarEvents]);
 const [creating,setCreating]=useState(false),[creationNotice,setCreationNotice]=useState(''),[creationError,setCreationError]=useState('');
 const createEvent=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();if(!canCreate||creating)return;const form=e.currentTarget,fields=new FormData(form);setCreating(true);setCreationNotice('');setCreationError('');
  try{await addCalendarEvent({title:String(fields.get('title')),type:'EVENT',date:String(fields.get('date')),start:String(fields.get('start')),end:String(fields.get('end')),location:String(fields.get('location')),owner:String(fields.get('owner')),status:'DRAFT',guestFacing:false},'EVT-'+draft.operationId());form.reset();draft.clear();setQuery('');setPeriod('ALL');setCreationNotice('Event draft saved. Showing All events. Find the draft below and open Event Builder to plan it.');}catch(error){setCreationError(error instanceof Error?error.message:'Event draft was not saved.');}finally{setCreating(false);}
 };
 const [revenue,setRevenue]=useState<RevenueOverview|null>(null);
 useEffect(()=>{if(!canRevenue){setRevenue(null);return;}let active=true;const load=()=>fetch("/api/revenue/opportunities",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error("revenue");return body as RevenueOverview}).then(data=>{if(active)setRevenue(data)}).catch(()=>{if(active)setRevenue(null)});load();const timer=window.setInterval(load,300000);return()=>{active=false;window.clearInterval(timer)}},[canRevenue]);
 const allEvents=[...state.calendarEvents].filter(event=>event.status!=="ARCHIVED").sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
 const loading=sync?.status==='LOADING';
 const unavailable=!!sync&&!['SYNCED','SAVING','LOADING'].includes(sync.status);
 const listConfirmed=!loading&&!unavailable;
 const events=filterEventCommandPeriod(allEvents,period,at);
 const performanceRows=eventPerformanceRows(events,state.eventPlans),recordedRows=performanceRows.filter(row=>row.recorded),summary=eventPerformanceSummary(performanceRows);
 const checkpoints=revenue?.eventCheckpoints??[],primaryCheckpoint=checkpoints[0]||null;
 const term=query.trim().toLowerCase();
 const matches=term?events.filter(e=>[e.title,e.owner,e.location,e.date].some(s=>s?.toLowerCase().includes(term))):events;
 const programme=<section id="programme" className={ui.panel}>
   <div className="cardhead"><h3>Event instances</h3>{listConfirmed&&<span>{matches.length} listed</span>}</div>
   {loading&&<p role="status">Loading events and briefs…</p>}
   {unavailable&&<p role="alert">Could not confirm the event list. Refresh before relying on these results.</p>}
   {events.length?<><label className={ui.filter}>Find an event
     <input type="search" placeholder="Event, owner, location or date" value={query} onChange={e=>setQuery(e.target.value)}/>
     {term&&<button className="btn" onClick={()=>setQuery("")}>Clear search</button>}
   </label>
   {!term&&<p className={ui.hint}>For a team briefing, find the event by its date and choose Command → Team briefings.</p>}
   {term&&<p className={ui.hint}>Search filters this list only. Performance covers the whole selected period.</p>}
   {!matches.length&&listConfirmed&&<p>No events match this search.</p>}
   {matches.map((event,index)=>{
     const plan=state.eventPlans.find(row=>row.eventId===event.id);
     return <div key={event.id}>
       {matches[index-1]?.date!==event.date&&<h4 className={styles.date}>{event.date}{event.date===operatingDateFor(at)?" · Today":""}</h4>}
       <div className={styles.occurrence}>
         <div><b>{event.title}</b><p>{event.start}–{event.end}{event.endDate&&event.endDate!==event.date?` · ends ${event.endDate}`:""} · {event.location}</p>
         <p>{event.type.replaceAll("_"," ")} · {event.status.replaceAll("_"," ")}{event.type==="SPECIAL_DATE"?` · ${event.demandLevel||"DEMAND DATE"}`:""}</p></div>
         <div><b>{event.owner||"Unassigned"}</b><p>Plan · {plan?.status.replaceAll("_"," ")||"Not created"}</p>
         {plan&&<p>{plan.debrief?"Debrief on file":"No debrief on file"}</p>}</div>
         <Link className="btn primary" href={`/operations/events/${encodeURIComponent(event.id)}`}>Command</Link>
       </div>
     </div>;
   })}</>:listConfirmed&&<div className="row"><div><b>{allEvents.length?`No ${period==='PAST'?'past':'current or upcoming'} event instances in this view.`:'No event instance exists.'}</b><p>{allEvents.length?'Choose another period to find saved events and briefs.':'Create an event in House Calendar, then publish its Event Plan.'}</p></div>{canCalendar&&<Link className="btn" href="/tools/calendar">House Calendar</Link>}</div>}</section>;
 const results=listConfirmed&&<section id="results" className={ui.panel} aria-label="Event performance">
   <div className="cardhead"><h3>Event performance</h3><span>{summary.eventsWithResults} of {summary.eventsTracked} with results · {summary.coveragePct.toFixed(0)}% coverage</span></div>
   <div className={ui.summary}>
    <div><b>{summary.eventsWithResults}</b><span>events with results</span></div>
    <div><b>{summary.spotsSold}</b><span>spots / tickets sold</span></div>
    <div><b>{summary.averageParticipation??"—"}</b><span>average participants</span></div>
    <div><b>{summary.mostPopular?.participants??"—"}</b><span>highest attendance</span></div>
   </div>
   {summary.mostPopular&&<p>Highest attendance · <b>{summary.mostPopular.title}</b> · {summary.mostPopular.date}</p>}
   {summary.totalEventRevenue!==null&&<p>Recorded event revenue · {money(summary.totalEventRevenue)}</p>}
   {recordedRows.length?<>
    <p className={styles.note}>Attendance recorded for {summary.eventsWithParticipants} events · Event bar sales recorded for {summary.eventsWithBarRevenue}. Only sales attributed to each event are shown. A dash means no confirmed figure.</p>
    <table className={styles.results} aria-label="Results by event">
     <thead><tr><th scope="col">Event</th><th scope="col">Participants</th><th scope="col">Event bar sales (MXN)</th></tr></thead>
     <tbody>{recordedRows.map(row=><tr key={row.eventId}>
      <th scope="row">
       <Link prefetch={false} href={`/operations/events/${encodeURIComponent(row.eventId)}`}>{row.title}</Link>
       <small>{row.date}{row.spotsSold!==null&&` · ${row.spotsSold} sold`}{row.participationRatePct!==null&&` · ${row.participationRatePct}% participation`}{row.eventRevenue!==null&&` · Event revenue ${money(row.eventRevenue)}`}</small>
      </th>
      <td>{row.participants??"—"}</td><td>{money(row.eventBarRevenue)}</td>
     </tr>)}</tbody>
    </table>
   </>:<p className="policy">No event results are recorded for this period.</p>}
  </section>;
 return <div className={ui.page}>
   <header className={ui.header}>
     <div><div className="eyebrow">Operations · Mexico City</div><h1>Event Command</h1></div>
     <div className={ui.toolbar}>
       {canCalendar&&<Link className="btn" href="/tools/calendar">House Calendar</Link>}
       {canBuilder&&<Link className="btn" href="/tools/events">Open Event Builder</Link>}
     </div>
   </header>
   {profile&&hasPermission(profile,'EVENT_EDIT')&&hasPermission(profile,'EVENT_PUBLISH')&&<EventDocuments/>}
   <section aria-label="Event date filter" className={`${ui.panel} ${styles.period}`}>
     <div className="cardhead"><h3>Event period</h3>{listConfirmed&&<span role="status">{events.length} of {allEvents.length} events</span>}</div>
     <div className={ui.toolbar}>
       <div className={`${ui.toggle} ${styles.options}`} role="group" aria-label="Event period">{(['CURRENT','PAST','ALL'] as const).map(value=><button type="button" key={value} aria-pressed={period===value} onClick={()=>{setPeriod(value);setQuery("")}}>{eventCommandPeriodLabels[value]}</button>)}</div>
       <div className={ui.toolbar}><a className="btn" href="#programme">Event list ↓</a>{listConfirmed&&<a className="btn" href="#results">Performance ↓</a>}</div>
     </div>
     <p className={ui.hint}>Operating day · {operatingDateFor(at)} from 07:00. Includes ongoing overnight events.</p>
   </section>
  {canCreate&&<details className={ui.reference}><summary>Create Event draft</summary><form onSubmit={createEvent}><div className="formgrid">{[['title','Title','text'],['date','Date','date'],['start','Start','time'],['end','End','time'],['location','Location','text'],['owner','Owner','text']].map(([name,label,type])=><div className="field" key={name}><label>{label}<input name={name} type={type} value={draft.fields[name]||""} onChange={e=>draft.change(name,e.target.value)} required disabled={creating}/></label></div>)}</div><button className="btn primary" disabled={creating}>{creating?'Saving…':'Create Event draft'}</button>{draft.error&&<p role="alert">{draft.error}</p>}{creationNotice&&<p role="status">{creationNotice}</p>}{creationError&&<p role="alert">{creationError}</p>}</form></details>}

   {period==="PAST"?results:programme}
  {primaryCheckpoint&&<section className={ui.panel}><div className="cardhead"><h3>Special date · revenue checkpoint</h3><span>{revenue?.status||"READING"} · {revenue?.policy?`${revenue.policy.standardTitle} · v${revenue.policy.standardVersion}`:"REVENUE STANDARD"}</span></div><div className="guest-kpis"><div className="guest-kpi"><b>{primaryCheckpoint.title}</b><span>special event · T-{primaryCheckpoint.daysUntil}</span></div><div className="guest-kpi"><b>{primaryCheckpoint.cumulativeReleaseTargetPct}%</b><span>cumulative release target</span></div><div className="guest-kpi"><b>{primaryCheckpoint.priceIncreasePct?`+${primaryCheckpoint.priceIncreasePct}%`:"BASE"}</b><span>pricing checkpoint</span></div><div className="guest-kpi"><b>Verify actual</b><span>released inventory</span></div></div><p className="policy">These are targets from the published Revenue Standard. Confirm actual rates and inventory separately.</p>{checkpoints.length>1&&<div className="pl-table311">{checkpoints.slice(1,5).map(row=><div className="pl-row311" key={row.eventId}><span>{row.title} · T-{row.daysUntil}</span><b>{row.cumulativeReleaseTargetPct}% release target</b><em>{row.priceIncreasePct?`+${row.priceIncreasePct}% pricing checkpoint`:"base seasonal rate"}</em></div>)}</div>}<div className="actions"><Link className="btn" href="/operations/money">Open Revenue Strategy</Link><Link className="btn" href="/tools/calendar">Open House Calendar</Link></div></section>}

   {period==="PAST"?programme:results}
   <details className={ui.reference}><summary>How event readiness works</summary>
     <p>Published Standards set the readiness checks and escalation rules. Plans, actions and results stay with the same event.</p>
   </details>
 </div>;
}
