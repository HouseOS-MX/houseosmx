"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import {useAccessSession} from "@/components/AccessGate";
import {pollVisibleSource} from "@/lib/poll-visible-source";
import type {getDeeperHouseReadModel} from "@/server/deeper-house";
import styles from "./automation.module.css";

type Model=Awaited<ReturnType<typeof getDeeperHouseReadModel>>;
type Requirement=Model["requirements"][number];
type Change=Model["changes"][number];
type RevenueModel={ok:true;status:string;asOf:string;policy:null|{standardTitle:string;standardVersion:number};upgradeOpportunities:Array<{date:string;occupancyPct:number;fromTier:number;toTier:number;reopenBeds:number;eligibleReservations:Array<{reservationID:string}>}>;eventCheckpoints:Array<{eventId:string;title:string;date:string;daysUntil:number;cumulativeReleaseTargetPct:number;priceIncreasePct:number}>;warnings:string[]};
const readable=(value:string)=>value.replaceAll("_"," ");
const time=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?value:date.toLocaleString("en-US",{timeZone:"America/Mexico_City",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})};
const requirementHref=(id:string)=>"/operations/requirements/"+encodeURIComponent(id);

function useVisibleRead<T>(url:string,interval:number,enabled:boolean){
 const [saved,setSaved]=useState<T|null>(null),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!enabled)return;
  return pollVisibleSource(interval,async signal=>{
   try{
    const response=await fetch(url,{cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(60_000)])});
    if(signal.aborted)return;
    if(response.status===401||response.status===403){setSaved(null);throw Error("Access to these records could not be verified.");}
    const data=await response.json();
    if(signal.aborted)return;
    if(!response.ok||data?.ok!==true)throw Error(data?.error||"This source is unavailable.");
    setSaved(data as T);setError("");
   }catch(e){if(!signal.aborted)setError(e instanceof Error?e.message:"This source is unavailable.");}
  });
 },[url,interval,retry,enabled]);
 return {saved,error,retry:()=>setRetry(n=>n+1)};
}

function RequirementRow({item}:{item:Requirement}){
 const due=item.deadline&&item.deadline!=="Not configured"?time(item.deadline):"Not configured";
 return <Link prefetch={false} href={requirementHref(item.requirementId)} className={styles.work} aria-label={`Open Requirement ${item.observation}`}>
  <div className={styles.workHeading}><b>{item.requiredOutcome}</b><small>{readable(item.status)}</small></div>
  {item.observation!==item.requiredOutcome&&<span>{item.observation}</span>}
  <div className={styles.meta}><span>Owner <b>{item.owner||"Unassigned"}</b></span><span>Due <b>{due}</b></span><span>{readable(item.priority)} priority</span><span>Evidence &amp; history →</span></div>
 </Link>;
}

function ChangeRow({change}:{change:Change}){
 const content=<><time dateTime={change.occurredAt}>{time(change.occurredAt)}</time><div><b>{change.title}</b><span>{change.detail}</span></div></>;
 return change.href?<Link className={styles.change} prefetch={false} href={change.href}>{content}</Link>:<div className={styles.change}>{content}</div>;
}

function GuestVerification({guest,complete}:{guest:Model["guestConsequenceVerification"];complete:boolean}){
 const [filter,setFilter]=useState("ALL");
 const qualifies=(value:number)=>value||complete?String(value):"Unconfirmed";
 const items=guest.items.filter(item=>filter==="ALL"||filter===item.kind||filter==="UNASSIGNED"&&!item.ownerPersonId||
  filter==="OVERDUE"&&Boolean(item.deadline&&Date.parse(item.deadline)<Date.now())||filter==="OWNER:"+item.ownerName);
 const owners=[...new Set(guest.items.filter(item=>item.ownerPersonId).map(item=>item.ownerName))].sort();
 return <details className={styles.panel}><summary>Guest consequence verification <small>{qualifies(guest.counts.verificationRequired)}{guest.counts.verificationRequired||complete?" awaiting verification":""}</small></summary>
  <div className={styles.body}>
   <p>Verify the recorded guest, payment and inventory outcomes even after the source case clears.</p>
   <label>Show <select value={filter} onChange={event=>setFilter(event.target.value)}><option value="ALL">All verification work</option><option value="UNASSIGNED">Unassigned</option><option value="OVERDUE">Overdue</option><option value="NO_SHOW">No-show</option><option value="LATE_CHECKOUT">Late checkout</option>{owners.map(name=><option key={name} value={"OWNER:"+name}>{name}</option>)}</select></label>
   <p>{qualifies(guest.counts.unassigned)} unassigned · {qualifies(guest.counts.genuinelyOpen)} still open at source · {qualifies(guest.counts.ambiguous)} uncertain at source</p>
   {guest.counts.verificationRequired>guest.items.length&&<p>Filters apply to the {guest.items.length} displayed verification records.</p>}
   {items.map(item=><Link className={styles.work} prefetch={false} href={requirementHref(item.requirementId)} key={item.requirementId}>
    <b>{item.guest}{item.reservationID?" · "+item.reservationID:""}</b><span>{readable(item.kind)} · {item.ownerName} · {item.deadline?"Due "+time(item.deadline):"No deadline configured"}</span>
    <ul>{item.consequences.map(row=><li key={row.id}>{row.label}: {readable(row.state)} · {row.value}</li>)}</ul>
    <small>{item.missingCount} missing · {item.evidenceCount} evidence records · Open checklist and evidence →</small>
   </Link>)}
   {!items.length&&<p role="status">{complete?"No displayed verification records match this filter.":"Current verification work is unconfirmed for this filter."}</p>}
  </div></details>;
}

function Revenue({enabled}:{enabled:boolean}){
 const {saved:revenue,error,retry}=useVisibleRead<RevenueModel>("/api/revenue/opportunities",300_000,enabled);
 return <div className={styles.body}>
  {error&&<p role="status">{revenue?"The last scan is shown. ":""}Revenue scan unavailable. <button onClick={retry}>Retry revenue scan</button></p>}
  {!revenue&&!error&&<p role="status">Reading revenue opportunities…</p>}
  {revenue&&<><p>{revenue.policy?`${revenue.policy.standardTitle} · v${revenue.policy.standardVersion} · `:""}{readable(revenue.status)} · {time(revenue.asOf)}</p>
   {revenue.warnings.map((warning,index)=><p key={index}>{warning}</p>)}
   {revenue.upgradeOpportunities.length+revenue.eventCheckpoints.length>0&&<p>These are pricing recommendations. Actual changes require confirmation in Cloudbeds.</p>}
   {revenue.upgradeOpportunities.slice(0,8).map(item=><Link key={item.date+"-"+item.fromTier+"-"+item.toTier} prefetch={false} className={styles.work} href="/operations/money"><b>{item.date} · {item.fromTier}-bed dorm at {item.occupancyPct}% occupancy</b><span>{item.fromTier}→{item.toTier} · {item.reopenBeds} beds could reopen · {item.eligibleReservations.length} eligible bookings</span></Link>)}
   {revenue.eventCheckpoints.slice(0,6).map(item=><Link key={item.eventId} prefetch={false} className={styles.work} href="/operations/money"><b>{item.title} · {item.date}</b><span>T−{item.daysUntil} · {item.cumulativeReleaseTargetPct}% release target{item.priceIncreasePct?` · +${item.priceIncreasePct}% price checkpoint`:""}</span></Link>)}
   {revenue.status==="LIVE"&&!revenue.upgradeOpportunities.length&&!revenue.eventCheckpoints.length&&<p>No current opportunities or event checkpoints in this scan.</p>}
   {revenue.status==="PARTIAL"&&<p>This scan has incomplete source coverage.</p>}
  </>}
 </div>;
}

export default function AutomationPage(){
 const {verification}=useAccessSession();
 const enabled=verification==="AUTHENTICATED";
 const {saved:model,error,retry}=useVisibleRead<Model>("/api/deeper-house",60_000,enabled);
 const [revenueOpen,setRevenueOpen]=useState(false);
 const complete=Boolean(model?.currentRelevance?.status==="ESTABLISHED"&&model.currentRelevance.uncertain===0);
 const metric=(value:number|undefined)=>value!==undefined&&(value>0||complete)?String(value):"—";
 const work=model?.requirements??[],actionable=work.filter(item=>item.actionableNow!==false),other=work.filter(item=>item.actionableNow===false);
 return <div className={styles.page}>
  <header className={styles.head}><h1>Deeper House</h1><span>{model?`${error||!enabled?"Last confirmed":"Updated"} ${time(model.asOf)} · Mexico City`:error?"Unavailable":"Loading…"}</span></header>
  {error&&<div className={styles.notice} role="status"><span>{model?"Showing the last confirmed records. ":""}{error}</span><button type="button" onClick={retry}>Retry</button></div>}
  {model&&!complete&&<p className={styles.notice} role="status">Current coverage is incomplete. {model.currentRelevance?.uncertain?model.currentRelevance.uncertain+" requirements need source confirmation. ":""}Totals are unconfirmed.</p>}
  <div className={styles.primary}>
   <section className={styles.panel}><h2>Required outcomes</h2>
    {!model?<p className={styles.body}>{error?"Current work is unavailable.":"Reading current work…"}</p>:<>
     <p className={styles.counts}>Alerts · {metric(model.attentionSummary?.needsAttention)} need attention · {metric(model.attentionSummary?.atRisk)} at risk</p>
     {model.metrics.awaitingVerification>0&&<p className={styles.counts}>{model.metrics.awaitingVerification} awaiting verification</p>}
     {actionable.slice(0,5).map(item=><RequirementRow key={item.requirementId} item={item}/>)}
     {!actionable.length&&<p className={styles.body}>{!complete?"Current action totals are unconfirmed.":error||!enabled?"The last confirmed read contained no actionable requirements.":"No current requirements need attention."}</p>}
     {actionable.length>5&&<details className={styles.more}><summary>More required outcomes ({actionable.length-5})</summary>{actionable.slice(5).map(item=><RequirementRow key={item.requirementId} item={item}/>)}</details>}
     {!!other.length&&<details className={styles.more}><summary>Other current requirements ({other.length})</summary>{other.map(item=><RequirementRow key={item.requirementId} item={item}/>)}</details>}
     {model.requirementPopulation.visible<model.requirementPopulation.total&&<p className={styles.counts}>{model.requirementPopulation.visible} displayed of {model.requirementPopulation.total} recorded requirements.</p>}
    </>}
   </section>
   <section className={styles.panel}><h2>Recent changes</h2>
    {model?<>{model.changes.slice(0,3).map(change=><ChangeRow key={change.id} change={change}/>)}{model.changes.length>3&&<details className={styles.more}><summary>More recent changes ({model.changes.length-3})</summary>{model.changes.slice(3).map(change=><ChangeRow key={change.id} change={change}/>)}</details>}
     {!model.changes.length&&<p className={styles.body}>No changes in the returned history.</p>}</>:<p className={styles.body}>{error?"Recent history is unavailable.":"Reading recent changes…"}</p>}
   </section>
  </div>
  {model&&<><GuestVerification guest={model.guestConsequenceVerification} complete={complete}/>
   <details className={styles.panel}><summary>Patterns and operating context</summary><div className={styles.body}>
    <h3>Patterns in recent history</h3>{model.patterns.map(item=>item.href?<Link prefetch={false} className={styles.work} href={item.href} key={item.id}><b>{item.title}</b><span>{item.detail}</span></Link>:<p key={item.id}>{item.title} · {item.detail}</p>)}
    {!model.patterns.length&&<p>No repeated pattern in the returned history.</p>}
    <h3>House OS understands</h3>{model.understands.map(item=>item.href?<Link prefetch={false} className={styles.work} key={item.id} href={item.href}><b>{item.title}</b><span>{item.detail}</span></Link>:<p key={item.id}>{item.title} · {item.detail}</p>)}
    <p>{metric(model.metrics.withoutStandard)} requirements without a published Standard or intentional source policy.</p>
    {model.doing.filter(item=>item.id!=="active"&&(complete||item.id!=="quiet")).map(item=><p key={item.id}><b>{item.title}</b> · {item.detail}</p>)}
   </div></details>
  </>}
  <details className={styles.panel} onToggle={event=>setRevenueOpen(event.currentTarget.open)}><summary>Revenue intelligence</summary>{revenueOpen&&<Revenue enabled={enabled}/>}</details>
 </div>;
}
