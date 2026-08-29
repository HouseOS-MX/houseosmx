"use client";

import {useRouter} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {eventReadiness} from "@/domain/rules";
import type {TaskInstance} from "@/domain/types";

const functionOrder=["Front Desk","Cleaning","Bar","Night","Maintenance","Activities","Management"] as const;
const roleToFunction:Record<string,string>={RECEPTION:"Front Desk",RECEPTION_MANAGER:"Front Desk",CLEANING:"Cleaning",CLEANING_MANAGER:"Cleaning",BARTENDER:"Bar",BAR_MANAGER:"Bar",NIGHT_GUARD:"Night",MAINTENANCE:"Maintenance",VOLUNTEER:"Activities",VOLUNTEER_MANAGER:"Activities",MANAGER:"Management",OWNER:"Management"};
const taskFunction=(task:TaskInstance)=>task.function||roleToFunction[task.role]||"Other";
const percent=(value:number,total:number)=>total?Math.round(value/total*100):0;

export default function OperationsPage(){
  const router=useRouter();
  const {state}=useHouseRuntime();
  const todayTasks=state.tasks.filter(t=>t.scheduledDate===state.operatingDate);
  const verified=todayTasks.filter(t=>t.status==="VERIFIED").length;
  const submitted=todayTasks.filter(t=>t.status==="SUBMITTED").length;
  const inProgress=todayTasks.filter(t=>t.status==="IN_PROGRESS").length;
  const rejected=todayTasks.filter(t=>t.status==="REJECTED").length;
  const open=todayTasks.filter(t=>t.status==="OPEN").length;
  const started=todayTasks.length-open;
  const completion=percent(verified,todayTasks.length);
  const decisions=verified+rejected;
  const acceptance=decisions?percent(verified,decisions):null;
  const readiness=eventReadiness(state.eventItems);
  const occupancy=Math.round(state.simulation.occupiedBeds/122*100);
  const roomExceptions=Object.values(state.rooms).filter(x=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(x)).length;
  const guestOpen=state.guestCases.filter(x=>x.status!=="RESOLVED").length;
  const eventBlockers=state.eventItems.filter(x=>x.state==="BLOCKER").length;
  const cashVariance=state.cashRequests.reduce((sum,r)=>sum+(r.cashReleased-r.receipts-r.cashReturned),0);
  const openIssues=roomExceptions+guestOpen+rejected+eventBlockers+(cashVariance!==0?1:0);
  const health=Math.max(45,100-roomExceptions*7-eventBlockers*8-rejected*3-(state.simulation.scenario==="STRESS"?12:0));
  const functionStats=functionOrder.map(name=>{
    const tasks=todayTasks.filter(t=>taskFunction(t)===name);
    const done=tasks.filter(t=>t.status==="VERIFIED").length;
    const waiting=tasks.filter(t=>t.status==="SUBMITTED").length;
    const active=tasks.filter(t=>t.status==="IN_PROGRESS").length;
    const failed=tasks.filter(t=>t.status==="REJECTED").length;
    return {name,tasks,done,waiting,active,failed,score:percent(done,tasks.length)};
  }).filter(x=>x.tasks.length>0);
  const recentAudit=state.auditTrail.slice(0,6);

  return <div className="page">
    <div className="pagehead"><div><div className="eyebrow">Management / operating spine</div><h1>Command center</h1></div><div className="right">Published roster + shared work + exceptions<br/>{state.operatingDate} · SIM only where explicitly labeled</div></div>
    <div className="grid">
      <section className="card ops-hero">
        <div className="primary"><div className="label">House health</div><div className="metric"><span>{health}</span><small>/100</small></div><div className="sub">{health>=90?"Operating state controlled":health>=75?"Attention contained":"Intervention required"}</div></div>
        <div><div className="label">Occupancy</div><div className="metric">{occupancy}%</div><div className="sim">SIM</div></div>
        <div><div className="label">ADR</div><div className="metric">$418</div><div className="sim">MXN · SIM</div></div>
        <div><div className="label">Check-ins</div><div className="metric">31</div><div className="sim">SIM</div></div>
        <div><div className="label">Check-outs</div><div className="metric">28</div><div className="sim">SIM</div></div>
        <div><div className="label">Open issues</div><div className="metric">{openIssues}</div><div className="sim">derived live state</div></div>
      </section>

      <section className="card ops-exceptions"><div className="cardhead"><h3>Exception queue</h3><span>owner → outcome → deadline</span></div><div className="rows">
        <div className="row"><div><b>Room 23 · arrival readiness</b><p>Room remains visible until its operating state is controlled.</p></div><span className="tag warn">{state.rooms["room-23"].replaceAll("_"," ")}</span></div>
        <div className="row"><div><b>Friday Party · readiness</b><p>Event state is derived from the shared preflight.</p></div><span className="tag warn">{readiness}</span></div>
        <div className="row"><div><b>Cash reconciliation</b><p>{cashVariance===0?"No current cash variance.":`$${Math.abs(cashVariance)} remains unreconciled across active requests.`}</p></div><span className={`tag ${cashVariance===0?"":"bad"}`}>{cashVariance===0?"CONTROLLED":"VARIANCE"}</span></div>
        {rejected>0&&<div className="row"><div><b>Rejected operating outcomes</b><p>{rejected} task{rejected===1?"":"s"} failed verification and require renewed ownership.</p></div><span className="tag bad">{rejected} REJECTED</span></div>}
      </div></section>

      <section className="card staffing"><div className="cardhead"><h3>Execution by function</h3><span>verified / scheduled today</span></div>{functionStats.map(item=><div className="personbar" key={item.name}><b>{item.name}</b><div className="progress"><i style={{width:`${item.score}%`}}/></div><span>{item.done}/{item.tasks.length}</span></div>)}{!functionStats.length&&<p className="policy">No shared work is scheduled for the operating date.</p>}</section>

      <section className="card matrix"><div className="cardhead"><h3>Operational matrix</h3><span>live task state by function</span></div><div className="matrixgrid">
        <div className="head">Function</div><div className="head">Scheduled</div><div className="head">Verified</div><div className="head">Active</div><div className="head">Waiting</div><div className="head">Rejected</div>
        {functionStats.map(item=><div key={item.name} style={{display:"contents"}}><div>{item.name}</div><div>{item.tasks.length}</div><div className={item.done?"cellgood":""}>{item.done}</div><div className={item.active?"cellwarn":""}>{item.active}</div><div className={item.waiting?"cellwarn":""}>{item.waiting}</div><div className={item.failed?"cellbad":"cellgood"}>{item.failed}</div></div>)}
      </div></section>

      <section className="card signal-history"><div className="cardhead"><h3>House timeline</h3><span>latest shared audit events</span></div>{recentAudit.map(row=><div className="signal" key={row.id}><span className="time">{row.time}</span><span className="node"/><div><b>{row.type.replaceAll("_"," ")}</b><p>{row.record}</p></div></div>)}{!recentAudit.length&&<p className="policy">No operational events recorded yet.</p>}</section>

      <section className="card outcome-reliability"><div className="cardhead"><h3>Shared execution state</h3><span>progress ≠ reliability</span></div><div className="outcome-kpis">
        <div><b>{todayTasks.length}</b><span>scheduled outcomes</span></div>
        <div><b>{started}</b><span>started</span></div>
        <div><b>{submitted}</b><span>awaiting verification</span></div>
        <div><b>{verified}</b><span>verified</span></div>
      </div><div className="outcome-kpis" style={{marginTop:8}}>
        <div><b>{completion}%</b><span>day completion</span></div>
        <div><b>{acceptance===null?"—":`${acceptance}%`}</b><span>verification acceptance</span></div>
        <div><b>{inProgress}</b><span>in progress</span></div>
        <div><b>{rejected}</b><span>rejected / reopen</span></div>
      </div><p className="policy" style={{marginTop:9}}><strong>Day completion</strong> is verified outcomes divided by all scheduled outcomes. <strong>Verification acceptance</strong> is the share of decided outcomes that passed verification. A young day can have low completion and still have high reliability.</p></section>

      <section className="card financial"><div className="cardhead"><h3>Business pulse</h3><span>external truth still simulated</span></div><div className="statlist"><div className="stat"><b>{occupancy}%</b><span>occupancy · SIM</span></div><div className="stat"><b>$418</b><span>ADR · SIM</span></div><div className="stat"><b>$49.8k</b><span>reception rev · SIM</span></div><div className="stat"><b>$21.4k</b><span>bar rev · SIM</span></div></div><p className="policy" style={{marginTop:10}}>Operational execution now comes from the shared House runtime. Occupancy, ADR and revenue remain simulated until Cloudbeds / POS integrations provide external truth.</p></section>

      <section className="card guest"><div className="cardhead"><h3>Guest experience pulse</h3><span><b>{guestOpen}</b> open care</span></div><div className="rows"><div className="row"><span className="tag bad">Recurring</span><div><b>Wi-Fi</b><p>Recorded as a recurring guest-experience problem.</p></div></div><div className="row"><span className="tag warn">Risk</span><div><b>Bathrooms</b><p>Known to degrade under event / heavy-use conditions.</p></div></div><div className="row"><span className="tag blue">Process</span><div><b>Guest recovery</b><p>Guest-care state and operational-cause state remain separate until both are controlled.</p></div></div></div><button className="btn dark" style={{width:"100%",marginTop:10}} onClick={()=>router.push("/operations/guest-care")}>Open guest care queue</button></section>
    </div>
  </div>;
}
