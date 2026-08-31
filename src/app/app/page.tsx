"use client";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {defaultCloudbedsWorkState,workLocation,workRisk,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {turnoverProgressStats} from "@/domain/turnover-progress";
import type {OperationalException,TaskInstance} from "@/domain/types";
import type {CloudbedsGuestIntelligence} from "@/server/cloudbeds-guest-intelligence";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {useSharedState} from "@/lib/use-shared-state";

type PendingBalance={reservationID:string;guestName:string;balance:number;currency:string|null;checkOut:string|null};
type FrontDeskPulse={ok:true;status:"LIVE"|"PARTIAL"|"UNAVAILABLE";date:string|null;asOf:string;currency:string;expectedRoomRevenue:number|null;collectedToday:number|null;accountingStatus:string;inHouseOutstanding:number|null;pendingInHouseCount:number|null;pendingInHouse:PendingBalance[];financeAvailable:boolean;guestBalancesAvailable:boolean};

const timeMinutes=(value:string)=>{const [hour,minute]=value.split(":").map(Number);return Number.isFinite(hour)&&Number.isFinite(minute)?hour*60+minute:0};
const currentMexicoMinute=()=>{const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(parts.find(part=>part.type==="hour")?.value||0)*60+Number(parts.find(part=>part.type==="minute")?.value||0)};
const money=(value:number|null,currency:string)=>value===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const severityRank={critical:4,high:3,medium:2,low:1} as const;
const exceptionSeverityRank:Record<OperationalException["severity"],number>={CRITICAL:4,HIGH:3,MEDIUM:2,LOW:1};
const normalizeChecks=(value:unknown)=>{if(!value||typeof value!=="object"||Array.isArray(value))return{};const out:Record<string,boolean>={};for(const [key,row] of Object.entries(value as Record<string,unknown>))out[key]=Boolean(row);return out};
const programmingChecklist=[
  ["details","Know the time, location and guest promise"],
  ["brief","Brief the Front Desk team before guests ask"],
  ["owner","Confirm the activity / event owner and escalation contact"],
  ["readiness","Confirm current readiness before promoting it to guests"],
  ["guest-impact","Monitor guest impact and log any failed promise or issue"],
] as const;

export default function FrontDeskPage(){
  const {state,transitionTask,verifyTask,rejectTask,addAudit}=useHouseRuntime();
  const {state:tools}=useToolsRuntime();
  const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [pulse,setPulse]=useState<FrontDeskPulse|null>(null);
  const [guestIntel,setGuestIntel]=useState<CloudbedsGuestIntelligence|null>(null);
  const [queueError,setQueueError]=useState("");
  const [pulseError,setPulseError]=useState("");
  const [guestIntelError,setGuestIntelError]=useState("");
  const [savingBed,setSavingBed]=useState<string|null>(null);
  const sharedDate=queue?.date||state.operatingDate;
  const {work,commitWork,sync:workSync}=useCloudbedsWorkState(sharedDate);
  const {state:eventChecks,commit:eventCheckCommit,sync:eventCheckSync}=useSharedState<Record<string,boolean>>(`frontdesk-programming-${state.operatingDate}`,{},`houseos-frontdesk-programming-${state.operatingDate}`,{normalize:normalizeChecks});

  useEffect(()=>{
    let active=true;
    const load=()=>{
      fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Cloudbeds turnover work unavailable");return body as CloudbedsWorkQueue}).then(body=>{if(active){setQueue(body);setQueueError("")}}).catch(error=>{if(active)setQueueError(error instanceof Error?error.message:"Cloudbeds turnover work unavailable")});
      fetch("/api/integrations/cloudbeds/front-desk",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Front Desk payment pulse unavailable");return body as FrontDeskPulse}).then(body=>{if(active){setPulse(body);setPulseError("")}}).catch(error=>{if(active)setPulseError(error instanceof Error?error.message:"Front Desk payment pulse unavailable")});
      fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Guest birthday watch unavailable");return body as CloudbedsGuestIntelligence}).then(body=>{if(active){setGuestIntel(body);setGuestIntelError("")}}).catch(error=>{if(active){setGuestIntel(null);setGuestIntelError(error instanceof Error?error.message:"Guest birthday watch unavailable")}});
    };
    load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
  },[state.operatingDate]);

  const nowMinute=currentMexicoMinute();
  const frontDeskAssignments=useMemo(()=>tools.scheduleAssignments.filter(assignment=>assignment.date===state.operatingDate&&assignment.status==="PUBLISHED"&&assignment.function==="Front Desk").sort((a,b)=>a.start.localeCompare(b.start)),[tools.scheduleAssignments,state.operatingDate]);
  const isActive=(assignment:(typeof frontDeskAssignments)[number])=>{const start=timeMinutes(assignment.start),end=timeMinutes(assignment.end);return end>start?nowMinute>=start&&nowMinute<end:nowMinute>=start||nowMinute<end};
  const activeAssignments=frontDeskAssignments.filter(isActive);
  const leadAssignments=frontDeskAssignments.filter(assignment=>/(lead|manager|supervisor|head)/i.test(assignment.position));
  const deskLead=leadAssignments.find(isActive)||activeAssignments[0]||leadAssignments[0]||frontDeskAssignments[0]||null;
  const nextAssignment=frontDeskAssignments.find(assignment=>timeMinutes(assignment.start)>nowMinute)||null;

  const frontDeskTasks=useMemo(()=>state.tasks.filter(task=>task.scheduledDate===state.operatingDate&&task.function==="Front Desk").sort((a,b)=>a.dueAt.localeCompare(b.dueAt)),[state.tasks,state.operatingDate]);
  const taskVerified=frontDeskTasks.filter(task=>task.status==="VERIFIED").length;
  const taskCompletion=frontDeskTasks.length?Math.round(taskVerified/frontDeskTasks.length*100):0;

  const programming=useMemo(()=>tools.calendarEvents.filter(item=>item.date===state.operatingDate&&item.status==="PUBLISHED"&&(item.type==="ACTIVITY"||item.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start)),[tools.calendarEvents,state.operatingDate]);
  const guestCases=useMemo(()=>state.guestCases.filter(item=>item.status!=="RESOLVED").sort((a,b)=>severityRank[b.severity]-severityRank[a.severity]),[state.guestCases]);
  const guestExceptions=useMemo(()=>state.exceptions.filter(item=>item.kind==="GUEST"&&item.status!=="RESOLVED").sort((a,b)=>exceptionSeverityRank[b.severity]-exceptionSeverityRank[a.severity]),[state.exceptions]);
  const progress=useMemo(()=>turnoverProgressStats(queue,work),[queue,work]);
  const verificationBeds=useMemo(()=>((queue?.turnover??[]).filter(item=>item.kind==="TURNOVER"&&(work[item.id]?.status??"OPEN")==="SUBMITTED")).sort((a,b)=>a.dueAt.localeCompare(b.dueAt)),[queue,work]);
  const upcomingBirthdays=guestIntel?.upcomingBirthdays??[];

  const expected=pulse?.expectedRoomRevenue??null;
  const collected=pulse?.collectedToday??null;
  const collectionGap=expected!==null&&collected!==null?Math.max(0,expected-collected):null;
  const collectionPct=expected!==null&&expected>0&&collected!==null?Math.round(collected/expected*100):null;
  const currency=pulse?.currency||"MXN";

  const actTask=(task:TaskInstance)=>{if(task.status==="OPEN")transitionTask(task.id,"IN_PROGRESS");else if(task.status==="IN_PROGRESS")transitionTask(task.id,"SUBMITTED");else if(task.status==="REJECTED")transitionTask(task.id,"IN_PROGRESS")};
  const verifyBed=async(item:CloudbedsWorkItem)=>{setSavingBed(item.id);try{await commitWork(item.id,current=>{if(current.status!=="SUBMITTED")throw new Error("This bed is no longer awaiting verification.");return{...current,status:"VERIFIED",verifier:"Front Desk",rejectionReason:undefined}});addAudit("CLOUDBEDS_VERIFY",`${workTitle(item)} turnover VERIFIED READY · Front Desk · reservation ${item.reservationID}`)}finally{setSavingBed(null)}};
  const rejectBed=async(item:CloudbedsWorkItem)=>{const reason=window.prompt("Why is this bed not ready?","Acceptance criterion not achieved");if(reason===null)return;setSavingBed(item.id);try{await commitWork(item.id,current=>{if(current.status!=="SUBMITTED")throw new Error("This bed is no longer awaiting verification.");return{...current,status:"REJECTED",verifier:"Front Desk",rejectionReason:reason.trim()||"Acceptance criterion not achieved"}});addAudit("CLOUDBEDS_REJECT",`${workTitle(item)} turnover rejected by Front Desk · ${reason.trim()||"Acceptance criterion not achieved"}`)}finally{setSavingBed(null)}};
  const toggleProgrammingCheck=(eventId:string,key:string)=>{void eventCheckCommit(current=>({...current,[`${eventId}:${key}`]:!current[`${eventId}:${key}`]}))};

  return <div className="page frontdesk311">
    <div className="pagehead"><div><div className="eyebrow">Front Desk · live operating command</div><h1>Front Desk</h1></div><div className="right">money → coverage → guest moments → turnover → verification → programming → guest care<br/>{state.operatingDate} · Cloudbeds + House OS · {workSync.status}</div></div>

    <div className="fd-grid311">
      <section className="card fd-coverage311">
        <div className="cardhead"><h3>Front Desk coverage</h3><span>{frontDeskAssignments.length?`${frontDeskAssignments.length} published assignment${frontDeskAssignments.length===1?"":"s"} today`:"NO PUBLISHED FRONT DESK COVERAGE"}</span></div>
        <div className="fd-coverage-grid311">
          <div className="fd-coverage-cell311 lead"><span>Responsible for Front Desk</span><b>{deskLead?deskLead.person:"Not assigned"}</b><small>{deskLead?`${deskLead.position} · ${deskLead.start}–${deskLead.end}${isActive(deskLead)?" · on shift now":""}`:"No published Front Desk assignment for today"}</small></div>
          <div className="fd-coverage-cell311"><span>Team on shift now</span><b>{activeAssignments.length?activeAssignments.map(row=>row.person).join(" · "):"No one scheduled now"}</b><small>{activeAssignments.length?activeAssignments.map(row=>`${row.person} ${row.start}–${row.end}`).join(" · "):"Published schedule has no active Front Desk shift at this time"}</small></div>
          <div className="fd-coverage-cell311"><span>Next coverage</span><b>{nextAssignment?nextAssignment.person:"—"}</b><small>{nextAssignment?`${nextAssignment.position} · ${nextAssignment.start}–${nextAssignment.end}`:"No later Front Desk assignment published today"}</small></div>
        </div>
      </section>

      <section className="card fd-guest-care311">
        <div className="cardhead"><h3>Upcoming birthdays</h3><span>{guestIntel?`${upcomingBirthdays.length} · NEXT ${guestIntel.birthdayHorizonDays} DAYS`:guestIntelError?"CLOUDBEDS DOB DATA UNAVAILABLE":"CONNECTING"}</span></div>
        <div className="fd-guest-list311">{upcomingBirthdays.slice(0,7).map(guest=>{const timing=guest.birthdayInDays===0?"TODAY":guest.birthdayInDays===1?"TOMORROW":`IN ${guest.birthdayInDays} DAYS`;return <div className={`fd-guest-row311 ${guest.birthdayInDays===0?"severity-high":""}`} key={`${guest.reservationID}-${guest.guestID||guest.guestName}-${guest.birthdayDate}`}><div><b>🎂 {guest.guestName}</b><p>{guest.birthdayDate} · stay {guest.checkIn||"?"} → {guest.checkOut||"?"}</p><small>{guest.birthdayInDays===0?"Celebrate today":guest.birthdayInDays===1?"Prepare today for tomorrow":"Prepare before the birthday"} · confirmed from Cloudbeds DOB</small></div><span>{timing}</span></div>})}{guestIntel&&!upcomingBirthdays.length&&<p className="fd-empty311">No birthday occurs during a scheduled stay in the next {guestIntel.birthdayHorizonDays} days.</p>}{!guestIntel&&<p className="fd-empty311">{guestIntelError||"Reading upcoming reservations and guest DOB…"}</p>}</div>
        <a className="fd-link311" href="/operations/guest-intelligence">Open Guest Intelligence →</a>
      </section>

      <section className="card fd-money311">
        <div className="cardhead"><h3>Collection position</h3><span>{pulse?`${pulse.status} · ${pulse.accountingStatus}`:pulseError?"CLOUDBEDS PAYMENT DATA UNAVAILABLE":"CONNECTING"}</span></div>
        <div className="fd-money-grid311">
          <div><span>Expected room revenue</span><b>{money(expected,currency)}</b><small>Cloudbeds 14-day forecast · today</small></div>
          <div><span>Collected today</span><b>{money(collected,currency)}</b><small>Cloudbeds Accounting · payments collected today</small></div>
          <div className={collectionGap&&collectionGap>0?"attention":""}><span>Still to forecast</span><b>{money(collectionGap,currency)}</b><small>{collectionPct===null?"Comparison unavailable":`${collectionPct}% of forecast amount collected · operational comparison only`}</small></div>
          <div className={(pulse?.inHouseOutstanding??0)>0?"attention":""}><span>Pending · guests in house</span><b>{money(pulse?.inHouseOutstanding??null,currency)}</b><small>{pulse?.pendingInHouseCount===null||pulse?.pendingInHouseCount===undefined?"Guest balances unavailable":`${pulse.pendingInHouseCount} checked-in reservation${pulse.pendingInHouseCount===1?"":"s"} with balance due`}</small></div>
        </div>
        {pulse?.pendingInHouse.length?<div className="fd-balance-list311">{pulse.pendingInHouse.slice(0,8).map(row=><div key={row.reservationID}><div><b>{row.guestName}</b><small>Reservation {row.reservationID}{row.checkOut?` · checkout ${row.checkOut}`:""}</small></div><strong>{money(row.balance,row.currency||currency)}</strong></div>)}</div>:<p className="policy fd-empty311">{pulse?.guestBalancesAvailable?"No positive balance is currently reported for checked-in reservations.":"Checked-in balance data is not currently available."}</p>}
      </section>

      <section className="card turnover-progress311 turnover-progress-compact311 fd-turnover311">
        <div className="turnover-progress-head311"><div><span>Today · turnover progress</span><b>{queue?progress.total?`${progress.ready} / ${progress.total} READY · ${progress.percent}%`:"No confirmed turnovers today":"Connecting to turnover queue"}</b></div><small>{queue?`${queue.date} · ${workSync.status} · same source as Overview + Housekeeping`:queueError||"Cloudbeds + House OS housekeeping queue"}</small></div>
        <div className="turnover-progress-track311" role="progressbar" aria-label="Verified turnover progress" aria-valuemin={0} aria-valuemax={progress.total||0} aria-valuenow={progress.ready}><div className="turnover-progress-fill311" style={{width:`${progress.percent}%`}}/></div>
        <div className="turnover-progress-stages311"><div><span>Waiting</span><b>{queue?progress.waiting:"—"}</b></div><div><span>Cleaning</span><b>{queue?progress.cleaning:"—"}</b></div><div><span>Inspection</span><b>{queue?progress.inspection:"—"}</b></div><div className="ready"><span>Ready</span><b>{queue?progress.ready:"—"}</b></div></div>
      </section>

      <section className="card fd-verification311">
        <div className="cardhead"><h3>Beds awaiting verification</h3><span>{verificationBeds.length} SUBMITTED · FRONT DESK RELEASE CONTROL</span></div>
        <p className="policy">A same-day arrival is not arrival-safe until the exact turnover bed is independently VERIFIED READY.</p>
        <div className="fd-work-list311">{verificationBeds.slice(0,10).map(item=>{const stateForBed=work[item.id]??defaultCloudbedsWorkState();const risk=workRisk(item,stateForBed.status);return <div className="fd-work-row311" key={item.id}><div><b>{workTitle(item)}</b><p>{workLocation(item)} · {item.nextGuest?`next ${item.nextGuest} · `:""}{item.dueAt}</p><small>{risk.replaceAll("_"," ")} · {item.priority.replaceAll("_"," ")}</small></div><div className="fd-row-actions311"><button className="btn" disabled={savingBed===item.id} onClick={()=>void rejectBed(item)}>Reject</button><button className="btn primary" disabled={savingBed===item.id} onClick={()=>void verifyBed(item)}>{savingBed===item.id?"Saving…":"Verify ready"}</button></div></div>})}{!verificationBeds.length&&<p className="fd-empty311">No turnover beds are currently waiting for Front Desk verification.</p>}</div>
      </section>

      <section className="card fd-checklist311">
        <div className="cardhead"><h3>Front Desk checklist</h3><span>{taskVerified}/{frontDeskTasks.length} VERIFIED</span></div>
        <div className="fd-mini-progress311"><i style={{width:`${taskCompletion}%`}}/></div>
        <div className="fd-task-list311">{frontDeskTasks.slice(0,12).map(task=><div className={`fd-task-row311 ${task.status.toLowerCase()}`} key={task.id}><button className="fd-check311" disabled={task.status==="SUBMITTED"||task.status==="VERIFIED"} onClick={()=>actTask(task)}>{task.status==="VERIFIED"?"✓":task.status==="SUBMITTED"?"↗":task.status==="IN_PROGRESS"?"→":task.status==="REJECTED"?"!":""}</button><div><b>{task.dueAt} · {task.title}</b><p>{task.desiredOutcome}</p><small>{task.owner} · {task.status.replaceAll("_"," ")}</small></div><div className="fd-row-actions311">{task.status==="SUBMITTED"&&<><button className="btn" onClick={()=>rejectTask(task.id,"Acceptance criterion not achieved")}>Reject</button><button className="btn primary" onClick={()=>verifyTask(task.id)}>Verify</button></>}</div></div>)}{!frontDeskTasks.length&&<p className="fd-empty311">No Front Desk baseline checklist has been generated for today. Coverage can still operate from the live windows on this page.</p>}</div>
      </section>

      <section className="card fd-programming311">
        <div className="cardhead"><h3>Activities + events</h3><span>{programming.length} PUBLISHED TODAY · CHECKS {eventCheckSync.status}</span></div>
        <div className="fd-program-list311">{programming.map(item=>{const plan=tools.eventPlans.find(plan=>plan.eventId===item.id);return <div className="fd-program-card311" key={item.id}><div className="fd-program-head311"><div><span>{item.type}</span><b>{item.title}</b><small>{item.start}–{item.end} · {item.location} · owner {item.owner}</small></div><strong>{item.promise||plan?.guestPromise||"Guest promise not recorded"}</strong></div><div className="fd-program-checks311">{programmingChecklist.map(([key,label])=>{const checked=Boolean(eventChecks[`${item.id}:${key}`]);return <button type="button" className={checked?"done":""} onClick={()=>toggleProgrammingCheck(item.id,key)} key={key}><i>{checked?"✓":""}</i><span>{label}</span></button>})}</div></div>})}{!programming.length&&<p className="fd-empty311">No published Activity or Event today. Front Desk has no programming-specific checklist to execute.</p>}</div>
        <a className="fd-link311" href="/operations/events">Open Event Command →</a>
      </section>

      <section className="card fd-guest-care311">
        <div className="cardhead"><h3>Guest care</h3><span>{guestCases.length} OPEN CASE{guestCases.length===1?"":"S"}</span></div>
        <div className="fd-guest-list311">{guestCases.slice(0,7).map(item=><div className={`fd-guest-row311 severity-${item.severity}`} key={item.id}><div><b>{item.guest} · {item.category}</b><p>{item.detail}</p><small>{item.status.replaceAll("_"," ")} · guest owner {item.guestOwner} · ops {item.opsOwner}</small></div><span>{item.severity.toUpperCase()}</span></div>)}{!guestCases.length&&<p className="fd-empty311">No open guest-care case is currently recorded.</p>}</div>
        <a className="fd-link311" href="/operations/guest-care">Open Guest Care →</a>
      </section>

      <section className="card fd-guest-issues311">
        <div className="cardhead"><h3>Guest issues / escalations</h3><span>{guestExceptions.length} UNRESOLVED</span></div>
        <div className="fd-guest-list311">{guestExceptions.slice(0,8).map(item=><div className={`fd-guest-row311 severity-${item.severity.toLowerCase()}`} key={item.id}><div><b>{item.title}</b><p>{item.detail}</p><small>OWNER · {item.owner} · OUTCOME · {item.outcome} · DUE · {item.deadline}</small></div><span>{item.severity}</span></div>)}{!guestExceptions.length&&<p className="fd-empty311">No escalated guest exception is currently recorded. This is not treated as proof of zero guest friction.</p>}</div>
      </section>
    </div>
  </div>;
}
