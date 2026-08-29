"use client";

import {useRouter} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import type {OperationalException,TaskInstance} from "@/domain/types";

const functionOrder=["Front Desk","Cleaning","Bar","Night","Maintenance","Activities","Management"] as const;
const roleToFunction:Record<string,string>={RECEPTION:"Front Desk",RECEPTION_MANAGER:"Front Desk",CLEANING:"Cleaning",CLEANING_MANAGER:"Cleaning",BARTENDER:"Bar",BAR_MANAGER:"Bar",NIGHT_GUARD:"Night",MAINTENANCE:"Maintenance",VOLUNTEER:"Activities",VOLUNTEER_MANAGER:"Activities",MANAGER:"Management",OWNER:"Management"};
const taskFunction=(task:TaskInstance)=>task.function||roleToFunction[task.role]||"Other";
const percent=(value:number,total:number)=>total?Math.round(value/total*100):0;
const severityRank:Record<OperationalException["severity"],number>={CRITICAL:4,HIGH:3,MEDIUM:2,LOW:1};
const severityPenalty:Record<OperationalException["severity"],number>={CRITICAL:15,HIGH:8,MEDIUM:3,LOW:1};
const tagClass=(severity:OperationalException["severity"])=>severity==="CRITICAL"?"bad":severity==="HIGH"?"warn":severity==="MEDIUM"?"blue":"";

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
  const occupancy=Math.round(state.simulation.occupiedBeds/122*100);
  const guestOpen=state.guestCases.filter(x=>x.status!=="RESOLVED").length;
  const openExceptions=state.exceptions.filter(x=>x.status!=="RESOLVED").sort((a,b)=>severityRank[b.severity]-severityRank[a.severity]);
  const highAttention=openExceptions.filter(x=>x.severity==="CRITICAL"||x.severity==="HIGH");
  const rosterGaps=openExceptions.filter(x=>x.kind==="ROSTER_GAP");
  const decisionQueue=openExceptions.filter(x=>Boolean(x.decision));
  const manualTruth=Object.keys(state.roomControls).length+Object.keys(state.eventControls).length;
  const simSignals=Object.keys(state.simulationRoomSignals).length+Object.keys(state.simulationEventSignals).length;
  const health=Math.max(45,100-openExceptions.reduce((sum,x)=>sum+severityPenalty[x.severity],0));
  const functionStats=functionOrder.map(name=>{
    const tasks=todayTasks.filter(t=>taskFunction(t)===name);
    const done=tasks.filter(t=>t.status==="VERIFIED").length;
    const waiting=tasks.filter(t=>t.status==="SUBMITTED").length;
    const active=tasks.filter(t=>t.status==="IN_PROGRESS").length;
    const failed=tasks.filter(t=>t.status==="REJECTED").length;
    return {name,tasks,done,waiting,active,failed,score:percent(done,tasks.length)};
  }).filter(x=>x.tasks.length>0);
  const recentAudit=state.auditTrail.slice(0,7);

  return <div className="page">
    <div className="pagehead"><div><div className="eyebrow">Management / consequence engine</div><h1>Command center</h1></div><div className="right">facts → consequences → owners → decisions<br/>{state.operatingDate} · SIM never overwrites operating truth</div></div>
    <div className="grid">
      <section className="card ops-hero">
        <div className="primary"><div className="label">House health</div><div className="metric"><span>{health}</span><small>/100</small></div><div className="sub">{health>=90?"Operating state controlled":health>=75?"Attention contained":"Management intervention required"}</div></div>
        <div><div className="label">Open exceptions</div><div className="metric">{openExceptions.length}</div><div className="sim">live operating truth</div></div>
        <div><div className="label">High / critical</div><div className="metric">{highAttention.length}</div><div className="sim">management attention</div></div>
        <div><div className="label">Roster gaps</div><div className="metric">{rosterGaps.length}</div><div className="sim">published coverage</div></div>
        <div><div className="label">Waiting verify</div><div className="metric">{submitted}</div><div className="sim">shared work</div></div>
        <div><div className="label">Manual truth</div><div className="metric">{manualTruth}</div><div className="sim">confirmed controls</div></div>
      </section>

      <section className="card ops-exceptions"><div className="cardhead"><h3>Management attention</h3><span>severity → owner → outcome → deadline</span></div><div className="rows">
        {openExceptions.slice(0,6).map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.detail}</p><small>OWNER · {item.owner} · OUTCOME · {item.outcome} · DEADLINE · {item.deadline}</small></div><span className={`tag ${tagClass(item.severity)}`}>{item.severity}{item.status==="MITIGATING"?" · MITIGATING":""}</span></div>)}
        {!openExceptions.length&&<div className="row"><div><b>No open operating exceptions.</b><p>Routine work remains with the assigned role.</p></div><span className="tag">CONTROLLED</span></div>}
      </div></section>

      <section className="card staffing"><div className="cardhead"><h3>Execution by function</h3><span>verified / scheduled today</span></div>{functionStats.map(item=><div className="personbar" key={item.name}><b>{item.name}</b><div className="progress"><i style={{width:`${item.score}%`}}/></div><span>{item.done}/{item.tasks.length}</span></div>)}{!functionStats.length&&<p className="policy">No shared work is scheduled for the operating date.</p>}</section>

      <section className="card matrix"><div className="cardhead"><h3>Operational matrix</h3><span>live task state by function</span></div><div className="matrixgrid">
        <div className="head">Function</div><div className="head">Scheduled</div><div className="head">Verified</div><div className="head">Active</div><div className="head">Waiting</div><div className="head">Rejected</div>
        {functionStats.map(item=><div key={item.name} style={{display:"contents"}}><div>{item.name}</div><div>{item.tasks.length}</div><div className={item.done?"cellgood":""}>{item.done}</div><div className={item.active?"cellwarn":""}>{item.active}</div><div className={item.waiting?"cellwarn":""}>{item.waiting}</div><div className={item.failed?"cellbad":"cellgood"}>{item.failed}</div></div>)}
      </div></section>

      <section className="card signal-history"><div className="cardhead"><h3>House timeline</h3><span>latest shared audit events</span></div>{recentAudit.map(row=><div className="signal" key={row.id}><span className="time">{row.time}</span><span className="node"/><div><b>{row.type.replaceAll("_"," ")}</b><p>{row.record}</p></div></div>)}{!recentAudit.length&&<p className="policy">No operational events recorded yet.</p>}</section>

      <section className="card outcome-reliability"><div className="cardhead"><h3>Shared execution state</h3><span>progress ≠ reliability</span></div><div className="outcome-kpis">
        <div><b>{todayTasks.length}</b><span>scheduled outcomes</span></div><div><b>{started}</b><span>started</span></div><div><b>{submitted}</b><span>awaiting verification</span></div><div><b>{verified}</b><span>verified</span></div>
      </div><div className="outcome-kpis" style={{marginTop:8}}>
        <div><b>{completion}%</b><span>day completion</span></div><div><b>{acceptance===null?"—":`${acceptance}%`}</b><span>verification acceptance</span></div><div><b>{inProgress}</b><span>in progress</span></div><div><b>{rejected}</b><span>rejected / recovery</span></div>
      </div><p className="policy" style={{marginTop:9}}><strong>Day completion</strong> measures how much of scheduled work is verified. <strong>Verification acceptance</strong> measures how often decided outcomes pass. Rejected outcomes now generate recovery consequences automatically.</p></section>

      <section className="card"><div className="cardhead"><h3>Decisions required</h3><span>exceptions management must explicitly resolve</span></div><div className="rows">{decisionQueue.slice(0,5).map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.decision}</p><small>{item.owner} · {item.deadline}</small></div><span className={`tag ${tagClass(item.severity)}`}>{item.severity}</span></div>)}{!decisionQueue.length&&<div className="row"><div><b>No explicit management decision queued.</b><p>Continue operating the named outcomes and exceptions.</p></div></div>}</div></section>

      <section className="card"><div className="cardhead"><h3>Operating truth vs simulation</h3><span>separated state</span></div><div className="statlist"><div className="stat"><b>{Object.keys(state.roomControls).length}</b><span>manual room facts</span></div><div className="stat"><b>{Object.keys(state.eventControls).length}</b><span>manual event facts</span></div><div className="stat"><b>{Object.keys(state.simulationRoomSignals).length}</b><span>room SIM signals</span></div><div className="stat"><b>{Object.keys(state.simulationEventSignals).length}</b><span>event SIM signals</span></div></div><p className="policy" style={{marginTop:10}}>Simulation can now surface a scenario signal, but it cannot rewrite a room or event operating state. Confirmed facts change only through operating actions.</p></section>

      <section className="card financial"><div className="cardhead"><h3>Business pulse</h3><span>external truth still simulated</span></div><div className="statlist"><div className="stat"><b>{occupancy}%</b><span>occupancy · SIM</span></div><div className="stat"><b>$418</b><span>ADR · SIM</span></div><div className="stat"><b>31 / 28</b><span>check-ins / outs · SIM</span></div><div className="stat"><b>{simSignals}</b><span>active SIM signals</span></div></div><p className="policy" style={{marginTop:10}}>Operational execution and exceptions come from the shared House runtime. Occupancy, ADR and reservation movement remain simulated until Cloudbeds provides external truth.</p></section>

      <section className="card guest"><div className="cardhead"><h3>Guest experience pulse</h3><span><b>{guestOpen}</b> open care</span></div><div className="rows"><div className="row"><span className="tag bad">Recurring</span><div><b>Wi-Fi</b><p>Guest cases now create operational-cause work and named ownership.</p></div></div><div className="row"><span className="tag warn">Risk</span><div><b>Bathrooms</b><p>Failed standards and rejected outcomes can now create recovery work.</p></div></div><div className="row"><span className="tag blue">Closed loop</span><div><b>Guest recovery</b><p>Guest care remains open through operational control and follow-up.</p></div></div></div><button className="btn dark" style={{width:"100%",marginTop:10}} onClick={()=>router.push("/operations/guest-care")}>Open guest care queue</button></section>
    </div>
  </div>;
}
