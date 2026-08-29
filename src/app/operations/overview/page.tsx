"use client";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function OverviewPage(){
  const {state}=useHouseRuntime();
  const open=state.tasks.filter(t=>t.status!=="VERIFIED").length;
  const ready=Object.values(state.rooms).filter(s=>s==="READY").length;
  const risk=Object.values(state.rooms).filter(s=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT"].includes(s)).length;
  return <div className="page"><PageHeader eyebrow="Friday · simulated operating day" title="House overview" right="Level 3.11 / operate · anticipate · verify outcomes · control money"/>
    <div className="grid">
      <Card title="House state" meta="now / simulated" className="dark"><h2 style={{fontSize:32,margin:"8px 0"}}>Opening stable</h2><p style={{fontSize:10,color:"#aaa79e",lineHeight:1.6}}>The house is beginning its operating day. Advance the simulation to watch conditions propagate.</p><div className="outcome-kpis"><div><b>122</b><span>beds · 6 private rooms</span></div><div><b>105</b><span>occupied · 86% SIM</span></div><div><b>{open}</b><span>open outcomes</span></div><div><b>{risk}</b><span>rooms at risk</span></div></div></Card>
      <Card title="Operating rhythm" meta="actual intake times"><div className="rows">{[["11:00","Check-out","Guest departures shape turnover pressure."],["15:00","Check-in","Arrival readiness becomes the standard."],["18:00","Bar build","Stock, sound and staffing move to live state."],["23:00","Night transition","Quiet-hours and handover become active."]].map(([t,a,b])=><div className="row" key={t}><div><b>{t} · {a}</b><p>{b}</p></div></div>)}</div></Card>
      <Card title="House readiness" meta="live state"><div className="statlist"><div className="stat"><b>{ready}</b><span>rooms ready</span></div><div className="stat"><b>{risk}</b><span>rooms at risk</span></div><div className="stat"><b>88%</b><span>occupancy · SIM</span></div><div className="stat"><b>91</b><span>house health</span></div></div></Card>
      <Card title="Attention now" meta="exceptions"><div className="rows"><div className="row"><div><b>Room 23 turnover</b><p>Independent inspection still required.</p></div><Status state="INSPECTION_DUE"/></div><div className="row"><div><b>Friday Party sound path</b><p>Backup path staged, verify before live use.</p></div><Status state="AT_RISK"/></div><div className="row"><div><b>Cash request CR-018</b><p>$80 remains unaccounted.</p></div><Status state="VARIANCE"/></div></div></Card>
    </div></div>
}
