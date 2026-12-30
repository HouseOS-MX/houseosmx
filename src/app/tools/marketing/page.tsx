"use client";
import {Suspense,useState} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {marketingArchived,marketingCapture,marketingComplete,marketingNeedsDecision,marketingOwnerId,marketingStageAllowed} from "@/domain/marketing-work";
import styles from "./task.module.css";
import {PlanningLinks,goToPlanningSection} from "@/components/PlanningLinks";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {MarketingStage,MarketingItem} from "@/domain/tools";

const stages:MarketingStage[]=["BRIEF","CREATIVE","APPROVED","SCHEDULED","PUBLISHED","CAPTURED","RESULTS"];
const groups=[
  {title:"Plan",stages:["BRIEF","CREATIVE"] as MarketingStage[]},
  {title:"Approve + schedule",stages:["APPROVED","SCHEDULED"] as MarketingStage[]},
  {title:"Publish + capture",stages:["PUBLISHED","CAPTURED"] as MarketingStage[]},
  {title:"Results",stages:["RESULTS"] as MarketingStage[]},
];
export default function MarketingTool(){
 return <Suspense fallback={<p role="status">Loading Marketing…</p>}><MarketingWorkspace/></Suspense>;
}
function MarketingWorkspace(){
 const query=useSearchParams();
 const taskIds=query?.getAll("task")??[];
 const {state,sync,generateMarketingForEvent,setMarketingStage,setMarketingPromiseStatus}=useToolsRuntime();
 const [confirm,setConfirm]=useState<MarketingItem|null>(null);
 const [saving,setSaving]=useState("");
 const [feedback,setFeedback]=useState<{id:string;error?:boolean;text:string}|null>(null);
 const upcoming=state.calendarEvents.filter(e=>(e.type==="EVENT"||e.type==="ACTIVITY")&&e.status==="PUBLISHED");
 const planned=new Set(state.marketingItems.map(m=>m.eventId));
 const noPlan=upcoming.filter(e=>!planned.has(e.id));
 const [search,setSearch]=useState("");
 const [planId,setPlanId]=useState("");
 const needle=search.trim().toLowerCase();
 const matches=(value:string)=>!needle||value.toLowerCase().includes(needle);

 const events=new Map(state.calendarEvents.map(e=>[e.id,e]));
 const people=new Map(state.people?.map(person=>[person.id,person.name]));
 function owner(m:MarketingItem){
   const id=marketingOwnerId(m,m.eventId?events.get(m.eventId):null);
   const name=id?people.get(id):undefined;
   return name?name+" · "+m.owner:m.owner||"Unassigned";
 }
 const campaigns=state.marketingItems.filter(m=>{
   const event=m.eventId?events.get(m.eventId):undefined;
   return (!planId||planId===m.eventId)&&matches([m.title,m.channel,m.deliverable,m.due,owner(m),event?.title,event?.date,event?.location,event?.owner].join(" "));
 });
 const opportunities=upcoming.filter(e=>(!planId||planId===e.id)&&matches([e.title,e.date,e.owner,e.location].join(" ")));
 const firstMissing=opportunities.find(e=>!planned.has(e.id));
 const pending=state.marketingItems.filter(m=>m.promiseStatus==="PENDING");
 async function save(m:MarketingItem,action:()=>Promise<void>,message:string){
   setConfirm(null);setSaving(m.id);setFeedback(null);
   try{
     await action();
     setFeedback({id:m.id,text:message});
   }catch(error){
     setFeedback({id:m.id,error:true,text:error instanceof Error?error.message:"Save unconfirmed. Refresh and check this task."});
   }finally{setSaving("");}
 }
 function card(m:MarketingItem){
   const event=m.eventId?events.get(m.eventId):undefined;
   const archived=marketingArchived(m,event);
   const blocked=marketingNeedsDecision(m);
   const complete=marketingComplete(m);
   const disabled=archived||!!saving||!!sync&&sync.status!=="SYNCED";
   const finish=marketingCapture(m)?"CAPTURED":"RESULTS";
   const changeStage=(stage:MarketingStage)=>save(m,()=>setMarketingStage(m.id,stage),marketingComplete({...m,stage})?"Task completed · "+stage:"Stage saved · "+stage);
   const decision=(value:"ACCEPTED"|"REJECTED")=>save(m,()=>setMarketingPromiseStatus(m.id,value),"Promise decision saved · "+value);
   return <article className={styles.task+" "+(taskIds.length?"card "+styles.focus:"kanban-card")} key={m.id}>
     <h3>{m.title}</h3>
     <p><strong>Owner</strong> · {owner(m)}</p>
     <p>{event?.date&&event.date+" · "}{m.channel} · due {m.due}</p>
     <p><strong>Deliverable</strong><br/>{m.deliverable||m.title}</p>
     {(m.operationalPromise||blocked)&&<div className={styles.notice}>
       <strong>Operational promise · {m.promiseStatus}</strong><p>{m.operationalPromise||"Promise details unavailable"}</p>
       {blocked&&<p>Operations must accept the promise before publication or completion.</p>}
       {!archived&&m.promiseStatus==="PENDING"&&m.operationalPromise?.trim()&&<div className="buttonrow">
         <button className="btn" disabled={disabled} onClick={()=>decision("REJECTED")}>Reject</button>
         <button className="btn primary" disabled={disabled} onClick={()=>decision("ACCEPTED")}>Operations accepts</button>
       </div>}
     </div>}
     {archived?<p>Archived · {m.stage}</p>:<>
       {complete?<p className={styles.done}>Completed · {m.stage}</p>:!blocked&&<>
         {confirm===m?<div className={styles.notice}>
           <p>{marketingCapture(m)?"Have you captured all the requested content?":"Have you delivered this work and recorded the results?"}</p>
           <div className="buttonrow">
             <button className="btn primary" disabled={disabled} onClick={()=>changeStage(finish)}>Confirm completion</button>
             <button className="btn" onClick={()=>setConfirm(null)}>Cancel</button>
           </div>
         </div>:<button className="btn primary" disabled={disabled} onClick={()=>setConfirm(m)}>Complete task</button>}
       </>}
       <label>Stage<select aria-label={"Stage for "+m.title} disabled={disabled} value={m.stage} onChange={e=>changeStage(e.target.value as MarketingStage)}>
         {stages.map(stage=><option key={stage} disabled={!marketingStageAllowed(m,stage)}>{stage}</option>)}
       </select></label>
     </>}
     {saving===m.id&&<p role="status">Saving…</p>}
     {feedback?.id===m.id&&<p role={feedback.error?"alert":"status"} className={feedback.error?styles.problem:styles.done}>{feedback.text}</p>}
   </article>;
 }
 const syncNote=sync?.message&&<p role="status">{sync.message}</p>;
 if(taskIds.length){
   const selected=state.marketingItems.filter(m=>taskIds.length===1&&!!taskIds[0]&&m.id===taskIds[0]);
   return <div className="page tools-page planning-tools">
     <PageHeader eyebrow="Marketing" title="Marketing task" right={<Link className="btn" href="/tools/marketing">All campaigns</Link>}/>
     {syncNote}
     {sync?.status==="LOADING"?<p role="status">Loading task…</p>:selected.length===1?card(selected[0]):<p role="alert">This task could not be identified. Refresh Handover and open it again.</p>}
     <Link href="/operations/staff-overview/handover">Your handover</Link>
   </div>;
 }
 return <div className="page tools-page planning-tools"><PageHeader eyebrow="Tools / 04" title="Marketing Workspace" right={<>Campaigns and operational promises</>}/><ToolsNav/>{syncNote}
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
          {items.map(card)}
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
