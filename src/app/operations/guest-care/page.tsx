import { Card, PageHeader, Status } from "@/components/Primitives";

export default function GuestCarePage(){
  return <div className="page"><PageHeader eyebrow="Guest care" title="Recover the experience without losing control" right="Issue → facts → action → authority → response → learning"/>
    <div className="grid">
      <Card title="Open guest cases" meta="priority"><div className="rows"><div className="row"><div><b>Wi-Fi · 2F dorm</b><p>Recurring complaint. Reception owns immediate recovery; maintenance owns root cause.</p></div><Status state="AT_RISK"/></div><div className="row"><div><b>Noise concern · rooftop event</b><p>Preventive contact and quiet-hours threshold linked to event command.</p></div><Status state="READY"/></div><div className="row"><div><b>Bed bug report · Room 23</b><p>Containment protocol, guest relocation and evidence path required.</p></div><Status state="BLOCKED"/></div></div></Card>
      <Card title="Recovery framework" meta="No naked problems"><div className="rows">{[["Observe","Capture facts, guest impact and urgency."],["Think","Separate symptom, cause, authority and risk."],["Act","Choose recovery action and assign owner."],["Verify","Confirm the guest experience and operational condition."],["Learn","Turn recurring problems into standards or system changes."]].map(([a,b])=><div className="row" key={a}><div><b>{a}</b><p>{b}</p></div></div>)}</div></Card>
      <Card title="Decision rights" meta="prototype"><table className="table"><thead><tr><th>Action</th><th>Authority</th></tr></thead><tbody><tr><td>Immediate service recovery</td><td>Reception</td></tr><tr><td>Small compensation</td><td>Manager</td></tr><tr><td>Refund / major concession</td><td>GM</td></tr><tr><td>Safety / room closure</td><td>GM + Ops</td></tr></tbody></table></Card>
    </div></div>
}
