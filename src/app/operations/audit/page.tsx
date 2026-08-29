import { Card, PageHeader } from "@/components/Primitives";

export default function AuditPage(){
  const rows=[
    ["19:28","EVENT","Rooftop event moved to active state","Bar Manager"],
    ["19:17","EXCEPTION","Terminal 2 intermittent; backup confirmed","Reception"],
    ["19:05","VERIFY","3F bathroom evidence rejected; reclean assigned","Cleaning Lead"],
    ["18:52","GUEST","Wi-Fi complaint linked to recurring pattern","Reception"],
    ["14:12","ROOM","Room 23 turnover submitted for inspection","Cleaning"],
    ["13:45","CASH","CR-018 cash variance identified","Manager"],
  ];
  return <div className="page"><PageHeader eyebrow="Audit trail" title="The house remembers" right="Who changed what · when · why · what happened next"/>
    <div className="grid"><Card title="System activity" meta="append-only prototype"><table className="table"><thead><tr><th>Time</th><th>Type</th><th>Record</th><th>Actor</th></tr></thead><tbody>{rows.map(r=><tr key={r[0]+r[1]}>{r.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody></table></Card>
    <Card title="Audit principle" meta="system memory"><div className="rule"><strong>TRACE THE OUTCOME.</strong><br/><br/>House OS should preserve decisions, state changes, evidence, verification, exceptions and learning so managers do not reconstruct reality from memory or WhatsApp.</div></Card>
    <Card title="What is recorded" meta="3.11"><div className="rows">{["Task state transitions","Room state changes","Guest issues + recovery","Cash releases + reconciliation","Event readiness changes","Generated plans + checklist population","Standards + verification outcomes"].map(x=><div className="row" key={x}><div><b>{x}</b></div></div>)}</div></Card></div></div>
}
