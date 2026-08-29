"use client";
import { useState } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function StandardsPage(){
  const {state,runStandardAudit}=useHouseRuntime();
  const [finding,setFinding]=useState<Record<string,string>>({}); const [corrective,setCorrective]=useState<Record<string,string>>({});
  const passed=state.standardAudits.filter(x=>x.status==="PASSED").length; const failed=state.standardAudits.filter(x=>x.status==="FAILED").length;
  return <div className="page"><PageHeader eyebrow="Standards + audits" title="Make excellence repeatable" right="Standard → evidence → verification → audit → learning"/>
    <div className="grid">
      <Card title="Active standards" meta="system memory"><div className="rows">{[["Room ready standard","Independent verification before READY.",state.rooms["room-23"]==="READY"?"READY":"AT_RISK"],["Bathroom operating standard","Condition and cadence rise with house load.",state.rooms["room-24"]==="AT_RISK"?"AT_RISK":"READY"],["Cash control","Every release closes through receipts + returned cash.","VARIANCE"],["Event preflight","Critical path must be functionally tested before live use.",state.eventItems.some(x=>x.state==="BLOCKER")?"BLOCKED":"READY"]].map(([a,b,s])=><div className="row" key={String(a)}><div><b>{a}</b><p>{b}</p></div><Status state={String(s)}/></div>)}</div></Card>
      <Card title="Audit queue" meta="live"><div className="rows">{state.standardAudits.map(a=><div className="row" key={a.id}><div><b>{a.area}</b><p>{a.verifier} · due {a.due}{a.finding?` · ${a.finding}`:""}</p>{a.status!=="PASSED"&&<><div className="field" style={{marginTop:8}}><input value={finding[a.id]||""} onChange={e=>setFinding({...finding,[a.id]:e.target.value})} placeholder="Finding / observed condition"/></div><div className="field"><input value={corrective[a.id]||""} onChange={e=>setCorrective({...corrective,[a.id]:e.target.value})} placeholder="Corrective action if failed"/></div><div className="buttonrow"><button className="btn" onClick={()=>runStandardAudit(a.id,"IN_PROGRESS")}>Start</button><button className="btn dark" onClick={()=>runStandardAudit(a.id,"PASSED",finding[a.id])}>Pass</button><button className="btn primary" onClick={()=>runStandardAudit(a.id,"FAILED",finding[a.id]||"Condition below standard",corrective[a.id]||"Correct and re-audit")}>Fail + corrective action</button></div></>}</div><Status state={a.status==="PASSED"?"READY":a.status==="FAILED"?"AT_RISK":"OPEN"}/></div>)}</div></Card>
      <Card title="Standard design rule" meta="House OS"><div className="rule"><strong>DO NOT STANDARDIZE ACTIVITY.</strong><br/><br/>Standardize the intended condition, acceptance criteria, required evidence, verification authority and escalation path.</div></Card>
      <Card title="Audit health" meta="live"><div className="outcome-kpis"><div><b>{state.standardAudits.length}</b><span>audits registered</span></div><div><b>{passed}</b><span>passed</span></div><div><b>{failed}</b><span>failed / corrective</span></div><div><b>{state.standardAudits.filter(x=>x.status==="DUE"||x.status==="IN_PROGRESS").length}</b><span>still open</span></div></div></Card>
    </div></div>
}
