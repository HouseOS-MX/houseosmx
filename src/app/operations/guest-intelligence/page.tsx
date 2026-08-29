"use client";

import { useMemo, useState } from "react";
import { PageHeader } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

const sequences={
  arrival:{label:"Arrival",objective:"Make arrival feel prepared rather than processed.",steps:[["01","Before arrival","Confirmed requests + room context prepared.","DONE"],["02","Recognition","Use known facts naturally; do not make the guest repeat themselves.","ACTIVE"],["03","Settle","Explain only what is useful now and make the next step obvious.","NEXT"],["04","Follow-up","Verify any promise made during arrival was actually fulfilled.","NEXT"]]},
  issue:{label:"Guest issue",objective:"The guest reports once; House OS carries the operational complexity.",steps:[["01","Hear","Make the problem easy to report.","DONE"],["02","Own","One visible communication owner.","ACTIVE"],["03","Correct","Restore the actual condition.","NEXT"],["04","Return","Confirm recovery before the guest has to chase us.","NEXT"]]},
  departure:{label:"Departure",objective:"Resolve unfinished promises and leave useful memory behind.",steps:[["01","Prepare","Know open promises before checkout.","DONE"],["02","Depart","Payment, luggage and transport should create little effort.","ACTIVE"],["03","Listen","Capture meaningful praise, friction and preference observations.","NEXT"],["04","Remember","Confirmed preferences become future preparation, not stereotypes.","NEXT"]]},
} as const;

export default function GuestIntelligencePage(){
  const {state,addAudit}=useHouseRuntime();
  const [sequence,setSequence]=useState<keyof typeof sequences>("arrival");
  const open=state.guestCases.filter(x=>x.status!=="RESOLVED");
  const late=open.filter(x=>x.severity==="critical"||x.severity==="high");
  const anticipated=state.guestCases.filter(x=>x.status==="RESOLVED").length;
  const recent=state.guestCases.slice(0,5);
  const memories=useMemo(()=>[
    {guest:"Returning guest pattern",stay:"CONFIRMED",fact:"Quieter sleeping position when available.",prep:"Flag quieter allocation for Reception to verify before promising.",state:"ready"},
    {guest:"Friday social arrival",stay:"TODAY",fact:"Arrival overlaps the rooftop event operating state.",prep:"Explain the event + quiet-hours rhythm before check-in friction appears.",state:"ready"},
    {guest:"Connectivity recovery",stay:"PRIOR STAY",fact:"A Wi-Fi complaint exists in guest-care memory.",prep:"Verify connectivity before follow-up; do not ask the guest to test our operation.",state:"miss"},
  ],[]);
  const seq=sequences[sequence];

  return <div className="page">
    <PageHeader eyebrow="Level 3.7 / remember → anticipate → reduce effort" title="Guest intelligence" right={<>preferences are observations, not stereotypes<br/>promises close only when outcomes are fulfilled</>} />
    <div className="intel-kpis">
      <div className="intel-kpi"><b>{open.length}</b><span>open promises</span></div>
      <div className="intel-kpi"><b>{late.length}</b><span>promises late</span></div>
      <div className="intel-kpi"><b>{anticipated}</b><span>anticipations prepared</span></div>
      <div className="intel-kpi"><b>{late.length}</b><span>missed anticipation</span></div>
      <div className="intel-kpi"><b>{open.length}</b><span>guest friction</span></div>
    </div>
    <div className="intel-grid">
      <section className="card request-card">
        <div className="cardhead"><h3>Guest requests + promises</h3><span>request → promise → owner → fulfillment</span></div>
        <div className="intel-actions" style={{justifyContent:"flex-end",marginBottom:6}}><button className="btn primary" onClick={()=>addAudit("GUEST_REQUEST","Guest request action opened from Guest Intelligence")}>+ Guest request</button></div>
        {recent.length?recent.map((g,i)=><div className="request-row" key={g.id}><span className="time">{g.time}</span><div><b>{g.guest} · {g.category}</b><p>{g.detail}</p></div><div className="reqowner"><span className="label">OWNER</span><br/><b>{g.guestOwner}</b></div><div className={`promise-state ${g.status==="RESOLVED"?"done":i===0&&late.includes(g)?"late":"open"}`}>{g.status.replaceAll("_"," ")}</div></div>):<div className="empty-state">No guest requests or promises have been logged yet.</div>}
      </section>
      <section className="card memory-card">
        <div className="cardhead"><h3>Guest memory + pre-arrival</h3><span>confirmed preference → preparation</span></div>
        {memories.map(m=><div className="memory-person" key={m.guest}><div className="memory-head"><b>{m.guest}</b><span>{m.stay}</span></div><p>{m.fact}</p><div className="memory-tags"><span className={m.state}>OBSERVED FACT</span><span>{m.prep}</span></div></div>)}
      </section>
      <section className="card sequence-card">
        <div className="cardhead"><h3>Experience sequences</h3><span>moment → intention → sequence → feeling</span></div>
        <div className="sequence-tabs">{(Object.keys(sequences) as Array<keyof typeof sequences>).map(k=><button key={k} className={sequence===k?"active":""} onClick={()=>setSequence(k)}>{sequences[k].label}</button>)}</div>
        <div className="sequence-objective"><span>Experience objective</span><b>{seq.objective}</b></div>
        {seq.steps.map(([n,title,detail,status],i)=><div className={`seq-step ${status==="DONE"?"done":i===1?"active":""}`} key={n}><span className="num">{n}</span><div><b>{title}</b><p>{detail}</p></div><span className="state">{status}</span></div>)}
      </section>
      <section className="card friction-card">
        <div className="cardhead"><h3>Guest effort / friction</h3><span>the guest should not manage the operation</span></div>
        <div className="intel-actions" style={{justifyContent:"flex-end",marginBottom:6}}><button className="btn" onClick={()=>addAudit("FRICTION","Guest friction signal action opened")}>+ Friction signal</button></div>
        {open.length?open.slice(0,5).map(g=><div className="friction-row" key={g.id}><b>{g.category} · {g.location||"House"}</b><p>{g.detail}</p><div className="friction-meta"><span>{g.opsOwner}</span><span>{g.severity.toUpperCase()} · {g.status.replaceAll("_"," ")}</span></div></div>):<div className="empty-state">No active guest friction. Continue observing effort guests are being forced to spend.</div>}
      </section>
      <section className="card language-card">
        <div className="cardhead"><h3>Internal language vs guest-facing language</h3><span>operational clarity inside · human care outside</span></div>
        <div className="language-split"><div className="language-pane internal"><span>Internal / explicit</span><b>Connectivity exception · 2F</b><p>Maintenance owns restoration. Reception owns guest recovery. SLA is at risk. Verify actual connectivity before closing.</p></div><div className="language-pane guestface"><span>Guest-facing / natural</span><b>“Thank you for telling us. Let me correct it.”</b><p>“I’ll keep you updated, and I’ll come back to you shortly.” No blame, internal jargon, excuses, or operational confusion.</p></div></div>
      </section>
    </div>
  </div>;
}
