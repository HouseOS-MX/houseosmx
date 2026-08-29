"use client";

import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { eventReadiness } from "@/domain/rules";

export default function OperationsPage(){
  const { state, reset } = useHouseRuntime();
  const openTasks = state.tasks.filter((t) => t.status !== "VERIFIED").length;
  const verified = state.tasks.filter((t) => t.status === "VERIFIED").length;
  const readiness = eventReadiness(state.eventItems);
  const reliability = state.tasks.length ? Math.round((verified / state.tasks.length) * 100) : 100;
  return <div className="page">
    <PageHeader eyebrow="Management / owner lens" title="Command center" right={<><span>House + business + exceptions</span><br/><button className="btn" onClick={reset}>Reset simulation</button></>} />
    <div className="grid">
      <section className="card ops-hero">
        <div className="primary"><div className="label">House health</div><div className="metric">91<small>/100</small></div><div className="sub">Stable · simulation active</div></div>
        <div><div className="label">Occupancy</div><div className="metric">88%</div><div className="sim">SIM</div></div>
        <div><div className="label">ADR</div><div className="metric">$418</div><div className="sim">MXN · SIM</div></div>
        <div><div className="label">Check-ins</div><div className="metric">31</div><div className="sim">SIM</div></div>
        <div><div className="label">Check-outs</div><div className="metric">28</div><div className="sim">SIM</div></div>
        <div><div className="label">Open issues</div><div className="metric">{openTasks}</div><div className="sim">prototype</div></div>
      </section>

      <Card title="Exception queue" meta="owner → outcome → deadline" className="ops-exceptions">
        <div className="rows">
          <div className="row"><div><b>Room 23 · Turnover submitted</b><p>Independent inspection required before READY.</p></div><Status state="INSPECTION_DUE" /></div>
          <div className="row"><div><b>Friday Party · Sound path</b><p>Backup cable staged; functional path still at risk.</p></div><Status state={readiness} /></div>
          <div className="row"><div><b>Cash request CR-018</b><p>$80 remains unaccounted after receipts and returned cash.</p></div><Status state="VARIANCE" /></div>
        </div>
      </Card>

      <Card title="Execution by function" meta="SIM" className="staffing">
        {[['Reception',94],['Cleaning',88],['Bar',81],['Night',96],['Maintenance',72]].map(([name,value]) => <div className="personbar" key={String(name)}><b>{name}</b><div className="progress"><i style={{width:`${value}%`}} /></div><span>{value}</span></div>)}
      </Card>

      <Card title="Operational matrix" meta="state by function" className="matrix">
        <div className="matrixgrid"><div className="head">Function</div><div className="head">Standard</div><div className="head">Evidence</div><div className="head">Exceptions</div><div className="head">Handover</div><div className="head">Pattern</div>
          <div>Reception</div><div className="cellgood">94%</div><div className="cellgood">OK</div><div className="cellwarn">1</div><div className="cellgood">Ready</div><div className="cellwarn">Terminal</div>
          <div>Cleaning</div><div className="cellwarn">88%</div><div className="cellwarn">2 due</div><div className="cellbad">1</div><div className="cellgood">Ready</div><div className="cellbad">Bathrooms</div>
          <div>Bar</div><div className="cellwarn">81%</div><div className="cellgood">OK</div><div className="cellwarn">1</div><div className="cellwarn">Event</div><div className="cellbad">Neon</div>
          <div>Night</div><div className="cellgood">96%</div><div className="cellgood">Ready</div><div className="cellgood">0</div><div className="cellgood">Ready</div><div className="cellwarn">Noise</div>
        </div>
      </Card>

      <Card title="House timeline" meta="simulated events" className="signal-history">
        {[['18:52','Wi-Fi complaint recorded','2F guest issue linked to recurring pattern.'],['19:05','Bathroom check failed','3F evidence rejected; reclean assigned.'],['19:17','Terminal 2 intermittent','Reception confirmed terminal 1 backup.'],['19:28','Rooftop event active','Noise-control checkpoint scheduled.']].map(([time,title,note]) => <div className="signal" key={time}><span className="time">{time}</span><span className="node"/><div><b>{title}</b><p>{note}</p></div></div>)}
      </Card>

      <Card title="Outcome reliability" meta="activity ≠ completion" className="outcome-reliability">
        <div className="outcome-kpis"><div><b>{state.tasks.length}</b><span>actions performed</span></div><div><b>{verified}</b><span>outcomes verified</span></div><div><b>{openTasks}</b><span>awaiting verification</span></div><div><b>{reliability}%</b><span>outcome reliability</span></div></div>
        <p className="policy"><strong>Reference:</strong> an action is not complete until the intended outcome is functionally verified.</p>
      </Card>

      <Card title="Business pulse" meta="Cloudbeds fields" className="financial"><div className="statlist"><div className="stat"><b>88%</b><span>occupancy · SIM</span></div><div className="stat"><b>$418</b><span>ADR · SIM</span></div><div className="stat"><b>$49.8k</b><span>reception rev · SIM</span></div><div className="stat"><b>$21.4k</b><span>bar rev · SIM</span></div></div><p className="policy">Live values will replace simulation fields when Cloudbeds is connected.</p></Card>

      <Card title="Guest experience pulse" meta="open care" className="guest"><div className="rows"><div className="row"><div><b>Wi-Fi</b><p>Recurring guest complaint and repeated negative-review theme.</p></div><Status state="AT_RISK"/></div><div className="row"><div><b>Friday rooftop event</b><p>Guest experience and noise-control checkpoints are linked to event readiness.</p></div><Status state={readiness}/></div></div></Card>
    </div>
  </div>;
}
