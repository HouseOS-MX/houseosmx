"use client";

import {useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";

const sequences={
  arrival:{label:"Arrival",objective:"Make arrival feel prepared rather than processed.",steps:[["01","Before arrival","Confirmed requests + room context prepared."],["02","Recognition","Use known facts naturally; do not make the guest repeat themselves."],["03","Settle","Explain only what is useful now and make the next step obvious."],["04","Follow-up","Verify any promise made during arrival was actually fulfilled."]]},
  issue:{label:"Guest issue",objective:"The guest reports once; House OS carries the operational complexity.",steps:[["01","Hear","Make the problem easy to report."],["02","Own","One visible communication owner."],["03","Correct","Restore the actual condition."],["04","Return","Confirm recovery before the guest has to chase us."]]},
  departure:{label:"Departure",objective:"Resolve unfinished promises and leave useful memory behind.",steps:[["01","Prepare","Know open promises before checkout."],["02","Depart","Payment, luggage and transport should create little effort."],["03","Listen","Capture meaningful praise, friction and preference observations."],["04","Remember","Confirmed preferences become future preparation, not stereotypes."]]},
} as const;

export default function GuestIntelligencePage(){
  const {state,addAudit}=useHouseRuntime();
  const [sequence,setSequence]=useState<keyof typeof sequences>("arrival");
  const open=state.guestCases.filter(x=>x.status!=="RESOLVED");
  const highPriority=open.filter(x=>x.severity==="critical"||x.severity==="high");
  const resolved=state.guestCases.filter(x=>x.status==="RESOLVED").length;
  const recent=state.guestCases.slice(0,5);
  const seq=sequences[sequence];

  return <div className="page">
    <PageHeader eyebrow="Guest intelligence · REAL OBSERVATIONS ONLY" title="Guest intelligence" right={<>preferences are observations, not stereotypes<br/>no synthetic guest memory or inferred profile facts</>}/>
    <div className="intel-kpis">
      <div className="intel-kpi"><b>{open.length}</b><span>open guest cases</span></div>
      <div className="intel-kpi"><b>{highPriority.length}</b><span>high priority</span></div>
      <div className="intel-kpi"><b>{resolved}</b><span>resolved records</span></div>
      <div className="intel-kpi"><b>{NOT_AVAILABLE_YET}</b><span>returning guests</span></div>
      <div className="intel-kpi"><b>{NOT_AVAILABLE_YET}</b><span>birthday signals</span></div>
    </div>
    <div className="intel-grid">
      <section className="card request-card">
        <div className="cardhead"><h3>Guest requests + promises</h3><span>recorded House OS cases</span></div>
        <div className="intel-actions" style={{justifyContent:"flex-end",marginBottom:6}}><button className="btn primary" onClick={()=>addAudit("GUEST_REQUEST","Guest request action opened from Guest Intelligence")}>+ Guest request</button></div>
        {recent.length?recent.map(g=><div className="request-row" key={g.id}><span className="time">{g.time}</span><div><b>{g.guest} · {g.category}</b><p>{g.detail}</p></div><div className="reqowner"><span className="label">OWNER</span><br/><b>{g.guestOwner}</b></div><div className={`promise-state ${g.status==="RESOLVED"?"done":"open"}`}>{g.status.replaceAll("_"," ")}</div></div>):<div className="empty-state">No guest requests or promises have been recorded yet.</div>}
      </section>

      <section className="card memory-card">
        <div className="cardhead"><h3>Birthday in the House</h3><span>NOT AVAILABLE YET</span></div>
        <div className="empty-state"><b>No birthday claim is shown until Cloudbeds guest date-of-birth data is validated.</b><p>Once connected, House OS will compare authoritative guest DOB against in-house / arriving guests and surface a prominent birthday alert with a suggested team action.</p></div>
      </section>

      <section className="card memory-card">
        <div className="cardhead"><h3>Guest memory + pre-arrival</h3><span>PARROT / CLOUDBEDS · NOT AVAILABLE YET</span></div>
        <div className="empty-state"><b>{NOT_AVAILABLE_YET}</b><p>Confirmed preferences, returning-guest context and pre-arrival preparation will appear only after the relevant Cloudbeds and Parrot fields are connected. No sample guest profiles are displayed.</p></div>
      </section>

      <section className="card sequence-card">
        <div className="cardhead"><h3>Experience sequences</h3><span>HOUSE STANDARD · not live completion state</span></div>
        <div className="sequence-tabs">{(Object.keys(sequences) as Array<keyof typeof sequences>).map(k=><button key={k} className={sequence===k?"active":""} onClick={()=>setSequence(k)}>{sequences[k].label}</button>)}</div>
        <div className="sequence-objective"><span>Experience objective</span><b>{seq.objective}</b></div>
        {seq.steps.map(([n,title,detail])=><div className="seq-step" key={n}><span className="num">{n}</span><div><b>{title}</b><p>{detail}</p></div><span className="state">STANDARD</span></div>)}
      </section>

      <section className="card friction-card">
        <div className="cardhead"><h3>Guest effort / friction</h3><span>recorded cases only</span></div>
        <div className="intel-actions" style={{justifyContent:"flex-end",marginBottom:6}}><button className="btn" onClick={()=>addAudit("FRICTION","Guest friction signal action opened")}>+ Friction signal</button></div>
        {open.length?open.slice(0,5).map(g=><div className="friction-row" key={g.id}><b>{g.category} · {g.location||"House"}</b><p>{g.detail}</p><div className="friction-meta"><span>{g.opsOwner}</span><span>{g.severity.toUpperCase()} · {g.status.replaceAll("_"," ")}</span></div></div>):<div className="empty-state">No active guest-friction records. House OS will not invent recurring issues when none are recorded.</div>}
      </section>

      <section className="card language-card">
        <div className="cardhead"><h3>Service language standard</h3><span>GUIDANCE · not guest data</span></div>
        <div className="language-split"><div className="language-pane internal"><span>Internal / explicit</span><b>Facts → owner → outcome → deadline</b><p>Describe the actual condition, assign operational ownership, and verify restoration before closure.</p></div><div className="language-pane guestface"><span>Guest-facing / natural</span><b>“Thank you for telling us. Let me correct it.”</b><p>Keep internal jargon, blame and operational confusion away from the guest.</p></div></div>
      </section>
    </div>
  </div>;
}
