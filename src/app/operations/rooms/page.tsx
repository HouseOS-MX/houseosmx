"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Card, PageHeader } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { apapacho } from "@/config/properties/apapacho";

const rolePlans = [
  { role: "Cleaning", load: "7.5h", items: [["07:00","Common areas reset"],["08:00","Bathroom round · floors 1–3"],["11:20","Receive turnover list"],["11:30","Room + bed turnover"],["14:30","Bathroom recovery round"],["18:00","Evening bathroom round"]] },
  { role: "Reception", load: "5.0h", items: [["07:00","Opening cash + handover"],["11:20","Release cleaning list"],["13:50","Receive verification state"],["14:00","Check-in control"],["PM","Guest issues + inbox ownership"]] },
  { role: "Bar", load: "4.0h", items: [["Pre-open","Product + POS readiness"],["Pre-open","Friday event dependencies"],["19:00","Event state active"],["23:00","Close / quiet-hours handover"]] },
  { role: "Maintenance", load: "2.5h", items: [["OPEN","2F Wi-Fi access point"],["TODAY","Payment terminal path"],["TODAY","Speaker connection end-to-end"],["WEEK","Low-water-pressure pattern"]] },
];

const rules = [
  ["Friday event active","Increase bathroom verification and protect quiet-hours handover."],
  ["Turnover unit not verified by 13:50","Keep inventory unavailable to Reception until re-verification."],
  ["Guest issue repeats","Link case to recurring-problem memory and create system attention."],
  ["Cash advance remains unreconciled","Block new advance unless management explicitly overrides."],
];

export default function RoomsPage(){
  const { state } = useHouseRuntime();
  const [generated, setGenerated] = useState(false);
  const [populated, setPopulated] = useState(false);
  const [filter, setFilter] = useState<"all"|"turnover"|"risk"|"ready">("all");

  const openExceptions = Object.values(state.rooms).filter((x) => ["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(x)).length;
  const readyRooms = Object.values(state.rooms).filter((x) => x === "READY").length;
  const turnoverUnits = 27;

  const visibleRooms = useMemo(() => apapacho.rooms.filter((room) => {
    const status = state.rooms[room.id];
    if (filter === "all") return true;
    if (filter === "risk") return ["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(status);
    if (filter === "ready") return status === "READY";
    return room.id === "room-23" || status === "INSPECTION_DUE" || status === "AT_RISK" || status === "CLEANING";
  }), [filter, state.rooms]);

  return <div className="page">
    <PageHeader eyebrow="Level 3.11 / generative + anticipatory operations" title="The living house" right={<>house state → generated work → verified outcomes<br/>room/bed state + capacity + conditional rules</>} />

    <div className="l35-hero">
      <section className="card dark l35-state">
        <div className="eyebrow">Generated operating state / Friday</div>
        <h2>{generated ? "Today’s operating plan is generated." : "The house is preparing its day."}</h2>
        <p>{generated ? "House OS has combined occupancy, turnover load, Friday event pressure, staffing capacity and unresolved exceptions into one operating picture." : "Generate the daily plan. House OS will combine today’s simulated occupancy, 27 turnover units, Friday event load, staffing capacity and unresolved exceptions into one operating plan."}</p>
        <div className="l35-state-line"><span className="state-chip live">07:00 · LIVE SIM</span><span className="state-chip">122 BEDS</span><span className="state-chip">27 TURNOVERS · SIM</span><span className="state-chip">FRIDAY EVENT</span><span className="state-chip">NORMAL FRIDAY</span></div>
        <div className="l35-actions"><button className="btn primary" onClick={()=>setGenerated(true)}>Generate today’s plan</button><button className="btn" onClick={()=>{setGenerated(true);setPopulated(true)}}>Populate role checklists</button><Link className="btn" href="/operations/simulation">Open simulation</Link></div>
      </section>
      <section className="card"><div className="cardhead"><h3>Operating demand</h3><span>calculated / SIM</span></div><div className="l35-summary"><div className="stat"><b>86%</b><span>occupancy</span></div><div className="stat"><b>{turnoverUnits}</b><span>turnover units</span></div><div className="stat"><b>+2.5h</b><span>cleaning capacity</span></div><div className={openExceptions ? "stat bad" : "stat"}><b>{openExceptions}</b><span>open exceptions</span></div><div className="stat wide"><b>{readyRooms} / {apapacho.rooms.length}</b><span>rooms currently ready</span></div></div></section>
    </div>

    <div className="living-grid">
      <Card title="Daily plan generator" meta="auto-populated from house state" className={`plan-card ${populated ? "plan-populated" : ""}`}>
        <div className="plan-toolbar"><div className="plan-status">{generated ? (populated ? "Generated + populated into role view" : "Generated from current house state") : "Not generated yet"}</div><button className="btn" onClick={()=>setGenerated(true)}>Regenerate</button></div>
        <div className="plan-groups">{rolePlans.map(group => <div className="plan-group" key={group.role}><div className="plan-group-head"><b>{group.role}</b><span>{group.load} planned</span></div>{group.items.map(([time,title])=><div className="plan-item" key={`${group.role}-${time}-${title}`}><span className="ptime">{time}</span><div><b>{title}</b><p>Outcome stays open until the required condition is verified.</p></div><span className="source">{generated ? "generated" : "base"}</span></div>)}</div>)}</div>
      </Card>

      <Card title="Conditional work engine" meta="IF condition → THEN work" className="rules-card"><div className="rule-stack">{rules.map(([condition,action],i)=><div className={`rule ${i<2 ? "active" : ""}`} key={condition}><div className="if">If</div><div className="rule-head"><b>{condition}</b><span>{i<2 ? "ACTIVE" : "WATCH"}</span></div><p>{action}</p></div>)}</div></Card>

      <Card title="Staff capacity" meta="workload vs available hours · SIM" className="capacity-card"><div className="capacity-top"><div className="stat"><b>21.5h</b><span>required</span></div><div className="stat"><b>24.0h</b><span>available</span></div><div className="stat"><b>+2.5h</b><span>buffer</span></div></div><div className="capacity-list">{[["Cleaning","7.5h / 8h","OK"],["Reception","5h / 8h","OK"],["Bar","4h / 6h","OK"],["Maintenance","2.5h / 2h","RISK"]].map(([name,load,status])=><div className="capacity-row" key={name}><div><b>{name}</b><p>{load}</p></div><div className="progress"><i style={{width: status==="RISK" ? "100%" : "78%"}}/></div><span className={`capstate ${status==="RISK"?"risk":""}`}>{status}</span></div>)}</div></Card>

      <Card title="Room + bed control" meta="actual rooms / today’s bed states simulated" className="rooms-card"><div className="room-toolbar"><div className="room-filter">{(["all","turnover","risk","ready"] as const).map(x=><button key={x} className={filter===x?"active":""} onClick={()=>setFilter(x)}>{x}</button>)}</div><span className="plan-status">122 total beds · room inventory real / bed allocation SIM</span></div><div className="room-control">{visibleRooms.map(room=>{const status=state.rooms[room.id];const num=room.id.replace("room-","");return <div className={`room-unit ${status.toLowerCase().replaceAll("_","-")}`} key={room.id}><div className="rhead"><b>{num.padStart(2,"0")}</b><span>{status.replaceAll("_"," ")}</span></div><div className="rname">{room.name}</div><div className="bed-dots">{Array.from({length: room.kind==="PRIVATE"?1:4}).map((_,i)=><span key={i} className={`bed-dot ${status==="READY"?"ready":status==="AT_RISK"?"risk":status==="INSPECTION_DUE"?"turn":"stay"}`}>{i+1}</span>)}</div><div className="room-foot"><span>{room.kind}</span><span>F{room.floor}</span></div></div>})}</div></Card>

      <Card title="Ownership + escalation" meta="fact → impact → action → owner → deadline → verification" className="ownership-live"><div className="owner-table"><div className="head">Priority</div><div className="head">Outcome</div><div className="head">Owner</div><div className="head">Deadline</div><div className="head">State</div><div className="strong atrisk">HIGH</div><div>Room 23 verified arrival-ready</div><div>Cleaning + verifier</div><div>13:50</div><div className="atrisk">OPEN</div><div>HIGH</div><div>Friday sound path functional end-to-end</div><div>Maintenance</div><div>17:30</div><div>AT RISK</div><div>MED</div><div>Bathroom condition recovered before event peak</div><div>Cleaning</div><div>18:00</div><div>WATCH</div></div></Card>

      <Card title="House briefing" meta="people + promises + risk + anticipation" className="ownership-live"><div className="brief-list"><div className="brief-item"><div className="label">People</div><b>Cleaning load is viable but tight around turnover.</b><p>Maintenance is the constrained function because recurring issues compete with event readiness.</p></div><div className="brief-item"><div className="label">Promises</div><b>Arrival-ready inventory must be verified before check-in.</b><p>Reception should never infer readiness from cleaning completion alone.</p></div><div className="brief-item"><div className="label">Risk</div><b>Sound path + bathroom condition are today’s event-sensitive dependencies.</b><p>Both propagate into guest experience if they fail upstream.</p></div></div></Card>

      <Card title="Generated logic" meta="what House OS decided today" className="generated-card"><div className="brief-list">{generated ? <><div className="brief-item"><div className="label">Generated</div><b>Added event-sensitive bathroom verification.</b><p>Reason: Friday event increases guest load on bathrooms and quiet-hours handover.</p></div><div className="brief-item"><div className="label">Generated</div><b>Kept Room 23 unavailable pending verification.</b><p>Reason: submitted turnover is not equivalent to verified arrival readiness.</p></div><div className="brief-item"><div className="label">Generated</div><b>Prioritized maintenance on speaker path before event start.</b><p>Reason: current sound item remains at risk and has a downstream guest-experience consequence.</p></div></> : <div className="brief-item"><div className="label">Awaiting plan</div><b>Generate today’s operation</b><p>The system will explain which tasks were added and why.</p></div>}</div></Card>
    </div>
  </div>;
}
