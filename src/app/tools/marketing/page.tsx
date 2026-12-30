"use client";
import {useState} from "react";
import {PlanningLinks,goToPlanningSection} from "@/components/PlanningLinks";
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
 const planned=new Set(state.marketingItems.map(m=>m.eventId));
 const noPlan=upcoming.filter(e=>!planned.has(e.id));
 const [search,setSearch]=useState("");
 const [planId,setPlanId]=useState("");
 const needle=search.trim().toLowerCase();
 const matches=(value:string)=>!needle||value.toLowerCase().includes(needle);

 const events=new Map(state.calendarEvents.map(e=>[e.id,e]));
 const campaigns=state.marketingItems.filter(m=>{
   const event=m.eventId?events.get(m.eventId):undefined;
   return (!planId||planId===m.eventId)&&matches([m.title,m.channel,m.deliverable,m.due,event?.title,event?.date,event?.location,event?.owner].join(" "));
 });
 const opportunities=upcoming.filter(e=>(!planId||planId===e.id)&&matches([e.title,e.date,e.owner,e.location].join(" ")));
 const firstMissing=opportunities.find(e=>!planned.has(e.id));
 const pending=state.marketingItems.filter(m=>m.promiseStatus==="PENDING");
 return <div className="page tools-page planning-tools"><PageHeader eyebrow="Tools / 04" title="Marketing Workspace" right={<>Campaigns and operational promises</>}/><ToolsNav/>
  <div className="tool-grid">
    <section className="card tool-full" id="marketing-start" tabIndex={-1}>
      <div className="cardhead"><h3>Current marketing state</h3><span>All campaigns</span></div>
      <div className="report-kpis">
        {[[noPlan.length,"Events without plan"],[pending.length,"Promises pending"],[state.marketingItems.filter(m=>m.stage==="BRIEF"||m.stage==="CREATIVE").length,"Planning"],[state.marketingItems.filter(m=>m.stage==="PUBLISHED").length,"Published"]].map(([count,label])=>
          <div className="report-kpi" key={label}><b>{count}</b><span>{label}</span></div>)}
      </div>
      <div className="planning-find">
        <input type="search" value={search} onChange={e=>{setPlanId("");setSearch(e.target.value);}} aria-label="Search campaigns and calendar" placeholder="Search campaigns and calendar"/>
        <PlanningLinks label="Marketing shortcuts" links={[[ "campaigns","Marketing flow" ],["opportunities","Calendar and plans"],...(firstMissing?[["missing-plan","First missing plan"] as const]:[]),...groups.map((group,i)=>["stage-"+i,group.title] as const)]}/>
      </div>
      {(needle||planId)&&<p role="status">{planId&&<>Plan for {events.get(planId)?.title} · </>}{campaigns.length} campaign {campaigns.length===1?"item":"items"} · {opportunities.length} calendar {opportunities.length===1?"entry":"entries"} <button type="button" className="btn" onClick={()=>{setSearch("");setPlanId("");}}>Show all</button></p>}
    </section>
    <section className="card tool-full" id="campaigns" tabIndex={-1}>
      <div className="cardhead"><h3>Marketing flow</h3><span>{campaigns.length} {campaigns.length===1?"item":"items"}</span></div>
      <p className="planning-note"><strong>Promise control</strong> · Operations must accept guest promises before publication. Accepted promises become preparation work.</p>
      <div className="kanban">{groups.map((group,i)=>{
        const items=campaigns.filter(m=>group.stages.includes(m.stage));
        return <div className="kanban-col" id={"stage-"+i} tabIndex={-1} key={group.title}>
          <h4>{group.title} · {items.length}</h4>
          {!items.length&&<p className="policy">{needle?"No matches":"No items"}</p>}
          {items.map(m=>{
            const event=m.eventId?events.get(m.eventId):undefined;
            return <div className="kanban-card" key={m.id}>
              <b>{m.title}</b><p>{m.deliverable}<br/>{m.channel} · due {m.due}{event?` · ${event.date}`:""}</p>
              {m.operationalPromise&&<div className="promise-box"><b>Operational promise</b>{m.operationalPromise}
                <div className="buttonrow" style={{marginTop:6}}>{m.promiseStatus==="PENDING"?<>
                  <button className="btn" onClick={()=>setMarketingPromiseStatus(m.id,"REJECTED")}>Reject</button>
                  <button className="btn primary" onClick={()=>setMarketingPromiseStatus(m.id,"ACCEPTED")}>Operations accepts</button>
                </>:<span className={`mini-tag ${m.promiseStatus==="ACCEPTED"?"green":"orange"}`}>{m.promiseStatus}</span>}</div>
              </div>}
              <select aria-label={"Stage for "+m.title} value={m.stage} onChange={e=>setMarketingStage(m.id,e.target.value as MarketingStage)}>{stages.map(s=><option key={s}>{s}</option>)}</select>
            </div>;
          })}
        </div>;
      })}</div>
    </section>
    <section className="card tool-full" id="opportunities" tabIndex={-1}>
      <div className="cardhead"><h3>Content + campaign opportunities</h3><span>Published events and activities</span></div>
      {!opportunities.length&&<p>{needle?"No matches":"No published events or activities to show."}</p>}
      <div className="calendar-list">{opportunities.map(e=>
        <div className="calendar-row" key={e.id} id={firstMissing===e?"missing-plan":undefined} tabIndex={-1}>
          <div className="calendar-date"><b>{e.date}</b><br/>{e.start}</div>
          <div><b>{e.title}</b><p>{e.location} · owner {e.owner}{e.promise?` · promise: ${e.promise}`:""}</p></div>
          <div><span className="tool-status published">calendar</span></div>
          <div>{!planned.has(e.id)?<button className="btn primary" onClick={()=>generateMarketingForEvent(e.id)}>Generate plan</button>:<button type="button" className="btn" onClick={()=>{setPlanId(e.id);setSearch("");goToPlanningSection("marketing-start");}}>View plan</button>}</div>
        </div>
      )}</div>
      <PlanningLinks label="Back to marketing" links={[["marketing-start","↑ Back to marketing"]]}/>
    </section>
  </div>
 </div>;
}
