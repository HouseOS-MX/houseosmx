"use client";

import ui from "../operations-review.module.css";
import styles from "./handover.module.css";
import {pollVisibleSource} from "@/lib/poll-visible-source";
import {canAccessProductionPath} from "@/config/access/production-route-permissions";
import Link from "next/link";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {existingHandoverAccess,handoverReturn,parseHandoverContext,type HandoverContext} from "@/domain/handover-context";
import {clientSecurityIdentity} from '@/lib/client-security-context';
import PersonalHandover from '@/components/PersonalHandover';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {FormEvent,useCallback,useEffect,useMemo,useRef,useState} from "react";
import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";

type Person={id:string;name:string;primaryFunction:string|null};
type Transfer={previousPersonId?:string;previousPersonName?:string|null;previousOwnerAcceptedAt?:string;nextPersonId:string;nextPersonName:string;reason:string;transferredAt:string;transferredBy:string;acceptedAt?:string;acceptedBy?:string;pending:boolean};
type HandoverRow={requirement:Requirement;canonicalHref:string;control:RequirementLifecycleControl|null;clocks:{createdAt:string;originalDeadline:string|null;currentDeadline:string|null;firstAcknowledgedAt:string|null;firstActionAt:string|null;currentOwnerReceivedAt:string;currentOwnerAcceptedAt:string|null};ownerName:string;transfer:Transfer|null;canAcceptTransfer:boolean};
type HandoverResponse={ok:true;currentPerson:{id:string;name:string}|null;canManage:boolean;people:Person[];operatingMode:"DEVELOPMENT"|"LIVE";readiness:"COMPLETE"|"INCOMPLETE";readinessIssueCount:number;coverage:string;rows:HandoverRow[]};

const priorityClass=(priority:Requirement["priority"])=>priority==="CRITICAL"?"bad":priority==="HIGH"?"warn":"";
const stamp=(value:string|null|undefined)=>{if(!value)return"—";const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return value;return parsed.toLocaleString("en-US",{timeZone:"America/Mexico_City",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});};

export default function HandoverPage(){
 const {user,profile,verification}=useAccessSession();
 const [context,setContext]=useState<HandoverContext|null>(null),[returnContext,setReturnContext]=useState<HandoverContext|null>(null);
 useEffect(()=>{const url=new URL(window.location.href),selected=parseHandoverContext(url.searchParams.get("context"));setContext(selected);const from=url.searchParams.get("from");setReturnContext(from&&["house","front-desk","personal"].includes(from)?from as HandoverContext:null);},[]);
 const allowed=verification==='AUTHENTICATED'&&existingHandoverAccess(profile),key=JSON.stringify([clientSecurityIdentity(user,profile),verification,context]);
 const boundary=useRef({key,generation:0,scope:0}),actionInFlight=useRef(false);if(boundary.current.key!==key){boundary.current={key,generation:boundary.current.generation+1,scope:boundary.current.scope+1};actionInFlight.current=false;}
 const [stored,setStored]=useState<{key:string;generation:number;data:HandoverResponse}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[transferId,setTransferId]=useState<string|null>(null);
 const handoverDraft=useStaffDraft('handover-transfer:'+context);
 const data=allowed&&stored?.key===key&&stored.generation===boundary.current.generation?stored.data:null;
 const load=useCallback(async(signal?:AbortSignal)=>{
  if(!context||context==='personal'||!allowed)return;
  const generation=++boundary.current.generation;
  const current=()=>!signal?.aborted&&boundary.current.key===key&&boundary.current.generation===generation;
  try{
   const response=await fetch(`/api/handover?context=${context}`,{
    cache:"no-store",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60_000)]):undefined
   });
   const body=await response.json();
   if(!current())return;
   if(!response.ok||!body?.ok||body.context!==context||!Array.isArray(body.rows))throw new Error("Handover unavailable. Refresh the saved view.");
   setStored({key,generation,data:body as HandoverResponse});setError("");
  }catch{
   if(current()){setStored(null);setError("Handover unavailable. Refresh the saved view.");}
  }
 },[context,allowed,key]);
 useEffect(()=>{setNotice('');setError('');setTransferId(null);setBusy(false);return()=>{boundary.current.generation++;boundary.current.scope++;};},[key]);
 useEffect(()=>{
  if(!allowed||!context||context==='personal')return;
  return pollVisibleSource(30_000,async signal=>{
   if(!actionInFlight.current)await load(signal);
  });
 },[load,context,allowed]);
 const patch=async(id:string,body:Record<string,unknown>,success:string)=>{if(!allowed||busy||actionInFlight.current||!data?.rows.some(row=>row.requirement.id===id))return;const captured=boundary.current.scope,current=()=>boundary.current.key===key&&boundary.current.scope===captured;actionInFlight.current=true;setBusy(true);setError("");setNotice("");try{const response=await fetch(`/api/requirements/${encodeURIComponent(id)}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(body)}),result=await response.json().catch(()=>null);if(!current())return;if(!response.ok||!result?.ok)throw new Error("Handover action could not be confirmed. Refresh before trying again.");await load();if(!current())return;if(body.type==="REASSIGN")handoverDraft.forget([id+":reason",id+":recipient"]);setTransferId(null);setNotice(success);}catch{if(current())setError("Handover action could not be confirmed. Refresh before trying again.");}finally{if(current()){actionInFlight.current=false;setBusy(false);}}};
 const submitTransfer=async(event:FormEvent<HTMLFormElement>,row:HandoverRow)=>{event.preventDefault();const form=new FormData(event.currentTarget),nextPersonId=String(form.get("nextPersonId")||""),reason=String(form.get("reason")||"").trim();if(!nextPersonId||!reason)return;await patch(row.requirement.id,{type:"REASSIGN",nextPersonId,reason},"Handover requested. The outgoing owner remains accountable until the receiver accepts.");};
 const incoming=useMemo(()=>data?.rows.filter(row=>row.transfer?.pending&&row.transfer.nextPersonId===data.currentPerson?.id)??[],[data]);
 const outgoing=useMemo(()=>data?.rows.filter(row=>row.transfer?.pending&&data.currentPerson?.id&&data.currentPerson.id===row.requirement.assignedPersonId)??[],[data]);
 const mine=useMemo(()=>data?.rows.filter(row=>data.currentPerson?.id&&data.currentPerson.id===row.requirement.assignedPersonId&&!row.transfer?.pending)??[],[data]);
 const others=useMemo(()=>data?.rows.filter(row=>!incoming.includes(row)&&!outgoing.includes(row)&&!mine.includes(row))??[],[data,incoming,outgoing,mine]);
 if(context==='personal')return <PersonalHandover/>;
 const renderRow=(row:HandoverRow)=>{const requirement=row.requirement,pending=row.transfer?.pending,dependencyCount=row.control?.dependencyIds?.length??0;
  const deadline=row.clocks.currentDeadline;
  const uncertain=Boolean(requirement.policy?.deadlineIssue||requirement.policy?.creationIssue);
  const overdue=!uncertain&&deadline&&Date.parse(deadline)<Date.now();
  return <article className={styles.item} key={requirement.id}><div className={styles.title}><div><b>{requirement.observation}</b><div className="eyebrow">{requirement.source} · {requirement.ownerFunction}</div></div><span className={`tag ${priorityClass(requirement.priority)}`}>{requirement.priority}</span></div><p><b>Required outcome</b> · {requirement.requiredOutcome}</p>{context==='house'&&(requirement.policy?.creationIssue||requirement.policy?.deadlineIssue)&&<p className="policy">Timing unconfirmed. Check the original requirement.</p>}<div className={styles.meta}>
    <span>Owner · <b>{row.ownerName}</b></span>
    <span className={overdue?styles.late:undefined}>{overdue?"Overdue":"Due"} · {uncertain?"Unconfirmed":stamp(deadline)}</span>
    <span>{requirement.status.replaceAll("_"," ")}</span>
    <span>Open since {stamp(requirement.createdAt)}</span>
  </div>{row.control?.block&&<p className="policy"><b>BLOCKED:</b> {row.control.block.blocker} · {row.control.block.impact}<br/><b>NEXT:</b> {row.control.block.recommendedNext} · <b>UNBLOCKER:</b> {row.control.block.neededUnblocker}</p>}{dependencyCount>0&&<p className="policy"><b>DEPENDENCIES:</b> {dependencyCount} unresolved Requirement{dependencyCount===1?"":"s"}.</p>}{pending&&row.transfer&&<div className={styles.transfer}><b>Awaiting acceptance</b><br/>{row.transfer.previousPersonName||row.ownerName} remains accountable → {row.transfer.nextPersonName} must explicitly accept.<br/><span>Requested {stamp(row.transfer.transferredAt)} by {row.transfer.transferredBy} · {row.transfer.reason}</span></div>}<div className={ui.toolbar}><Link className="btn" href={row.canonicalHref}>Open requirement</Link>{row.canAcceptTransfer&&<button className="btn primary" type="button" disabled={busy} onClick={()=>void patch(requirement.id,{type:"ACCEPT_TRANSFER",note:"Accepted from Handover"},"Ownership accepted. The same Requirement continues with its original clocks and history.")}>{busy?"Saving…":"Accept ownership"}</button>}{data?.canManage&&!pending&&<div className="actions"><button className="btn" type="button" disabled={busy} onClick={()=>setTransferId(transferId===requirement.id?null:requirement.id)}>Transfer ownership</button></div>}</div>{data?.canManage&&transferId===requirement.id&&<form onSubmit={event=>void submitTransfer(event, row)} style={{marginTop:12,display:"grid",gap:8}}>{handoverDraft.error&&<p role="status">{handoverDraft.error}</p>}<label>Incoming owner<select name="nextPersonId" required value={handoverDraft.fields[requirement.id+":recipient"]??""} onChange={event=>handoverDraft.change(requirement.id+":recipient",event.target.value)}><option value="" disabled>Select person</option>{data.people.filter(person=>person.id!==requirement.assignedPersonId).map(person=><option key={person.id} value={person.id}>{person.name}{person.primaryFunction?` · ${person.primaryFunction}`:""}</option>)}</select></label><label>Why is this Requirement changing hands?<textarea name="reason" value={handoverDraft.fields[requirement.id+":reason"]??""} onChange={event=>handoverDraft.change(requirement.id+":reason",event.target.value)} rows={3} required placeholder="Record the continuity reason and what the incoming owner must understand."/></label><div className="actions"><button className="btn" type="button" onClick={()=>setTransferId(null)}>Cancel</button><button className="btn primary" type="submit" disabled={busy}>{busy?"Saving…":"Request handover"}</button></div></form>}</article>;};
 const group=(id:string,title:string,rows:HandoverRow[],help:string,empty:string)=>(
  <section id={id} className={ui.panel}>
   <div className="cardhead"><h3>{title}</h3><span>{rows.length}</span></div>
   {rows.length?<><p className={ui.hint}>{help}</p>{rows.map(renderRow)}</>:<p>{empty}</p>}
  </section>
 );
 const teamLabel=context==="front-desk"?"Front Desk continuity":"House carry-forward";
 return <div className={ui.page}>
   <header className={ui.header}>
     <div><div className="eyebrow">Shift change · Mexico City time</div>
       <h1>{context==="front-desk"?"Front Desk handover":"Handover"}</h1>
     </div>
     <div className={ui.toolbar}>
       {returnContext&&profile&&hasPermission(profile,handoverReturn[returnContext].permission)&&<Link className="btn" href={handoverReturn[returnContext].href}>← {handoverReturn[returnContext].label}</Link>}
       <Link className="btn" href="/operations/briefing">Open Daily Brief</Link>
       {canAccessProductionPath(profile,"/operations/automation")&&<Link className="btn" href="/operations/automation">Open Deeper House</Link>}
     </div>
   </header>
   {data&&<nav aria-label="Handover queues" className={ui.summary}>
     {data.currentPerson&&<>
       <div><a href="#incoming"><b>{incoming.length}</b><span>Incoming ↓</span></a></div>
       <div><a href="#mine"><b>{mine.length}</b><span>My responsibilities ↓</span></a></div>
       <div><a href="#pending"><b>{outgoing.length}</b><span>Pending transfers ↓</span></a></div>
     </>}
     <div><a href="#team"><b>{others.length}</b><span>{teamLabel} ↓</span></a></div>
   </nav>}
   {context==='house'?<section className={ui.notice} aria-label="Handover coverage"><p className={styles.coverage} role={error||data?.readiness==='INCOMPLETE'?'alert':'status'}>{!data?error?'Handover unavailable · no empty result is inferred.':'Reading saved handover coverage.':data.readiness==='INCOMPLETE'?'Coverage incomplete · available handoff work is shown.':'Current saved handoff work.'}</p><details><summary>Coverage and continuity details</summary><p className="policy">{data?.coverage||"Handover coverage has not been established. Do not treat an empty view as confirmation that no work remains."}</p>{data?.readiness==='INCOMPLETE'&&<p className="policy">Source coverage or policies remain incomplete. Some work may be missing. Open each requirement for source details.</p>}{data?.operatingMode==='DEVELOPMENT'&&<p className={styles.coverage}>DEVELOPMENT MODE. Handover state is operationally visible, but development observations are not staff-performance findings.</p>}</details></section>:<section className={ui.notice} aria-label="Handover coverage"><p>{data?.coverage||"Handover coverage has not been established. Do not treat an empty view as confirmation that no work remains."}</p>{data?.readiness==="INCOMPLETE"&&<p role="alert"><b>INCOMPLETE COVERAGE.</b> Source coverage or policies remain incomplete. Some work may be missing. Open each requirement for source details.</p>}</section>}{context!=='house'&&data?.operatingMode==="DEVELOPMENT"&&<div className={ui.notice}><p className="policy"><b>DEVELOPMENT MODE.</b> Handover state is operationally visible, but development observations are not staff-performance findings.</p></div>}
   {notice&&<div className={ui.notice} role="status">{notice}</div>}
   {error&&<div className={ui.notice} role="alert">{error}</div>}
   {data&&<>
     {data.currentPerson?<>
       {group("incoming","Incoming",incoming,"Accept ownership only when you are ready to take over.","No incoming transfers listed.")}
       {group("mine","My responsibilities",mine,"Open a requirement to see its evidence and history.","No other work assigned to you in this view.")}
       {group("pending","Pending transfers",outgoing,"You remain responsible until the recipient accepts.","No outgoing transfers listed.")}
     </>:<p role="status">No staff profile is linked to this account. Personal counts are unavailable.</p>}
     <section id="team" className={ui.panel}>
       <div className="cardhead"><h3>{teamLabel}</h3><span>{`${others.length} RETAINED REQUIREMENTS`}</span></div>
       {others.length?others.map(renderRow):<p>No other work listed in this view.</p>}
     </section>
   </>}
   <details className={ui.reference}><summary>Continuity rule</summary>
     <p>Ownership changes only after acceptance. The same requirement keeps its ID, original creation time, deadline, acknowledgement, actions, blockers, dependencies and evidence.</p>
   </details>
 </div>;
}
