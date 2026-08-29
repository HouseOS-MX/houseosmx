import { Card, PageHeader, Status } from "@/components/Primitives";

export default function StandardsPage(){
  return <div className="page"><PageHeader eyebrow="Standards + audits" title="Make excellence repeatable" right="Standard → evidence → verification → audit → learning"/>
    <div className="grid">
      <Card title="Active standards" meta="system memory"><div className="rows">{[["Room ready standard","Independent verification before READY.","READY"],["Bathroom operating standard","Condition and cadence rise with house load.","AT_RISK"],["Cash control","Every release closes through receipts + returned cash.","VARIANCE"],["Event preflight","Critical path must be functionally tested before live use.","READY"]].map(([a,b,s])=><div className="row" key={a}><div><b>{a}</b><p>{b}</p></div><Status state={s}/></div>)}</div></Card>
      <Card title="Audit queue" meta="today"><table className="table"><thead><tr><th>Area</th><th>Verifier</th><th>Due</th><th>Status</th></tr></thead><tbody><tr><td>Room 23 turnover</td><td>MOD</td><td>14:30</td><td>Due</td></tr><tr><td>3F bathroom</td><td>Cleaning lead</td><td>19:15</td><td>Recheck</td></tr><tr><td>Event sound path</td><td>Bar manager</td><td>20:30</td><td>Open</td></tr><tr><td>Cash CR-018</td><td>Manager</td><td>Close</td><td>Variance</td></tr></tbody></table></Card>
      <Card title="Standard design rule" meta="House OS"><div className="rule"><strong>DO NOT STANDARDIZE ACTIVITY.</strong><br/><br/>Standardize the intended condition, acceptance criteria, required evidence, verification authority and escalation path.</div></Card>
      <Card title="Audit health" meta="SIM"><div className="outcome-kpis"><div><b>93%</b><span>standards current</span></div><div><b>88%</b><span>first-pass verification</span></div><div><b>4</b><span>audits due</span></div><div><b>2</b><span>repeat findings</span></div></div></Card>
    </div></div>
}
