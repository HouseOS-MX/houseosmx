"use client";
import { useState } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function HandoverPage(){
  const {state,submitHandover}=useHouseRuntime();
  const carry=state.tasks.filter(t=>t.status!=="VERIFIED");
  const [facts,setFacts]=useState(""); const [exceptions,setExceptions]=useState(""); const [nextAction,setNextAction]=useState("");
  const submit=()=>{if(!facts.trim()||!nextAction.trim())return;submitHandover(facts,exceptions,nextAction);setFacts("");setExceptions("");setNextAction("")};
  return <div className="page"><PageHeader eyebrow="Handover" title="Ownership must survive the shift" right="Facts → exceptions → owner → next action → verification"/>
    <div className="grid">
      <Card title="Open ownership" meta={`${carry.length} outcomes`}><div className="rows">{carry.slice(0,8).map(t=><div className="row" key={t.id}><div><b>{t.title}</b><p>Owner: {t.owner} · Due {t.dueAt} · desired outcome remains active until verified.</p></div><Status state={t.status}/></div>)}</div></Card>
      <Card title="Submit shift handover" meta={state.role}><div className="field"><label>Facts</label><textarea value={facts} onChange={e=>setFacts(e.target.value)} placeholder="What is objectively true right now?"/></div><div className="field"><label>Exceptions / risk</label><textarea value={exceptions} onChange={e=>setExceptions(e.target.value)} placeholder="What is outside standard or at risk?"/></div><div className="field"><label>Next action + owner</label><textarea value={nextAction} onChange={e=>setNextAction(e.target.value)} placeholder="What happens next, by whom, and by when?"/></div><div className="actions"><button className="btn primary" onClick={submit}>Submit handover</button></div></Card>
      <Card title="Previous handovers" meta={`${state.handovers.length} submitted`}><div className="rows">{state.handovers.length?state.handovers.map(h=><div className="row" key={h.id}><div><b>{h.time} · {h.fromRole}</b><p><strong>Facts:</strong> {h.facts}<br/><strong>Exceptions:</strong> {h.exceptions||"None entered"}<br/><strong>Next:</strong> {h.nextAction}</p></div><Status state="READY"/></div>):<div className="row"><div><b>No submitted handovers yet</b><p>Open ownership remains visible above until the first submission.</p></div></div>}</div></Card>
      <Card title="Night transition" meta="quiet-hours lens"><div className="rows"><div className="row"><div><b>Noise control</b><p>Open event and guest-impact risks pass explicitly to night staff.</p></div><Status state={state.simulation.minute>=19*60?"AT_RISK":"READY"}/></div><div className="row"><div><b>Access + security</b><p>Bracelets, late arrivals and door/access exceptions remain visible.</p></div><Status state="READY"/></div><div className="row"><div><b>Post-event condition</b><p>Bar, rooftop and common areas require verified close.</p></div><Status state={state.simulation.minute>=23*60?"INSPECTION_DUE":"OPEN"}/></div></div></Card>
    </div></div>
}
