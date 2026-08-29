"use client";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function HandoverPage(){
  const {state}=useHouseRuntime();
  const carry=state.tasks.filter(t=>t.status!=="VERIFIED");
  return <div className="page"><PageHeader eyebrow="Handover" title="Ownership must survive the shift" right="Facts → exceptions → owner → next action → verification"/>
    <div className="grid">
      <Card title="Open ownership" meta={`${carry.length} outcomes`}><div className="rows">{carry.slice(0,6).map(t=><div className="row" key={t.id}><div><b>{t.title}</b><p>Owner: {t.owner} · Due {t.dueAt} · desired outcome remains active until verified.</p></div><Status state={t.status}/></div>)}</div></Card>
      <Card title="Shift-to-shift brief" meta="required structure"><div className="rows">{[["FACTS","What is objectively true right now?"],["EXCEPTIONS","What is outside standard or at risk?"],["OWNERS","Who still owns each unresolved outcome?"],["NEXT ACTION","What happens next and by when?"],["VERIFY","What evidence closes the loop?"]].map(([a,b])=><div className="row" key={a}><div><b>{a}</b><p>{b}</p></div></div>)}</div></Card>
      <Card title="Night transition" meta="quiet-hours lens"><div className="rows"><div className="row"><div><b>Noise control</b><p>Open event and guest-impact risks pass explicitly to night staff.</p></div><Status state="AT_RISK"/></div><div className="row"><div><b>Access + security</b><p>Bracelets, late arrivals and door/access exceptions remain visible.</p></div><Status state="READY"/></div><div className="row"><div><b>Post-event condition</b><p>Bar, rooftop and common areas require verified close.</p></div><Status state="INSPECTION_DUE"/></div></div></Card>
    </div></div>
}
