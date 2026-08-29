"use client";
import { Card, PageHeader } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function AuditPage(){
  const {state}=useHouseRuntime();
  return <div className="page"><PageHeader eyebrow="Audit trail" title="The house remembers" right="Who changed what · when · why · what happened next"/>
    <div className="grid">
      <Card title="System activity" meta={`${state.auditTrail.length} recorded transitions`}><table className="table"><thead><tr><th>Time</th><th>Type</th><th>Record</th><th>Actor</th></tr></thead><tbody>{state.auditTrail.map(r=><tr key={r.id}><td>{r.time}</td><td>{r.type}</td><td>{r.record}</td><td>{r.actor}</td></tr>)}</tbody></table></Card>
      <Card title="Audit principle" meta="system memory"><div className="rule"><strong>TRACE THE OUTCOME.</strong><br/><br/>House OS preserves decisions, state changes, evidence, verification, exceptions, money movements, guest recovery and learning so managers do not reconstruct reality from memory or WhatsApp.</div></Card>
      <Card title="What is recorded" meta="3.11"><div className="rows">{["Task state transitions","Room state changes","Guest issues + recovery","Cash + payment transitions","Event readiness changes","Generated plans + checklist population","Standards + verification outcomes","Handovers + role changes","Simulation scenario changes"].map(x=><div className="row" key={x}><div><b>{x}</b></div></div>)}</div></Card>
    </div></div>
}
