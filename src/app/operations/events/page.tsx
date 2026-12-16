"use client";
import {useStaffDraft} from "@/lib/use-staff-draft";
import Link from "next/link";
import styles from "./performance.module.css";
import {useEffect,useState,type FormEvent} from "react";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {PageHeader} from "@/components/Primitives";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {eventPerformanceRows,eventPerformanceSummary} from "@/domain/event-performance";
import {eventCommandPeriodLabels,filterEventCommandPeriod,nextEventCommandBoundary,type EventCommandPeriod} from '@/domain/event-command-period';
import {operatingDateFor} from '@/domain/operating-day';

type RevenueOverview={ok:true;status:string;policy:null|{standardTitle:string;standardVersion:number};eventCheckpoints:Array<{eventId:string;title:string;daysUntil:number;cumulativeReleaseTargetPct:number;priceIncreasePct:number}>};
const pesos=new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"});
const money=(value:number|null)=>value===null?"—":pesos.format(value);
export default function EventsPage(){
 const draft=useStaffDraft("events-create");
 const {state,addCalendarEvent}=useToolsRuntime();
 const {profile}=useAccessSession();
 const canCreate=!!profile&&hasPermission(profile,'EVENT_CREATE');
 const canBuilder=canAccessProductionPath(profile,'/tools/events'),canCalendar=canAccessProductionPath(profile,'/tools/calendar');
 const canRevenue=!!profile&&(['OPERATING_REVENUE_VIEW','MONEY_CONTROL'] as const).some(permission=>hasPermission(profile,permission));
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
  try{await addCalendarEvent({title:String(fields.get('title')),type:'EVENT',date:String(fields.get('date')),start:String(fields.get('start')),end:String(fields.get('end')),location:String(fields.get('location')),owner:String(fields.get('owner')),status:'DRAFT',guestFacing:false},'EVT-'+draft.operationId());form.reset();draft.clear();setPeriod('ALL');setCreationNotice('Event draft saved. Showing All events; find it below and open Event Builder to plan it.');}catch(error){setCreationError(error instanceof Error?error.message:'Event draft was not saved.');}finally{setCreating(false);}
 };
 const [revenue,setRevenue]=useState<RevenueOverview|null>(null);
 useEffect(()=>{if(!canRevenue){setRevenue(null);return;}let active=true;const load=()=>fetch("/api/revenue/opportunities",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error("revenue");return body as RevenueOverview}).then(data=>{if(active)setRevenue(data)}).catch(()=>{if(active)setRevenue(null)});load();const timer=window.setInterval(load,300000);return()=>{active=false;window.clearInterval(timer)}},[canRevenue]);
 const allEvents=[...state.calendarEvents].filter(event=>event.status!=="ARCHIVED").sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
 const events=filterEventCommandPeriod(allEvents,period,at);
 const performanceRows=eventPerformanceRows(events,state.eventPlans),recordedRows=performanceRows.filter(row=>row.recorded),summary=eventPerformanceSummary(performanceRows);
 const checkpoints=revenue?.eventCheckpoints??[],primaryCheckpoint=checkpoints[0]||null;
 return <div className="page"><PageHeader eyebrow="Operations · Events" title="Event Command" right={<>plan → Requirements → verification → results<br/>operations + performance on one event record</>}/><div className="grid">
  <section className="card tool-full" aria-label="Event date filter"><div className="cardhead"><h3>Event period</h3><span role="status">{eventCommandPeriodLabels[period]} · {events.length} of {allEvents.length} visible occurrences</span></div><div className="buttonrow" role="group" aria-label="Event period">{(['CURRENT','PAST','ALL'] as const).map(value=><button className={`btn${period===value?' primary':''}`} type="button" key={value} aria-pressed={period===value} onClick={()=>setPeriod(value)}>{eventCommandPeriodLabels[value]}</button>)}</div><p className="policy">Apapacho operating date · {operatingDateFor(at)} · 07:00 America/Mexico_City. Current / Upcoming includes this operating day's programme and older events still underway. Past and All retain access to earlier briefs.</p></section>
  {primaryCheckpoint&&<section className="card tool-full"><div className="cardhead"><h3>Special date · revenue checkpoint</h3><span>{revenue?.status||"READING"} · {revenue?.policy?`${revenue.policy.standardTitle} · v${revenue.policy.standardVersion}`:"REVENUE STANDARD"}</span></div><div className="guest-kpis"><div className="guest-kpi"><b>{primaryCheckpoint.title}</b><span>special event · T-{primaryCheckpoint.daysUntil}</span></div><div className="guest-kpi"><b>{primaryCheckpoint.cumulativeReleaseTargetPct}%</b><span>cumulative release target</span></div><div className="guest-kpi"><b>{primaryCheckpoint.priceIncreasePct?`+${primaryCheckpoint.priceIncreasePct}%`:"BASE"}</b><span>pricing checkpoint</span></div><div className="guest-kpi"><b>Verify actual</b><span>released-allotment execution truth</span></div></div><p className="policy">This is forward event/revenue context from the published Revenue Standard. It is a recommendation and checkpoint, not proof that a rate or allotment change has already been applied.</p>{checkpoints.length>1&&<div className="pl-table311">{checkpoints.slice(1,5).map(row=><div className="pl-row311" key={row.eventId}><span>{row.title} · T-{row.daysUntil}</span><b>{row.cumulativeReleaseTargetPct}% release target</b><em>{row.priceIncreasePct?`+${row.priceIncreasePct}% pricing checkpoint`:"base seasonal rate"}</em></div>)}</div>}<div className="actions"><Link className="btn" href="/operations/money">Open Revenue Strategy</Link><Link className="btn" href="/tools/calendar">Open House Calendar</Link></div></section>}
  <section className="card tool-full" aria-label="Event performance">
   <div className="cardhead"><h3>Event performance</h3><span>{summary.eventsWithResults} of {summary.eventsTracked} with results · {summary.coveragePct.toFixed(0)}% coverage</span></div>
   <div className="guest-kpis">
    <div className="guest-kpi"><b>{summary.eventsWithResults}</b><span>events with results</span></div>
    <div className="guest-kpi"><b>{summary.spotsSold}</b><span>spots / tickets sold</span></div>
    <div className="guest-kpi"><b>{summary.averageParticipation??"—"}</b><span>average participants</span></div>
    <div className="guest-kpi"><b>{summary.mostPopular?.participants??"—"}</b><span>highest attendance</span></div>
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
   </>:<p className="policy">No event results are recorded in this view. Choose Past or All for earlier results.</p>}
   <div className="actions">{events[0]?<Link className="btn" href={`/operations/events/${encodeURIComponent(events[0].id)}`}>Open Event Command</Link>:canBuilder?<Link className="btn" href="/tools/events">Open Event Builder</Link>:null}</div></section>
  {canCreate&&<section className="card"><h3>Create Event draft</h3><form onSubmit={createEvent}><div className="formgrid">{[['title','Title','text'],['date','Date','date'],['start','Start','time'],['end','End','time'],['location','Location','text'],['owner','Owner','text']].map(([name,label,type])=><div className="field" key={name}><label>{label}<input name={name} type={type} value={draft.fields[name]||""} onChange={e=>draft.change(name,e.target.value)} required disabled={creating}/></label></div>)}</div><button className="btn primary" disabled={creating}>{creating?'Saving…':'Create Event draft'}</button>{draft.error&&<p role="alert">{draft.error}</p>}{creationNotice&&<p role="status">{creationNotice}</p>}{creationError&&<p role="alert">{creationError}</p>}</form></section>}
  <section className="card"><div className="cardhead"><h3>Event instances</h3><span>{events.length}</span></div>{events.length?<div className="rows">{events.map(event=>{const plan=state.eventPlans.find(row=>row.eventId===event.id);return <div className="row" key={event.id}><div><b>{event.title}</b><p>{event.date} · {event.start}–{event.end} · {event.location}{event.type==="SPECIAL_DATE"?` · ${event.demandLevel||"DEMAND DATE"}`:""}</p><small>OWNER · {event.owner||"unassigned"} · {event.type.replaceAll("_"," ")} · {event.status.replaceAll("_"," ")} · PLAN · {plan?.status.replaceAll("_"," ")||"NOT CREATED"}</small></div><Link className="btn primary" href={`/operations/events/${encodeURIComponent(event.id)}`}>Command</Link></div>})}</div>:<div className="row"><div><b>{allEvents.length?`No ${period==='PAST'?'past':'current or upcoming'} event instances in this view.`:'No event instance exists.'}</b><p>{allEvents.length?'Choose another period to find saved events and briefs.':'Create an event in House Calendar, then publish its Event Plan.'}</p></div>{canCalendar&&<Link className="btn" href="/tools/calendar">House Calendar</Link>}</div>}</section>
  <section className="card"><div className="cardhead"><h3>Control architecture</h3><span>NO CODED EVENT POLICY</span></div><div className="rule"><strong>EVENT COMMAND IS A VIEW, NOT A SECOND ENGINE.</strong><br/><br/>Readiness criteria and escalation behavior come from published Standards. Performance is recorded after execution against the same event object so House OS can learn which events reliably create participation and revenue.</div></section>
 </div></div>;
}
