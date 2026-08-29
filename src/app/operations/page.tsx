"use client";

import { Card, Metric, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { eventReadiness } from "@/domain/rules";

export default function OperationsPage(){
  const { state, reset } = useHouseRuntime();
  const atRiskRooms = Object.values(state.rooms).filter((x) => ["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT"].includes(x)).length;
  const openTasks = state.tasks.filter((t) => t.status !== "VERIFIED").length;
  const readiness = eventReadiness(state.eventItems);
  const variance = state.cashRequests.reduce((sum, r) => sum + (r.cashReleased-r.receipts-r.cashReturned), 0);
  return <div className="page">
    <PageHeader eyebrow="Operations / Today" title="Command Center" right={<button className="btn" onClick={reset}>Reset simulation</button>} />
    <div className="grid">
      <div className="kpis">
        <Metric label="House health" value="91" note="Stable / 2 exceptions" />
        <Metric label="Occupancy" value="88%" note="SIM · Cloudbeds later" />
        <Metric label="Rooms at risk" value={atRiskRooms} note="Highest priority state" />
        <Metric label="Open outcomes" value={openTasks} note="Action ≠ outcome" />
        <Metric label="Cash variance" value={`$${variance}`} note="Unaccounted" />
      </div>
      <Card title="House State" meta={<Status state="LIVE" />} className="dark" >
        <div className="split"><div><div className="eyebrow">NOW</div><h2 style={{fontSize:36,margin:"8px 0"}}>Operate the exceptions.</h2><p style={{fontSize:10,color:"#aaa79e",lineHeight:1.6}}>Routine work stays with the role. Command Center surfaces what is late, blocked, unsafe, financially exposed or likely to affect a guest.</p></div><div className="rule"><strong>OBSERVE</strong> → THINK → ACT<br/><br/>Signal → Exception → Owner → Action → Verification → Learning</div></div>
      </Card>
      <Card title="Attention Now" className="" meta="PRIORITY">
        <div className="rows">
          <div className="row"><div><b>Room 23 · Turnover submitted</b><p>Independent inspection required before READY.</p></div><Status state="INSPECTION_DUE" /></div>
          <div className="row"><div><b>Friday Party · Sound path</b><p>Backup cable staged; functional path still at risk.</p></div><Status state={readiness} /></div>
          <div className="row"><div><b>Cash request CR-018</b><p>$80 remains unaccounted after receipts and returned cash.</p></div><Status state="VARIANCE" /></div>
        </div>
      </Card>
      <Card title="Outcome Reliability" meta="SIM">
        <div className="metricbox"><span>Verified first pass</span><b>86%</b><small>Measures achieved outcomes, not checked boxes.</small></div>
      </Card>
    </div>
  </div>;
}
