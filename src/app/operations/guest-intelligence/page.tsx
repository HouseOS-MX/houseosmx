import { Card, PageHeader, Status } from "@/components/Primitives";

export default function GuestIntelligencePage(){
  return <div className="page"><PageHeader eyebrow="Guest intelligence" title="Turn guest signals into operating knowledge" right="Signal → pattern → owner → system change"/>
    <div className="grid">
      <Card title="Recurring themes" meta="SIM / review + operations"><div className="rows"><div className="row"><div><b>Wi-Fi reliability</b><p>Repeated across complaints and review language. Root-cause action required.</p></div><Status state="AT_RISK"/></div><div className="row"><div><b>Bathrooms</b><p>Frequency and condition vary during high-load periods.</p></div><Status state="AT_RISK"/></div><div className="row"><div><b>Atmosphere + staff warmth</b><p>Consistent positive signal worth protecting as a standard.</p></div><Status state="READY"/></div></div></Card>
      <Card title="Signal funnel" meta="3.11 memory"><div className="outcome-kpis"><div><b>27</b><span>guest signals</span></div><div><b>8</b><span>clustered themes</span></div><div><b>3</b><span>system actions</span></div><div><b>2</b><span>repeat risks</span></div></div><p className="policy">The objective is not to collect feedback. It is to identify patterns early enough to change operations.</p></Card>
      <Card title="Pattern register" meta="prototype"><table className="table"><thead><tr><th>Pattern</th><th>Owner</th><th>Action</th><th>Status</th></tr></thead><tbody><tr><td>Wi-Fi 2F</td><td>Maintenance</td><td>Root-cause test</td><td>Open</td></tr><tr><td>Bathroom load</td><td>Cleaning</td><td>Trigger cadence</td><td>Testing</td></tr><tr><td>Rooftop noise</td><td>Bar Mgr</td><td>Event checkpoint</td><td>Active</td></tr></tbody></table></Card>
    </div></div>
}
