"use client";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function SimulationPage(){
  const {state,reset}=useHouseRuntime();
  const open=state.tasks.filter(t=>t.status!=="VERIFIED").length;
  return <div className="page"><PageHeader eyebrow="Simulation deck" title="Run the house before the house runs you" right={<button className="btn" onClick={reset}>Reset simulation</button>}/>
    <div className="grid">
      <Card title="Clock" meta="prototype"><div className="metricbox"><span>Simulated time</span><b>07:00</b><small>Scenario clock controls will become runtime-driven.</small></div><div className="buttonrow" style={{marginTop:10}}><button className="btn dark">+15 min</button><button className="btn">+60 min</button><button className="btn">Next trigger</button><button className="btn primary">Play</button></div></Card>
      <Card title="Scenario presets" meta="3.11 logic"><div className="rows">{[["Normal Friday","Baseline operating load","READY"],["High occupancy","Turnover + bathroom pressure","AT_RISK"],["Guest incident","Recovery + escalation path","AT_RISK"],["Bed bug containment","Room block + evidence protocol","BLOCKED"]].map(([a,b,s])=><div className="row" key={a}><div><b>{a}</b><p>{b}</p></div><Status state={s}/></div>)}</div></Card>
      <Card title="What simulation changes" meta="system propagation"><div className="rows">{["Role checklists","Room readiness","Event preflight","Guest-care workload","Cash and approval exposure","Handover obligations"].map(x=><div className="row" key={x}><div><b>{x}</b><p>State changes should propagate into the relevant operating surface.</p></div></div>)}</div></Card>
      <Card title="Current runtime" meta="live Next.js state"><div className="statlist"><div className="stat"><b>{open}</b><span>open outcomes</span></div><div className="stat"><b>{state.tasks.length}</b><span>total tasks</span></div><div className="stat"><b>{state.eventItems.length}</b><span>event items</span></div><div className="stat"><b>{state.cashRequests.length}</b><span>cash requests</span></div></div></Card>
    </div></div>
}
