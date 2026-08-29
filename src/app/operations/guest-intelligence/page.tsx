"use client";
import { useMemo } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function GuestIntelligencePage(){
  const {state}=useHouseRuntime();
  const categories=useMemo(()=>state.guestCases.reduce<Record<string,number>>((a,x)=>{a[x.category]=(a[x.category]||0)+1;return a},{}),[state.guestCases]);
  const sorted=Object.entries(categories).sort((a,b)=>b[1]-a[1]); const repeat=sorted.filter(([,n])=>n>=2).length;
  return <div className="page"><PageHeader eyebrow="Guest intelligence" title="Turn guest signals into operating knowledge" right="Signal → pattern → owner → system change"/>
    <div className="grid">
      <Card title="Recurring themes" meta="live house memory"><div className="rows">{sorted.map(([name,n])=><div className="row" key={name}><div><b>{name}</b><p>{n} logged guest signal{n===1?"":"s"}. {n>=3?"Pattern threshold reached; system action required.":n>=2?"Repeat signal detected; root-cause review is required.":"Continue observing for recurrence."}</p></div><Status state={n>=3?"AT_RISK":n>=2?"OPEN":"READY"}/></div>)}</div></Card>
      <Card title="Signal funnel" meta="3.11 memory"><div className="outcome-kpis"><div><b>{state.guestCases.length}</b><span>guest signals</span></div><div><b>{sorted.length}</b><span>clustered themes</span></div><div><b>{repeat}</b><span>repeat risks</span></div><div><b>{state.guestCases.filter(x=>x.status!=="RESOLVED").length}</b><span>open recoveries</span></div></div><p className="policy">The objective is not to collect feedback. It is to identify patterns early enough to change operations.</p></Card>
      <Card title="Pattern register" meta="generated from guest care"><table className="table"><thead><tr><th>Pattern</th><th>Owner</th><th>Action</th><th>Status</th></tr></thead><tbody>{sorted.map(([name,n])=><tr key={name}><td>{name}</td><td>{name.toLowerCase().includes("clean")||name.toLowerCase().includes("bath")?"Cleaning":name.toLowerCase().includes("wi-fi")||name.toLowerCase().includes("maintenance")?"Maintenance":name.toLowerCase().includes("noise")?"Bar Manager":"Reception"}</td><td>{n>=2?"Root-cause / system review":"Observe"}</td><td>{n>=3?"Escalated":n>=2?"Testing":"Watch"}</td></tr>)}</tbody></table></Card>
      <Card title="Anticipation" meta="simulation-linked"><div className="rows"><div className="row"><div><b>{state.simulation.scenario} scenario</b><p>Occupancy {Math.round(state.simulation.occupiedBeds/122*100)}% · event pressure, room readiness and guest recovery share one runtime.</p></div><Status state={state.simulation.scenario==="STRESS"?"AT_RISK":"READY"}/></div><div className="row"><div><b>Containment watch</b><p>{Object.values(state.rooms).filter(x=>x==="BED_BUG_CONTAINMENT").length} inventory units in bed-bug containment.</p></div><Status state={Object.values(state.rooms).some(x=>x==="BED_BUG_CONTAINMENT")?"BLOCKED":"READY"}/></div></div></Card>
    </div></div>
}
