"use client";

import {HOUSEKEEPING_ALERTS_PAUSED} from '@/domain/housekeeping-alerts';
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {ControlQueuePanel} from "@/components/ControlQueuePanel";
import {workRisk,workTitle,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import type {OperationalException,TaskInstance} from "@/domain/types";

const functionOrder=["Front Desk","Cleaning","Bar","Night","Maintenance","Activities","Management"] as const;
const roleToFunction:Record<string,string>={RECEPTION:"Front Desk",RECEPTION_MANAGER:"Front Desk",CLEANING:"Cleaning",CLEANING_MANAGER:"Cleaning",BARTENDER:"Bar",BAR_MANAGER:"Bar",NIGHT_GUARD:"Night",MAINTENANCE:"Maintenance",VOLUNTEER:"Activities",VOLUNTEER_MANAGER:"Activities",MANAGER:"Management",OWNER:"Management"};
const taskFunction=(task:TaskInstance)=>task.function||roleToFunction[task.role]||"Other";
const percent=(value:number,total:number)=>total?Math.round(value/total*100):0;
const severityRank:Record<OperationalException["severity"],number>={CRITICAL:4,HIGH:3,MEDIUM:2,LOW:1};
const severityPenalty:Record<OperationalException["severity"],number>={CRITICAL:15,HIGH:8,MEDIUM:3,LOW:1};
const tagClass=(severity:OperationalException["severity"])=>severity==="CRITICAL"?"bad":severity==="HIGH"?"warn":severity==="MEDIUM"?"blue":"";
type Pms={ok:true;asOf:string;counts:{occupancyPct:number;bookedUnits:number;availableUnits:number;occupiedUnits:number;arrivalUnits:number;departureUnits:number;pendingArrivalUnits:number;pendingDepartureUnits:number;vacantDirtyUnits:number}};

export default function OperationsPage(){
  const router=useRouter();
  const {state,sync}=useHouseRuntime();
  const [pms,setPms]=useState<Pms|null>(null);
  const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [pmsError,setPmsError]=useState(false);
  const sharedDate=queue?.date||state.operatingDate;
  const {work,sync:workSync}=useCloudbedsWorkState(sharedDate);

  useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error("pms");return j as Pms}).then(data=>{if(active){setPms(data);setPmsError(false)}}).catch(()=>{if(active)setPmsError(true)});fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error("work");return j as CloudbedsWorkQueue}).then(data=>{if(active)setQueue(data)}).catch(()=>{})};load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)}},[state.operatingDate]);

  const todayTasks=state.tasks.filter(t=>t.scheduledDate===state.operatingDate);
  const verified=todayTasks.filter(t=>t.status==="VERIFIED").length;
  const submitted=todayTasks.filter(t=>t.status==="SUBMITTED").length;
  const inProgress=todayTasks.filter(t=>t.status==="IN_PROGRESS").length;
  const rejected=todayTasks.filter(t=>t.status==="REJECTED").length;
  const completion=percent(verified,todayTasks.length);
  const openExceptions=state.exceptions.filter(x=>x.status!=="RESOLVED").sort((a,b)=>severityRank[b.severity]-severityRank[a.severity]);
  const decisionQueue=openExceptions.filter(x=>Boolean(x.decision));
  const turnover=queue?.turnover.filter(x=>x.kind==="TURNOVER")??[];
  const turnoverStatus=(id:string)=>work[id]?.status??"OPEN";
  const urgentTurnovers=turnover.filter(item=>turnoverStatus(item.id)!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,turnoverStatus(item.id))));
  const turnoverAlerts=HOUSEKEEPING_ALERTS_PAUSED?[]:urgentTurnovers.slice(0,4);
  const overdueTurnovers=urgentTurnovers.filter(item=>workRisk(item,turnoverStatus(item.id))==="OVERDUE");
  const inspectionDue=turnover.filter(item=>turnoverStatus(item.id)==="SUBMITTED");
  const verifiedReady=turnover.filter(item=>turnoverStatus(item.id)==="VERIFIED");
  const unmapped=queue?.counts.unmappedTurnovers??0;
  const blockedArrivals=(queue?.arrivalReadiness??[]).filter(arrival=>arrival.kind==="ARRIVAL_READY"&&arrival.priority==="SAME_DAY_ARRIVAL"&&arrival.roomID&&turnover.some(t=>t.roomID===arrival.roomID&&turnoverStatus(t.id)!=="VERIFIED"));
  const healthInputsAvailable=Boolean(queue)||openExceptions.length>0||todayTasks.length>0;
  const health=healthInputsAvailable?Math.max(35,100-openExceptions.reduce((sum,x)=>sum+severityPenalty[x.severity],0)-urgentTurnovers.length*4-overdueTurnovers.length*6-unmapped*2):null;
  const functionStats=functionOrder.map(name=>{const tasks=todayTasks.filter(t=>taskFunction(t)===name);const done=tasks.filter(t=>t.status==="VERIFIED").length;const waiting=tasks.filter(t=>t.status==="SUBMITTED").length;const active=tasks.filter(t=>t.status==="IN_PROGRESS").length;const failed=tasks.filter(t=>t.status==="REJECTED").length;return{name,tasks,done,waiting,active,failed,score:percent(done,tasks.length)}}).filter(x=>x.tasks.length>0);
  const recentAudit=state.auditTrail.slice(0,7);
  const guestOpen=state.guestCases.filter(x=>x.status!=="RESOLVED");
  const guestCategories=Object.entries(guestOpen.reduce<Record<string,number>>((acc,item)=>{acc[item.category]=(acc[item.category]||0)+1;return acc},{})).sort((a,b)=>b[1]-a[1]);

  return <div className="page"><div className="pagehead"><div><div className="eyebrow">Management / consequence engine · SHARED CONTROL</div><h1>Command center</h1></div><div className="right">observation → owner → outcome → deadline → escalation → verification<br/>{state.operatingDate} · house {sync.status} · readiness {workSync.status}</div></div><div className="grid">
    <section className="card ops-hero"><div className="primary"><div className="label">House control score</div><div className="metric"><span>{health??NOT_AVAILABLE_YET}</span>{health!==null&&<small>/100</small>}</div><div className="sub">{health===null?"Needs live or recorded operating inputs":"Derived from recorded exceptions + readiness risk"}</div></div><div><div className="label">Open exceptions</div><div className="metric">{openExceptions.length}</div><div className="sim">shared House OS records</div></div><div><div className="label">Turnovers at risk</div><div className="metric">{queue?urgentTurnovers.length:NOT_AVAILABLE_YET}</div><div className="sim">Cloudbeds + readiness</div></div><div><div className="label">Arrival releases blocked</div><div className="metric">{queue?blockedArrivals.length:NOT_AVAILABLE_YET}</div><div className="sim">awaiting verified ready</div></div><div><div className="label">Inspection due</div><div className="metric">{queue?inspectionDue.length:NOT_AVAILABLE_YET}</div><div className="sim">shared readiness</div></div><div><div className="label">Unmapped units</div><div className="metric">{queue?unmapped:NOT_AVAILABLE_YET}</div><div className="sim">never guessed</div></div></section>

    <ControlQueuePanel limit={12}/>

    <section className="card ops-exceptions"><div className="cardhead"><h3>Detailed exceptions + readiness</h3><span>supporting operational detail</span></div><div className="rows">{turnoverAlerts.map(item=>{const risk=workRisk(item,turnoverStatus(item.id));return <div className="row" key={item.id}><div><b>{workTitle(item)}</b><p>{item.nextGuest?`Next guest ${item.nextGuest}. `:""}{item.etaKnown&&item.nextArrivalTime?`ETA ${item.nextArrivalTime}.`:`Operating deadline ${item.arrivalDeadline||"14:00"}.`} Current state: {turnoverStatus(item.id).replaceAll("_"," ")}.</p><small>OWNER · Cleaning · OUTCOME · VERIFIED READY · DEADLINE · {item.arrivalDeadline||item.dueAt}</small></div><span className={`tag ${risk==="OVERDUE"||risk==="CRITICAL"?"bad":"warn"}`}>{risk}</span></div>})}{openExceptions.slice(0,Math.max(0,6-turnoverAlerts.length)).map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.detail}</p><small>OWNER · {item.owner} · OUTCOME · {item.outcome} · DEADLINE · {item.deadline}</small></div><span className={`tag ${tagClass(item.severity)}`}>{item.severity}</span></div>)}{!turnoverAlerts.length&&!openExceptions.length&&<div className="row"><div><b>No additional management alerts to show.</b><p>See Housekeeping for current cleaning and inspection work.</p></div></div>}</div></section>

    <section className="card staffing"><div className="cardhead"><h3>Execution by function</h3><span>verified / scheduled today</span></div>{functionStats.map(item=><div className="personbar" key={item.name}><b>{item.name}</b><div className="progress"><i style={{width:`${item.score}%`}}/></div><span>{item.done}/{item.tasks.length}</span></div>)}{!functionStats.length&&<p className="policy">No published/shared work is scheduled for the operating date.</p>}</section>

    <section className="card matrix"><div className="cardhead"><h3>Operational matrix</h3><span>recorded House OS tasks</span></div>{functionStats.length?<div className="matrixgrid"><div className="head">Function</div><div className="head">Scheduled</div><div className="head">Verified</div><div className="head">Active</div><div className="head">Waiting</div><div className="head">Rejected</div>{functionStats.map(item=><div key={item.name} style={{display:"contents"}}><div>{item.name}</div><div>{item.tasks.length}</div><div className={item.done?"cellgood":""}>{item.done}</div><div className={item.active?"cellwarn":""}>{item.active}</div><div className={item.waiting?"cellwarn":""}>{item.waiting}</div><div className={item.failed?"cellbad":"cellgood"}>{item.failed}</div></div>)}</div>:<p className="policy">{NOT_AVAILABLE_YET}. Publish a real roster or create real work before performance is shown.</p>}</section>

    <section className="card"><div className="cardhead"><h3>Arrival protection</h3><span>Front Desk release control</span></div><div className="outcome-kpis"><div><b>{queue?blockedArrivals.length:NOT_AVAILABLE_YET}</b><span>release blocked</span></div><div><b>{queue?inspectionDue.length:NOT_AVAILABLE_YET}</b><span>inspection due</span></div><div><b>{queue?verifiedReady.length:NOT_AVAILABLE_YET}</b><span>verified turnovers</span></div><div><b>{queue?overdueTurnovers.length:NOT_AVAILABLE_YET}</b><span>overdue readiness</span></div></div><p className="policy" style={{marginTop:9}}><strong>Reception may not treat a same-day turnover as arrival-safe until the exact accommodation unit is VERIFIED READY.</strong></p><button className="btn dark" style={{width:"100%",marginTop:10}} onClick={()=>router.push("/operations/housekeeping")}>Open housekeeping command →</button></section>

    <section className="card financial"><div className="cardhead"><h3>Business pulse</h3><span>{pmsError?"PMS OFFLINE":pms?"CLOUDBEDS · LIVE":"CONNECTING"}</span></div><div className="statlist"><div className="stat"><b>{pms?`${pms.counts.occupancyPct}%`:NOT_AVAILABLE_YET}</b><span>occupancy</span></div><div className="stat"><b>{pms?`${pms.counts.bookedUnits}/${pms.counts.availableUnits}`:NOT_AVAILABLE_YET}</b><span>booked / available</span></div><div className="stat"><b>{pms?`${pms.counts.arrivalUnits}/${pms.counts.departureUnits}`:NOT_AVAILABLE_YET}</b><span>arrivals / departures</span></div><div className="stat"><b>{pms?.counts.vacantDirtyUnits??NOT_AVAILABLE_YET}</b><span>vacant dirty</span></div></div><p className="policy" style={{marginTop:10}}>{pms?`${pms.counts.pendingArrivalUnits} arrival units and ${pms.counts.pendingDepartureUnits} departure units remain pending.`:"Cloudbeds must be available before the business pulse is shown."}</p></section>

    <section className="card signal-history"><div className="cardhead"><h3>House timeline</h3><span>recorded audit events</span></div>{recentAudit.map(row=><div className="signal" key={row.id}><span className="time">{row.time}</span><span className="node"/><div><b>{row.type.replaceAll("_"," ")}</b><p>{row.record}</p><small>{row.source||"HOUSE OS"}{row.occurredAt?` · ${new Date(row.occurredAt).toLocaleString()}`:""}</small></div></div>)}{!recentAudit.length&&<p className="policy">No production operational events have been recorded yet.</p>}</section>

    <section className="card outcome-reliability"><div className="cardhead"><h3>Shared execution state</h3><span>{sync.status} · revision {sync.revision}</span></div><div className="outcome-kpis"><div><b>{todayTasks.length}</b><span>scheduled outcomes</span></div><div><b>{inProgress}</b><span>in progress</span></div><div><b>{submitted}</b><span>awaiting verification</span></div><div><b>{verified}</b><span>verified</span></div></div><div className="outcome-kpis" style={{marginTop:8}}><div><b>{todayTasks.length?`${completion}%`:NOT_AVAILABLE_YET}</b><span>day completion</span></div><div><b>{rejected}</b><span>rejected / recovery</span></div></div></section>

    <section className="card"><div className="cardhead"><h3>Decisions required</h3><span>recorded explicit decisions</span></div><div className="rows">{decisionQueue.slice(0,5).map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.decision}</p><small>{item.owner} · {item.deadline}</small></div><span className={`tag ${tagClass(item.severity)}`}>{item.severity}</span></div>)}{!decisionQueue.length&&<div className="row"><div><b>No explicit management decision is currently recorded.</b><p>House OS will not manufacture an attention item.</p></div></div>}</div></section>

    <section className="card guest"><div className="cardhead"><h3>Guest experience pulse</h3><span>{guestOpen.length} recorded open cases</span></div><div className="rows">{guestCategories.length?guestCategories.slice(0,5).map(([category,count])=><div className="row" key={category}><span className="tag blue">RECORDED</span><div><b>{category}</b><p>{count} open guest case{count===1?"":"s"} currently recorded.</p></div></div>):<div className="row"><div><b>No open guest-care case is recorded.</b><p>This is not interpreted as proof of zero guest friction.</p></div></div>}</div><button className="btn dark" style={{width:"100%",marginTop:10}} onClick={()=>router.push("/operations/guest-care")}>Open guest care queue</button></section>
  </div></div>;
}
