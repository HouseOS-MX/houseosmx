"use client";
import {useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {StandingResponsibilities} from "@/components/StandingResponsibilities";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {apapachoAreas,apapachoAssets,apapachoOperatingRhythm,apapachoOperatingTriggers,apapachoPermissionMatrix,apapachoProblemLibrary,intakeSource} from "@/config/properties/apapacho-intake";
import {apapachoArtifactMigration,apapachoMvpPriorities} from "@/config/properties/apapacho-intake-migration";
import {directorySearch} from "@/domain/directory-search";
import {turnoverSheetTime} from "@/domain/turnover-sheet-time";
import "@/components/directory-tools.css";
const tabs=["RHYTHM","AREAS + ASSETS","PROBLEMS + TRIGGERS","PERMISSIONS","MIGRATION","RESPONSIBILITIES"] as const;
type Tab=(typeof tabs)[number];
export default function PropertyBrainPage(){
  const [tab,setTab]=useState<Tab>("RHYTHM");
  const {profile,verification}=useAccessSession();
  const canLink=Boolean(verification==="AUTHENTICATED"&&profile&&hasPermission(profile,"HOUSE_COVERAGE_VIEW")&&hasPermission(profile,"USER_EDIT")&&hasPermission(profile,"RESPONSIBLE_PERSON_SET"));
  const [query,setQuery]=useState("");
  const match=directorySearch(query),searching=Boolean(query.trim());
  const rhythm=apapachoOperatingRhythm.map(x=>x.event==="Reception releases dorm cleaning list"?
    {...x,time:turnoverSheetTime(),event:"Housekeeping sheet generated",source:"House OS · current schedule"}:x)
    .filter(x=>match(x.time,x.event,x.owner,x.source));
  const areas=apapachoAreas.filter(x=>match(x.name,x.floor,x.kind,x.risk));
  const assets=apapachoAssets.filter(x=>match(x.name,x.area,x.owner,x.criticality));
  const problems=apapachoProblemLibrary.filter(x=>match(x.name,x.defaultOwner,x.guestImpact,x.repeatThreshold,x.standardResponse));
  const triggers=apapachoOperatingTriggers.filter(x=>match(x.when,x.then,x.source));
  const roles=apapachoPermissionMatrix.filter(x=>match(x.role,x.module,x.note));
  const sources=apapachoArtifactMigration.filter(x=>match(x.artifact,x.destination,x.next,x.status));
  const priorities=apapachoMvpPriorities.filter(x=>match(x.item,x.houseOs,x.status));
  const results:Record<Tab,number>={"RHYTHM":rhythm.length,"AREAS + ASSETS":areas.length+assets.length,
    "PROBLEMS + TRIGGERS":problems.length+triggers.length,"PERMISSIONS":roles.length,"MIGRATION":sources.length+priorities.length,
    "RESPONSIBILITIES":0};
  const titles:Record<Tab,string>={"RHYTHM":"Daily routine","AREAS + ASSETS":"Areas & assets","PROBLEMS + TRIGGERS":"Problems & triggers",
    "PERMISSIONS":"Role guide","MIGRATION":"Sources & priorities","RESPONSIBILITIES":"Responsibilities"};
  const current=tab==="RESPONSIBILITIES"&&!canLink?"RHYTHM":tab;
  const show=(key:Tab)=>searching?results[key]>0:current===key;
  const count=Object.values(results).reduce((a,b)=>a+b,0);
  return <div className="page tools-page directory-tools property-directory">
    <PageHeader eyebrow="Property reference" title="Property Brain" right="Apapacho · Operating guide"/><ToolsNav/>
    <section className="card tool-full">
      <nav className="directory-tabs" aria-label="Property sections">{tabs.filter(t=>t!=="RESPONSIBILITIES"||canLink).map(t=>
        <button type="button" className="btn" aria-pressed={!searching&&current===t} onClick={()=>{setTab(t);setQuery("")}} key={t}>{titles[t]}</button>)}
      </nav>
      {current!=="RESPONSIBILITIES"&&<div className="directory-filters">
        <label>Search all reference sections<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Try checkout, Wi-Fi or maintenance"/></label>
        {searching&&<><span role="status">{count?count+" matching entries":"No matching entries"}</span><button className="btn" onClick={()=>setQuery("")}>Clear search</button></>}
      </div>}
      <details className="directory-note"><summary>About this guide</summary>
        <p>{intakeSource.title} · v{intakeSource.version}. {intakeSource.note}</p>
        <p>The original intake listed the dorm cleaning release at 11:20. The current housekeeping sheet runs at {turnoverSheetTime()}.</p>
      </details>
    </section>
    {current==="RESPONSIBILITIES"&&canLink&&<section className="card tool-full"><div className="cardhead"><h3>Operations responsibility</h3><span>Standing responsibility</span></div><StandingResponsibilities responsibilityKeys={['operations']}/><p className="policy">Choose an existing active Person and confirm the identity link. This changes the standing Operations display only. It does not change schedules, attendance, login access or permissions.</p></section>}
    {show("RHYTHM")&&<div className="tool-grid"><section className="card tool-main"><div className="cardhead"><h3>Daily operating rhythm</h3><span>Mexico City time</span></div><div className="rhythm-list">{rhythm.map(x=><div className="rhythm-row" key={`${x.time}-${x.event}`}><b>{x.time}</b><div><strong>{x.event}</strong><p>{x.owner}</p></div><span>{x.source}</span></div>)}</div></section>{!searching&&<section className="card tool-side">
      <div className="cardhead"><h3>Key handoffs</h3></div>
      <div className="trigger-box"><b>{turnoverSheetTime()}</b><p>Housekeeping receives the turnover sheet after the 11 AM checkout deadline.</p></div>
      <div className="trigger-box"><b>13:50</b><p>Check rooms before arrivals. A failed or missing inspection leaves a room unavailable.</p></div>
      <div className="trigger-box"><b>23:00</b><p>Bar and event teams move to quiet hours.</p></div>
    </section>}</div>}
    {show("AREAS + ASSETS")&&<div className="tool-grid">{areas.length>0&&<section className={assets.length?"card tool-main":"card tool-full"}><div className="cardhead"><h3>House areas</h3><span>{areas.length} locations</span></div><div className="asset-grid">{areas.map(a=><div className="asset-card" key={a.id}><span>{a.floor} · {a.kind.replaceAll("_"," ")}</span><b>{a.name}</b><p>{a.risk.join(" · ")}</p></div>)}</div></section>}
      {assets.length>0&&<section className={areas.length?"card tool-side":"card tool-full"}><div className="cardhead"><h3>Critical assets</h3><span>known recurring failure points</span></div>{assets.map(a=><div className="asset-line" key={a.id}><div><b>{a.name}</b><p>{a.area} · owner {a.owner}</p></div><span className={`risk-pill ${a.criticality.toLowerCase()}`}>{a.criticality}</span></div>)}</section>}</div>}
    {show("PROBLEMS + TRIGGERS")&&<div className="tool-grid">{problems.length>0&&<section className={triggers.length?"card tool-main":"card tool-full"}><div className="cardhead"><h3>Known problem library</h3><span>Owner and response</span></div>{problems.map(p=><div className="problem-row" key={p.id}><div><b>{p.name}</b><p>Default owner · {p.defaultOwner} · guest impact {p.guestImpact} · repeat threshold {p.repeatThreshold}</p><div className="training-content">{p.standardResponse.map(x=><span key={x}>{x}</span>)}</div></div></div>)}</section>}
      {triggers.length>0&&<section className={problems.length?"card tool-side":"card tool-full"}><div className="cardhead"><h3>Conditional rules</h3><span>Actions by trigger</span></div>{triggers.map(t=><div className="trigger-box" key={t.when}><b>IF · {t.when}</b><p>{t.then.join(" → ")}</p><small>{t.source}</small></div>)}</section>}</div>}
    {show("PERMISSIONS")&&<div className="tool-grid"><section className="card tool-full"><div className="cardhead"><h3>Role guide</h3><span>view · create · edit · approve · export · sensitive</span></div><div className="permissions-wrap" tabIndex={0} role="region" aria-label="Role guide"><table className="table permission-table"><thead><tr><th>Role</th><th>Scope</th><th>View</th><th>Create</th><th>Edit</th><th>Approve</th><th>Export</th><th>Sensitive</th><th>Rule</th></tr></thead><tbody>{roles.map(r=><tr key={r.role}><td><b>{r.role}</b></td><td>{r.module}</td><td>{r.view?"✓":"—"}</td><td>{r.create?"✓":"—"}</td><td>{r.edit?"✓":"—"}</td><td>{r.approve?"✓":"—"}</td><td>{r.export?"✓":"—"}</td><td>{r.sensitive?"✓":"—"}</td><td>{r.note}</td></tr>)}</tbody></table></div><p className="policy" style={{marginTop:10}}>This guide describes typical responsibilities. Individual login permissions are managed in People.</p></section></div>}
    {show("MIGRATION")&&<div className="tool-grid">{sources.length>0&&<section className={priorities.length?"card tool-main":"card tool-full"}><div className="cardhead"><h3>Source records</h3><span>Destination and next step</span></div>{sources.map(x=><div className="migration-row" key={x.artifact}><div><b>{x.artifact}</b><p>{x.destination}<br/>{x.next}</p></div><span className={`tool-status ${x.status==="ACTIVE"||x.status==="DESIGNED_IN_HOUSE_OS"?"published":x.status.includes("PENDING")?"draft":"in_review"}`}>{x.status.replaceAll("_"," ")}</span></div>)}</section>}
      {priorities.length>0&&<section className={sources.length?"card tool-side":"card tool-full"}><div className="cardhead"><h3>Original priorities</h3><span>intake ranking</span></div>{priorities.map(x=><div className="priority-row" key={x.rank}><b>{String(x.rank).padStart(2,"0")}</b><div><strong>{x.item}</strong><p>{x.houseOs}</p></div><span>{x.status.replaceAll("_"," ")}</span></div>)}</section>}</div>}
  </div>;
}
