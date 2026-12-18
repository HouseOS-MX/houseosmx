"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useHouseRuntime } from "@/components/HouseRuntime";
import {governedStandardsWithLatestAudit} from "@/domain/three-s-standards-presentation";

import type { HouseStandard, ThreeSStandardAudit } from "@/server/three-s-read";
import type { StandardAudit } from "@/domain/types";
import styles from "./standards.module.css";

const recurring=[
 {code:"STANDARD / GUEST EXPERIENCE",title:"Human welcome",text:"Guests experience a genuine, helpful and human welcome. Systemization must not reduce meaningful staff interaction.",owner:"Front Desk",memory:"Principle"},
 {code:"STANDARD / ROOMS",title:"Thermal comfort",text:"Guest sleeping environments support comfortable rest. Recurring heat or ventilation discomfort is not an acceptable operating condition.",owner:"Maintenance",memory:"Guest + Sense evidence"},
 {code:"STANDARD / HOUSEKEEPING",title:"Clean when encountered",text:"Bathrooms and guest-facing hygiene areas are clean when the guest encounters them, not merely when a cleaning task was completed.",owner:"Housekeeping",memory:"Verified outcome"},
 {code:"STANDARD / EVENTS",title:"Outcome over completion",text:"An event is successful only when its intended guest and operating outcome is achieved and verified. Occurrence alone is not success.",owner:"Operations",memory:"Outcome"},
 {code:"STANDARD / BAR",title:"Anticipate peak demand",text:"Predictable demand peaks are anticipated with appropriate staffing, preparation and product availability before the peak arrives.",owner:"Bar",memory:"Demand rhythm"},
 {code:"STANDARD / BAR",title:"Healthy revenue quality",text:"Strong bar demand should translate into healthy revenue quality. Material changes in average ticket or product mix require explanation before action is taken.",owner:"Bar",memory:"Revenue quality"},
 {code:"STANDARD / GUEST EXPERIENCE",title:"Social energy without unacceptable sleep disruption",text:"The rooftop should create social connection and atmosphere without producing an unacceptable recurring sleep burden for guests.",owner:"Operations",memory:"Experience balance"},
];

type Audit = ThreeSStandardAudit & {payload_json:Record<string,unknown>};
type Overview = {standards:HouseStandard[];standardAudits:Audit[]};
const views=["Our Standards","Verification","Below Standard","History"] as const;
const lenses=["Cleanliness","Function","Readiness","Safety","Guest impact"];
const scale=["Failure","Below standard","Acceptable","Excellent"];
const activation=[
 ["std-frontdesk-dob-capture","Date of birth at check-in"],
 ["std-frontdesk-nationality-capture","Guest country at check-in"],
 ["std-cloudbeds-turnover","Turnover readiness"],
 ["std-future-occupancy-threshold","Future occupancy"]
];
const examples=[
 ["Original plaster variation","Patina","Historic texture that belongs to the house."],
 ["Cracked or loose electrical cover","Neglect","Unsafe or unfinished. Correct it."],
 ["Worn timber edge","Character","Acceptable if safe, clean and intentionally maintained."],
 ["Bathroom mold or residue","Defect","Correct and verify."],
 ["Aged metal hardware","Patina","Preserve when functional, secure and clean."]
];
function stamp(value:string){
 const date=new Date(value);
 return Number.isNaN(date.valueOf())?value:date.toLocaleString("en-MX",{timeZone:"America/Mexico_City",dateStyle:"medium",timeStyle:"short"});
}
function badge(result:unknown){
 const label=String(result??"No result").replaceAll("_"," ");
 return <span className={styles.badge} data-result={String(result)}>{label}</span>;
}
function Evidence({audit}:{audit:Audit}){
 const p=audit.payload_json;
 if(typeof p.occurrenceId==="string")return <>
  <p>{String(p.authorityType||"Unresolved")} · {String(p.standardId||"Approved brief unavailable")}{p.standardVersion?" · v"+String(p.standardVersion):""}</p>
  <p>Required {String(p.auditPopulation??"—")} · Passed {String(p.passedPopulation??"—")} · Blockers {String(p.failedPopulation??"—")} · Incomplete {String(p.unknownPopulation??"—")}</p>
  <p>Readiness {String(p.readiness??"INCOMPLETE")} · {String(p.lifecycle??"—")}</p>
 </>;
 const source=<p className={styles.meta}>Source · {String(p.freshness??"Not evaluated")}</p>;
 if(audit.entity_id==="std-guest-birthday-activation")return <>
  <p>Birthday {String(p.birthdayDate??"Unknown")} · {String(p.state??"INCOMPLETE")} · {String(p.reason??"Source unresolved")}</p>
  <p>A late discovery is separate from missed or completed plans.</p>{source}
 </>;
 if(p.subjectDate!==undefined&&p.thresholdPct!==undefined)return <>
  <p>{String(p.subjectDate)}{p.daysUntil!=null?" · "+p.daysUntil+" days ahead":""} · Occupancy {p.occupancyPct==null?"unknown":p.occupancyPct+"%"} · Target {p.thresholdPct}%</p>
  <p>Booked {p.bookedPhysicalUnits??"unknown"} of {p.livePhysicalUnits??"unknown"} live units · Configured capacity {p.configuredCapacity??"unknown"}</p>{source}
 </>;
 if(p.serviceDate!==undefined||p.revenue!==undefined||p.paceState!==undefined){
  const money=(n:number|null|undefined)=>n==null?"unknown":"MX$"+Number(n).toLocaleString("en-MX");
  return <>
   <p>Service date {p.serviceDate??"unknown"} · Pace {p.paceState??"unknown"}</p>
   <p>Net revenue {money(p.revenue)} · Target {money(p.target)}</p>{source}
  </>;
 }
 return <>
  <p>Checked {p.auditPopulation??"—"} · Passed {p.passedPopulation??"—"} · Exceptions {p.failedPopulation??"—"} · Unknown {p.unknownPopulation??"—"}{p.conflictPopulation!=null?" · Conflicts "+String(p.conflictPopulation):""}</p>{source}
 </>;
}
function AuditRow({audit,standard}:{audit:Audit;standard?:HouseStandard}){
 const p=audit.payload_json;
 return <article className={styles.row}>
  <div className={styles.line}><h3>{String(p.occurrenceTitle||p.occurrenceId||standard?.title||p.standardId||audit.entity_id)}</h3>{badge(p.result)}</div>
  <p className={styles.meta}>{stamp(audit.occurred_at)} CDMX{p.standardVersion?" · v"+p.standardVersion:""}{standard?.owner_function?" · "+standard.owner_function:""}</p>
  <Evidence audit={audit}/>
 </article>;
}
function FieldRow({audit:a}:{audit:StandardAudit}){
 return <article className={styles.row}>
  <div className={styles.line}><h3>{a.area}</h3>{badge(a.status)}</div>
  <p className={styles.meta}>Verifier · {a.verifier||"Not assigned"} · Due {a.due||"Not set"}{a.checkedAt?" · Checked "+stamp(a.checkedAt)+" CDMX":""}</p>
  {a.finding&&<p>{a.finding}</p>}
  {a.correctiveAction&&<p><b>Corrective action</b> · {a.correctiveAction}</p>}
 </article>;
}

export default function StandardsPage(){
 const {state,runStandardAudit,addAudit,sync}=useHouseRuntime();
 const [view,setView]=useState<typeof views[number]>("Our Standards");
 const [data,setData]=useState<Overview|null>(null);
 const [failedRead,setFailedRead]=useState(false);
 const [attempt,setAttempt]=useState(0);
 const [scores,setScores]=useState<Record<string,number>>({});
 const [condition,setCondition]=useState("Patina");
 useEffect(()=>{
  let active=true;
  fetch("/api/operations/three-s",{cache:"no-store"}).then(async response=>{
   const body=await response.json();
   if(!response.ok||!body.ok||!Array.isArray(body.data?.standards)||!Array.isArray(body.data?.standardAudits))throw new Error("Standards unavailable");
   if(active)setData(body.data);
  }).catch(()=>{if(active)setFailedRead(true)});
  return()=>{active=false};
 },[attempt]);
 const governed=useMemo(()=>data?governedStandardsWithLatestAudit(data.standards,data.standardAudits):[],[data]);
 const below=governed.filter(({latestAudit})=>latestAudit.payload_json.result==="NON_COMPLIANT");
 const field=state.standardAudits;
 const fieldAvailable=sync.status!=="LOADING"&&sync.status!=="RESTRICTED";
 const failed=field.filter(a=>a.status==="FAILED");
 const open=field.filter(a=>a.status==="DUE"||a.status==="IN_PROGRESS");
 const history=data?.standardAudits??[];
 const events=history.filter(a=>typeof a.payload_json.occurrenceId==="string");
 const other=history.filter(a=>typeof a.payload_json.occurrenceId!=="string");
 const missing=data?activation.filter(([key])=>!data.standards.some(s=>s.standard_key===key)):[];
 const nextDue=field.find(a=>a.status==="DUE");
 const values=Object.values(scores);
 const average=values.length?(values.reduce((sum,n)=>sum+n,0)/values.length).toFixed(1):"—";
 const startAudit=()=>{
  addAudit("AUDIT","Five-lens field audit started from Standards + Audits");
  if(nextDue)runStandardAudit(nextDue.id,"IN_PROGRESS");
 };
 const rows=(list:Audit[])=>list.map(a=><AuditRow key={a.id} audit={a} standard={data?.standards.find(s=>s.standard_key===a.entity_id)}/>);
 return <div className={styles.page}>
  <header className={styles.line}>
   <div><div className={styles.meta}>House intelligence</div><h1>Standards</h1></div>
   <nav aria-label="Related pages"><Link href="/operations/senses">Senses</Link><Link href="/operations/signals">Signals</Link></nav>
  </header>
  <div className={styles.views} role="group" aria-label="Standards sections">
   {views.map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v}</button>)}
  </div>
  {failedRead?<div className={styles.notice} role="alert">Standard results unavailable. Field audits are shown separately. <button onClick={()=>{setFailedRead(false);setAttempt(n=>n+1)}}>Retry</button></div>:!data?<p role="status">Loading standard results…</p>:null}
  {sync.status!=="SYNCED"&&<p role="status">Field audit sync · {sync.status}{sync.message?" · "+sync.message:""}</p>}
  {view==="Our Standards"&&<>
   <section className={styles.panel}>
    <div className={styles.section}><h2>Operating standards</h2><span>Latest recorded checks</span></div>
    {governed.map(({standard:s,latestAudit:a})=><details key={s.standard_key} className={styles.item}>
     <summary><span>{s.title} <small>{s.owner_function||"Owner unassigned"} · {stamp(a.occurred_at)} CDMX</small></span>{badge(a.payload_json.result)}</summary>
     <div><p>{s.statement}</p><p className={styles.meta}>When · {String(s.measurement_json?.trigger??"Not defined")} · Verification · {s.verification_policy||"Not defined"}</p>
      <Evidence audit={a}/>{a.payload_json.standardVersion!=null&&<p className={styles.meta}>Version {String(a.payload_json.standardVersion)}</p>}
     </div>
    </details>)}
    {data&&!governed.length&&<p>No matching checks in recent history.</p>}
    {!!missing.length&&<p className={styles.meta}>Not activated · {missing.map(([,title])=>title).join(", ")}</p>}
   </section>
   <section className={styles.panel}>
    <div className={styles.section}><h2>House principles</h2><span>What guests should experience</span></div>
    {recurring.map(s=><article key={s.title} className={styles.row}>
     <div className={styles.meta}>{s.code.split(" / ")[1]} · {s.owner} · {s.memory}</div>
     <h3>{s.title}</h3><p>{s.text}</p>
    </article>)}
   </section>
  </>}
  {view==="Verification"&&fieldAvailable&&<>
   <section className={styles.panel}>
    <div className={styles.section}><h2>Field audits</h2><span>{open.length} due or in progress</span></div>
    {open.map(a=><FieldRow audit={a} key={a.id}/>)}
    <div className={styles.row}>
     <div className={styles.line}><h3>Field inspection</h3><button className={styles.primary} onClick={startAudit}>Start audit</button></div>
     <p>{nextDue?"Next due · "+nextDue.area:"No scheduled audit due. Start audit adds an entry to the log."}</p>
     <p>0 Failure · 1 Below standard · 2 Acceptable · 3 Excellent</p>
     {lenses.map(l=><div key={l} className={styles.scale} role="group" aria-label={l}><b>{l}</b><div>{scale.map((label,n)=><button key={n} aria-label={l+" "+n+" "+label} aria-pressed={scores[l]===n} onClick={()=>{setScores(s=>({...s,[l]:n}));addAudit("AUDIT_SCORE",l+" scored "+n+"/3")}}>{n}</button>)}</div></div>)}
     <p aria-live="polite"><b>{values.length} of 5 scored</b> · Average on this screen {average}</p>
     <p>Check sync status after scoring. The average resets on reload. Scoring does not close the audit.</p>
    </div>
   </section>
   <details className={styles.panel}><summary>Patina or neglect</summary>
    {examples.map(([title,type,text])=><article key={title} className={styles.row}><h3>{title} · {type}</h3><p>{text}</p></article>)}
    <div className={styles.row}><button onClick={()=>{const next=condition==="Patina"?"Neglect":"Patina";setCondition(next);addAudit("CONDITION","Condition classified as "+next)}}>Log condition as {condition==="Patina"?"Neglect":"Patina"}</button></div>
   </details>
  </>}
  {view==="Below Standard"&&<>
   {fieldAvailable&&<section className={styles.panel}>
    <div className={styles.section}><h2>Failed field audits</h2><span>{failed.length} failed</span></div>
    {failed.map(a=><FieldRow audit={a} key={a.id}/>)}
    {!failed.length&&<p>No failed field audits in the loaded records.</p>}
   </section>}
   {data&&<section className={styles.panel}>
    <div className={styles.section}><h2>Standards below target</h2><span>Latest check per standard</span></div>
    {below.map(({standard,latestAudit})=><AuditRow key={standard.standard_key} audit={latestAudit} standard={standard}/>)}
    {!below.length&&<p>No confirmed failures among the latest matching checks.</p>}
    <p className={styles.meta}>Incomplete checks stay separate. See History for each dated result.</p>
   </section>}
  </>}
  {view==="History"&&<>
   {data&&<section className={styles.panel}>
    <div className={styles.section}><h2>Recent checks</h2><span>{history.length} shown · Up to 50 latest · CDMX</span></div>
    <details open><summary>Standard checks ({other.length})</summary>{rows(other)}</details>
    <details><summary>Event readiness audits ({events.length})</summary>{rows(events)}</details>
   </section>}
   {fieldAvailable&&<section className={styles.panel}>
    <div className={styles.section}><h2>Field audit records</h2><span>{field.length} audits · {field.filter(a=>a.correctiveAction).length} with actions</span></div>
    {field.map(a=><FieldRow key={a.id} audit={a}/>)}
   </section>}
  </>}
 </div>;
}
