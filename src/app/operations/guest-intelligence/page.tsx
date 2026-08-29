"use client";
import { useEffect, useMemo, useState } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

type ActionRecord={id:string;type:string;time:string;role:string;title:string;detail:string;meta?:Record<string,string>};
export default function GuestIntelligencePage(){
  const {state}=useHouseRuntime(); const [actions,setActions]=useState<ActionRecord[]>([]);
  useEffect(()=>{try{setActions(JSON.parse(window.localStorage.getItem("houseos-3.11-actions")||"[]"))}catch{}},[]);
  const guest=actions.filter(x=>x.type==="guest"||x.type==="request");
  const categories=useMemo(()=>guest.reduce<Record<string,number>>((a,x)=>{const k=x.meta?.category||x.type;a[k]=(a[k]||0)+1;return a},{}),[guest]);
  const sorted=Object.entries(categories).sort((a,b)=>b[1]-a[1]); const repeat=sorted.filter(([,n])=>n>=2).length;
  return <div className="page"><PageHeader eyebrow="Guest intelligence" title="Turn guest signals into operating knowledge" right="Signal → pattern → owner → system change"/>
    <div className="grid">
      <Card title="Recurring themes" meta="live prototype memory"><div className="rows">{sorted.length?sorted.slice(0,6).map(([name,n])=><div className="row" key={name}><div><b>{name}</b><p>{n} logged guest signal{n===1?"":"s"}. {n>=3?"Pattern threshold reached; system action required.":"Continue observing for recurrence."}</p></div><Status state={n>=3?"AT_RISK":n>=2?"OPEN":"READY"}/></div>):<><div className="row"><div><b>Wi-Fi reliability</b><p>Known recurring operational theme; waiting for current guest signals.</p></div><Status state="AT_RISK"/></div><div className="row"><div><b>Bathrooms</b><p>{state.rooms["room-24"]==="AT_RISK"?"Current simulation has activated bathroom pressure.":"No active simulated pressure."}</p></div><Status state={state.rooms["room-24"]==="AT_RISK"?"AT_RISK":"READY"}/></div></>}</div></Card>
      <Card title="Signal funnel" meta="3.11 memory"><div className="outcome-kpis"><div><b>{guest.length}</b><span>guest signals</span></div><div><b>{sorted.length}</b><span>clustered themes</span></div><div><b>{repeat}</b><span>repeat risks</span></div><div><b>{state.tasks.filter(x=>x.status!=="VERIFIED").length}</b><span>open linked outcomes</span></div></div><p className="policy">The objective is not to collect feedback. It is to identify patterns early enough to change operations.</p></Card>
      <Card title="Pattern register" meta="generated"><table className="table"><thead><tr><th>Pattern</th><th>Owner</th><th>Action</th><th>Status</th></tr></thead><tbody>{(sorted.length?sorted.slice(0,5):[["Wi-Fi",1],["Bathrooms",1]] as [string,number][]).map(([name,n])=><tr key={name}><td>{name}</td><td>{String(name).toLowerCase().includes("clean")||String(name).toLowerCase().includes("bath")?"Cleaning":String(name).toLowerCase().includes("wifi")?"Maintenance":"Reception"}</td><td>{n>=2?"Root-cause / system review":"Observe"}</td><td>{n>=3?"Escalated":n>=2?"Testing":"Watch"}</td></tr>)}</tbody></table></Card>
      <Card title="Anticipation" meta="simulation-linked"><div className="rows"><div className="row"><div><b>{state.simulation.scenario} scenario</b><p>Occupancy {Math.round(state.simulation.occupiedBeds/122*100)}% · event pressure and room state are shared with Living House and Guest Care.</p></div><Status state={state.simulation.scenario==="STRESS"?"AT_RISK":"READY"}/></div></div></Card>
    </div></div>
}
