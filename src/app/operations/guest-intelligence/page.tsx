"use client";

import { useMemo, useState } from "react";
import { PageHeader } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

const sequences={
  arrival:[
    ["01 · BEFORE","Reduce uncertainty","Prepare confirmed requests and room context before arrival."],
    ["02 · ARRIVAL","Recognize without performing","Use known facts naturally; do not make the guest repeat themselves."],
    ["03 · SETTLE","Remove effort","Explain only what is useful now and make the next step obvious."],
    ["04 · FOLLOW-UP","Close promises","Verify any promise made during arrival was actually fulfilled."],
  ],
  issue:[
    ["01 · HEAR","Make it easy to report","Guest explains the problem once."],
    ["02 · OWN","One visible owner","Reception owns communication even when another team owns the cause."],
    ["03 · CORRECT","Restore the outcome","Fix the actual condition, not only the ticket."],
    ["04 · RETURN","Confirm recovery","Come back to the guest before they need to chase us."],
  ],
  departure:[
    ["01 · PREPARE","Know open promises","Resolve unfinished requests before checkout."],
    ["02 · DEPART","Make leaving easy","Payment, luggage and transport questions should not create friction."],
    ["03 · LISTEN","Capture signal","Record meaningful praise, friction and preference observations."],
    ["04 · REMEMBER","Carry forward useful truth","Confirmed preferences become future preparation, not stereotypes."],
  ],
};

export default function GuestIntelligencePage(){
  const {state,addAudit}=useHouseRuntime();
  const [sequence,setSequence]=useState<keyof typeof sequences>("arrival");
  const open=state.guestCases.filter(x=>x.status!=="RESOLVED");
  const late=open.filter(x=>x.severity==="critical"||x.severity==="high");
  const friction=open.length;
  const anticipated=state.guestCases.filter(x=>x.status==="RESOLVED").length;
  const missed=late.length;
  const recent=state.guestCases.slice(0,5);
  const roomName=(roomId?:string)=>roomId?roomId.replace("room-","Room "):"House / common area";
  const memories=useMemo(()=>[
    {guest:"Returning guest pattern",fact:"Confirmed preference: quieter sleeping position when available.",prep:"Pre-arrival: flag quieter allocation for Reception to verify before promising."},
    {guest:"Friday social arrival",fact:"Guest is arriving during rooftop event operating state.",prep:"Pre-arrival: explain event + quiet-hours rhythm without making the guest discover it after check-in."},
    {guest:"Connectivity recovery",fact:"Prior Wi-Fi complaint exists in guest-care memory.",prep:"Before follow-up: verify actual connectivity first; do not ask the guest to test our operation for us."},
  ],[]);

  return <div className="page guestintel311">
    <PageHeader eyebrow="Level 3.7 / remember → anticipate → reduce effort" title="Guest intelligence" right={<>preferences are observations, not stereotypes<br/>promises close only when outcomes are fulfilled</>} />

    <div className="intel-kpis">
      <div className="intel-kpi"><b>{open.length}</b><span>open promises</span></div>
      <div className="intel-kpi"><b>{late.length}</b><span>promises late</span></div>
      <div className="intel-kpi"><b>{anticipated}</b><span>anticipations prepared</span></div>
      <div className="intel-kpi"><b>{missed}</b><span>missed anticipation</span></div>
      <div className="intel-kpi"><b>{friction}</b><span>guest friction</span></div>
    </div>

    <div className="intel-grid">
      <section className="card request-card">
        <div className="cardhead"><h3>Guest requests + promises</h3><span>request → promise → owner → fulfillment</span></div>
        <div className="intel-actions" style={{justifyContent:"flex-end",marginBottom:6}}><button className="btn primary" onClick={()=>addAudit("GUEST_REQUEST","Guest request action opened from Guest Intelligence")}>+ Guest request</button></div>
        {recent.length?recent.map(g=><div className="intel-row" key={g.id}><div><b>{g.guest} · {g.category}</b><p>{g.detail}</p><div className="promise-meta"><span>{roomName(g.roomId)}</span><span>Guest owner · {g.guestOwner}</span><span>Ops owner · {g.opsOwner}</span><span>{g.status.replaceAll("_"," ")}</span></div></div><small>{g.time}</small></div>):<p className="policy">No guest requests or promises have been logged yet.</p>}
      </section>

      <section className="card memory-card">
        <div className="cardhead"><h3>Guest memory + pre-arrival</h3><span>confirmed preference → preparation</span></div>
        {memories.map(m=><div className="memory-item" key={m.guest}><b>{m.guest}</b><p>{m.fact}</p><div className="prepare">{m.prep}</div></div>)}
      </section>

      <section className="card sequence-card">
        <div className="cardhead"><h3>Experience sequences</h3><span>moment → intention → sequence → feeling</span></div>
        <div className="sequence-tabs"><button className={sequence==="arrival"?"active":""} onClick={()=>setSequence("arrival")}>Arrival</button><button className={sequence==="issue"?"active":""} onClick={()=>setSequence("issue")}>Guest issue</button><button className={sequence==="departure"?"active":""} onClick={()=>setSequence("departure")}>Departure</button></div>
        <div className="sequence-flow">{sequences[sequence].map(([n,b,p])=><div className="sequence-step" key={n}><span>{n}</span><b>{b}</b><p>{p}</p></div>)}</div>
      </section>

      <section className="card friction-card">
        <div className="cardhead"><h3>Guest effort / friction</h3><span>the guest should not manage the operation</span></div>
        <div className="intel-actions" style={{justifyContent:"flex-end",marginBottom:6}}><button className="btn" onClick={()=>addAudit("FRICTION","Guest friction signal action opened")}>+ Friction signal</button></div>
        {open.slice(0,5).map(g=><div className={`friction-item ${g.severity==="high"||g.severity==="critical"?"high":""}`} key={g.id}><span className="lamp"/><div><b>{g.category} · {roomName(g.roomId)}</b><p>{g.detail}</p></div><small>{g.severity.toUpperCase()}</small></div>)}
        {!open.length&&<p className="policy">No active guest friction. Continue observing effort guests are being forced to spend.</p>}
      </section>

      <section className="card language-card">
        <div className="cardhead"><h3>Internal language vs guest-facing language</h3><span>operational clarity inside · human care outside</span></div>
        <div className="language-split"><div className="language-pane internal"><span>Internal / explicit</span><b>Connectivity exception · 2F</b><p>Maintenance owns restoration. Reception owns guest recovery. SLA is at risk. Verify actual connectivity before closing.</p></div><div className="language-pane guestface"><span>Guest-facing / natural</span><b>“Thank you for telling us. Let me correct it.”</b><p>“I’ll keep you updated, and I’ll come back to you shortly.” No blame, internal jargon, excuses, or operational confusion.</p></div></div>
      </section>
    </div>
  </div>;
}
