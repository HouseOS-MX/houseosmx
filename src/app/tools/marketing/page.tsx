"use client";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {MarketingStage} from "@/domain/tools";

const stages:MarketingStage[]=["BRIEF","CREATIVE","APPROVED","SCHEDULED","PUBLISHED","CAPTURED","RESULTS"];
const groups=[
  {title:"Plan",stages:["BRIEF","CREATIVE"] as MarketingStage[]},
  {title:"Approve + schedule",stages:["APPROVED","SCHEDULED"] as MarketingStage[]},
  {title:"Publish + capture",stages:["PUBLISHED","CAPTURED"] as MarketingStage[]},
  {title:"Results",stages:["RESULTS"] as MarketingStage[]},
];
export default function MarketingTool(){
 const {state,generateMarketingForEvent,setMarketingStage,setMarketingPromiseStatus}=useToolsRuntime();
 const upcoming=state.calendarEvents.filter(e=>(e.type==="EVENT"||e.type==="ACTIVITY")&&e.status==="PUBLISHED");
 const noPlan=upcoming.filter(e=>!state.marketingItems.some(m=>m.eventId===e.id));
 return <div className="page tools-page"><PageHeader eyebrow="Tools / 04" title="Marketing Workspace" right={<>campaign work ← real house activity → operational readiness<br/>marketing creates demand · House OS protects the promise</>}/><ToolsNav/>
  <div className="tool-grid">
    <section className="card tool-full"><div className="cardhead"><h3>Content + campaign opportunities</h3><span>generated from House Calendar</span></div><div className="calendar-list">{upcoming.map(e=><div className="calendar-row" key={e.id}><div className="calendar-date"><b>{e.date.slice(5)}</b><br/>{e.start}</div><div><b>{e.title}</b><p>{e.location} · owner {e.owner}{e.promise?` · promise: ${e.promise}`:""}</p><div className="tag-row"><span className="mini-tag">brief</span><span className="mini-tag">promotion</span><span className="mini-tag">capture</span><span className="mini-tag">results</span></div></div><div><span className="tool-status published">calendar</span></div><div>{!state.marketingItems.some(m=>m.eventId===e.id)?<button className="btn primary" onClick={()=>generateMarketingForEvent(e.id)}>Generate plan</button>:<span className="mini-tag green">plan exists</span>}</div></div>)}</div></section>
    <section className="card tool-full"><div className="cardhead"><h3>Marketing flow</h3><span>BRIEF → CREATIVE → APPROVED → SCHEDULED → PUBLISHED → CAPTURED → RESULTS</span></div><div className="kanban">{groups.map(group=><div className="kanban-col" key={group.title}><h4>{group.title}</h4>{state.marketingItems.filter(m=>group.stages.includes(m.stage)).map(m=>{const event=state.calendarEvents.find(e=>e.id===m.eventId);return <div className="kanban-card" key={m.id}><b>{m.title}</b><p>{m.deliverable}<br/>{m.channel} · due {m.due}{event?` · ${event.date}`:""}</p>{m.operationalPromise&&<div className="promise-box"><b>Operational promise</b><br/>{m.operationalPromise}<div className="buttonrow" style={{marginTop:6}}>{m.promiseStatus==="PENDING"?<><button className="btn" onClick={()=>setMarketingPromiseStatus(m.id,"REJECTED")}>Reject</button><button className="btn primary" onClick={()=>setMarketingPromiseStatus(m.id,"ACCEPTED")}>Operations accepts</button></>:<span className={`mini-tag ${m.promiseStatus==="ACCEPTED"?"green":"orange"}`}>{m.promiseStatus}</span>}</div></div>}<select value={m.stage} onChange={e=>setMarketingStage(m.id,e.target.value as MarketingStage)}>{stages.map(s=><option key={s}>{s}</option>)}</select></div>})}</div>)}</div></section>
    <section className="card tool-half"><div className="cardhead"><h3>Promise control</h3><span>marketing ↔ operations</span></div><div className="rule"><strong>DO NOT PUBLISH AN UNACCEPTED OPERATING PROMISE.</strong><br/><br/>If a campaign promises a free drink, special access, a schedule, an amenity or another operational outcome, the responsible operating owner should accept the promise before publication. Accepted promises become preparation work.</div></section>
    <section className="card tool-half"><div className="cardhead"><h3>Current marketing state</h3><span>shared objects</span></div><div className="report-kpis"><div className="report-kpi"><b>{state.marketingItems.filter(m=>m.stage==="BRIEF"||m.stage==="CREATIVE").length}</b><span>planning</span></div><div className="report-kpi"><b>{state.marketingItems.filter(m=>m.promiseStatus==="PENDING").length}</b><span>promises pending</span></div><div className="report-kpi"><b>{state.marketingItems.filter(m=>m.stage==="PUBLISHED").length}</b><span>published</span></div><div className="report-kpi"><b>{noPlan.length}</b><span>events without plan</span></div></div></section>
  </div>
 </div>;
}
