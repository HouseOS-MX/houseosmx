"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {useHouseRuntime} from "./HouseRuntime";
import {useAccessSession} from "./AccessGate";
import {canAccessProductionPath} from "@/config/access/production-route-permissions";
import {ControlQueuePanel} from "./ControlQueuePanel";
import {ApprovalQueuePanel} from "./ApprovalQueuePanel";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import type {OperationalException,TaskInstance} from "@/domain/types";
import styles from "./ManagementActions.module.css";

const functionOrder=["Front Desk","Cleaning","Bar","Night","Maintenance","Activities","Management"] as const;
const roleToFunction:Record<string,string>={RECEPTION:"Front Desk",RECEPTION_MANAGER:"Front Desk",CLEANING:"Cleaning",CLEANING_MANAGER:"Cleaning",BARTENDER:"Bar",BAR_MANAGER:"Bar",NIGHT_GUARD:"Night",MAINTENANCE:"Maintenance",VOLUNTEER:"Activities",VOLUNTEER_MANAGER:"Activities",MANAGER:"Management",OWNER:"Management"};
const taskFunction=(task:TaskInstance)=>task.function||roleToFunction[task.role]||"Other";
const percent=(value:number,total:number)=>total?Math.round(value/total*100):0;
const severityRank:Record<OperationalException["severity"],number>={CRITICAL:4,HIGH:3,MEDIUM:2,LOW:1};

export function ManagementActions(){
 const {profile}=useAccessSession();
 const {state,sync}=useHouseRuntime();
 const [expanded,setExpanded]=useState(false);
 const section=useRef<HTMLDetailsElement>(null);
 const synced=sync.status==="SYNCED";
 const exceptions=state.exceptions.filter(x=>x.status!=="RESOLVED").sort((a,b)=>severityRank[b.severity]-severityRank[a.severity]);
 const todayTasks=state.tasks.filter(t=>t.scheduledDate===state.operatingDate);
 const departments=[...new Set([...functionOrder,...todayTasks.map(taskFunction)])];
 const done=todayTasks.filter(t=>t.status==="VERIFIED").length;
 const recent=state.auditTrail.filter(t=>t.type==="EXCEPTION");
 const hasOperations=canAccessProductionPath(profile,"/operations/automation");
 useEffect(()=>{
  const reveal=()=>{
   const hash=window.location.hash;
   if(hash==="#department-progress"||hash==="#exceptions"){
    if(section.current)section.current.open=true;
    document.getElementById(hash.slice(1))?.scrollIntoView();
   }
  };
  reveal();window.addEventListener("hashchange",reveal);
  return ()=>window.removeEventListener("hashchange",reveal);
 },[]);
 return <div className={styles.group}>
  <ApprovalQueuePanel/>
  <details className={styles.panel} ref={section} id="department-progress">
   <summary>Department progress &amp; exceptions · {synced?exceptions.length+" open exceptions":"Unconfirmed"}</summary>
   <div id="exceptions" className={styles.item}>
    <h3>Recorded exceptions and decisions</h3>
    {!synced&&<p role="status">House records are unconfirmed · {sync.status}</p>}
    {exceptions.map(x=><div key={x.id} className={styles.item}>
     <div className={styles.line}><strong>{x.title}</strong><b>{x.severity.toLowerCase()}</b></div>
     <p>{x.detail}</p>{x.decision&&<p><b>Decision needed</b> · {x.decision}</p>}
     <p>{x.owner} · {x.deadline} · {x.outcome}</p>
    </div>)}
    {synced&&!exceptions.length&&<p>No open exceptions.</p>}
    <h3>Exception notes</h3>
    {recent.slice(0,5).map(x=><p key={x.id}>{x.time} · {x.record}</p>)}
    {recent.length>5&&<details><summary>Earlier exception notes ({recent.length-5})</summary>{recent.slice(5).map(x=><p key={x.id}>{x.time} · {x.record}</p>)}</details>}
    {!recent.length&&synced&&<p>No saved exception notes.</p>}
   </div>
   <div className={styles.item}>
    <h3>Scheduled work · {state.operatingDate}</h3>
    <p>{synced&&todayTasks.length?done+" of "+todayTasks.length+" verified · "+percent(done,todayTasks.length)+"%":synced?"No scheduled tasks for this day.":NOT_AVAILABLE_YET}</p>
    {departments.map(name=>{
     const tasks=todayTasks.filter(t=>taskFunction(t)===name);
     const count=(s:string)=>tasks.filter(t=>t.status===s).length;
     return tasks.length?<p key={name}><b>{name} · {count("VERIFIED")}/{tasks.length} verified</b> · {count("IN_PROGRESS")} active · {count("SUBMITTED")} awaiting verification · {count("REJECTED")} rejected</p>:null;
    })}
    {canAccessProductionPath(profile,"/operations/house-manager")&&<Link href="/operations/house-manager" prefetch={false}>House Manager checklist →</Link>}
   </div>
   <details><summary>Recent house activity</summary>
    {state.auditTrail.slice(0,7).map(x=><p key={x.id}>{x.time} · {x.type.replaceAll("_"," ")} · {x.record}</p>)}
    {canAccessProductionPath(profile,"/operations/audit")&&<Link href="/operations/audit" prefetch={false}>Audit trail →</Link>}
   </details>
  </details>
  {hasOperations&&<details className={styles.panel} onToggle={e=>setExpanded(e.currentTarget.open)}>
   <summary>Escalations &amp; requirement details</summary>
   {expanded&&<ControlQueuePanel/>}
  </details>}
 </div>;
}
