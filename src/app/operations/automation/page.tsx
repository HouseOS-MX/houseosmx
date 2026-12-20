"use client";

import {canReadBedInspections,type InspectionReport} from '@/domain/bed-inspection-report';
import {canReadBusinessPlan} from '@/domain/business-plan';
import {operatingDateFor} from '@/domain/operating-day';
import {shiftServiceDate} from '@/domain/reporting-period';
import {inspectionWeek,managementReview,reviewRow,type ReviewRow} from '@/domain/deeper-house-review';
import {ManagementActions} from "@/components/ManagementActions";
import {canAccessProductionPath} from "@/config/access/production-route-permissions";
import {clientSecurityIdentity} from "@/lib/client-security-context";
import Link from "next/link";
import {useEffect,useState} from "react";
import {useAccessSession} from "@/components/AccessGate";
import {pollVisibleSource} from "@/lib/poll-visible-source";
import type {getDeeperHouseReadModel} from "@/server/deeper-house";
import {OpsSummary} from "../ops/History";
import OwnerInterventions from "./OwnerInterventions";
import styles from "./automation.module.css";

type Model=Awaited<ReturnType<typeof getDeeperHouseReadModel>>;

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
    if(!response.ok||(url.startsWith('/api/reports/bed-inspections?')?!Array.isArray(data?.report?.days):data?.ok!==true))throw Error(data?.error||"This source is unavailable.");
    setSaved(data as T);setError("");
   }catch(e){if(!signal.aborted)setError(e instanceof Error?e.message:"This source is unavailable.");}
  });
 },[url,interval,retry,enabled]);
 return {saved,error,retry:()=>setRetry(n=>n+1)};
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

type Filter="all"|"attention"|"risk"|"late"|"verify"|"issues";
const filters=[["attention","Need attention"],["risk","At risk"],["late","Overdue"],["verify","To verify"]] as const;
const human=(v:string)=>readable(v).toLowerCase().replace(/^./,s=>s.toUpperCase());
const hasDeadline=(r:ReviewRow)=>Number.isFinite(Date.parse(r.deadline));
const shortOwner=(v:string)=>v==='Unassigned'?'No owner':v;
function Outcome({row:r,archive=false}:{row:ReviewRow;archive?:boolean}){
 if(r.profileSources?.length)return <div className={styles.work}>
  <div className={styles.workHeading}><b>{r.observation}</b><small className={styles.tag}>Review</small></div>
  <span>{r.requiredOutcome}</span>
  <details className={styles.more}><summary>Guest profile checks ({r.profileSources.length})</summary>
   {r.profileSources.map(source=><Link className={styles.work} href={requirementHref(source.id)} prefetch={false} key={source.id}>
    <span>{source.label}</span><b>Evidence &amp; history →</b>
   </Link>)}
  </details>
 </div>;
 const tag=r.past?'Past target':r.failed?'Rejected':r.blocked?'Blocked':r.verify?'To verify':r.overdue?'Overdue':r.atRisk?'At risk':human(r.status);
 return <Link className={styles.work} href={requirementHref(r.requirementId)} prefetch={false} aria-label={'Open Requirement '+r.observation}>
  <div className={styles.workHeading}><b>{r.observation||r.requiredOutcome}</b><small className={!archive&&(r.failed||r.atRisk||r.overdue||r.blocked)?styles.risk:styles.tag}>{tag}</small></div>
  {r.observation&&r.observation!==r.requiredOutcome&&<span>{r.requiredOutcome}</span>}
  {r.next&&!archive&&<strong className={styles.next}>{r.next}</strong>}
  <div className={styles.meta}><b>{shortOwner(r.owner)}</b><span>{hasDeadline(r)?'Due '+time(r.deadline):'No due date'}</span><span>{human(r.priority)} priority</span><span>{human(r.status)}</span><b>Evidence &amp; history →</b></div>
 </Link>;
}
function Outcomes({rows,archive=false}:{rows:ReviewRow[];archive?:boolean}){
 const render=(r:ReviewRow)=><Outcome row={r} archive={archive} key={r.requirementId}/>;
 return <>{rows.slice(0,5).map(render)}{rows.length>5&&<details className={styles.more}><summary>Show {rows.length-5} more</summary>{rows.slice(5).map(render)}</details>}</>;
}

function InspectionComparison({date}:{date:string}){
 const dates=(offset:number)=>Array.from({length:7},(_,i)=>shiftServiceDate(date,i-offset));
 const recent=dates(7),prior=dates(14);
 const query=(week:string[])=>'/api/reports/bed-inspections?from='+week[0]+'&to='+week[6];
 const a=useVisibleRead<{report:InspectionReport}>(query(recent),300_000,true);
 const b=useVisibleRead<{report:InspectionReport}>(query(prior),300_000,true);
 if(a.error||b.error)return <p role="status">Comparison unavailable. <button onClick={()=>{a.retry();b.retry()}}>Retry</button></p>;
 if(!a.saved||!b.saved)return <p>Reading completed days…</p>;
 const latest=inspectionWeek(a.saved.report.days,recent),before=inspectionWeek(b.saved.report.days,prior);
 const line=(week:string[],data:ReturnType<typeof inspectionWeek>)=><Link className={styles.work} href={query(week).replace('/api/','/tools/')} prefetch={false}>
  <span>{week[0]} – {week[6]}</span><b>{data.total===null?'Incomplete · '+data.covered+' of 7 days recorded':data.total+' bed-days with missing records'} →</b>
 </Link>;
 const change=latest.total===null||before.total===null?null:latest.total-before.total;
 return <div>{line(recent,latest)}{line(prior,before)}
  <p>{change===null?'Both weeks need seven recorded days to show a change.':change===0?'Same number of gaps in both weeks.':Math.abs(change)+(change>0?' more':' fewer')+' than the previous week.'}</p>
  <p className={styles.note}>Each bed counts once per day. Today is excluded.</p>
 </div>;
}

function InspectionGaps({date}:{date:string}){
 const [compare,setCompare]=useState(false);
 const url='/api/reports/bed-inspections?from='+date+'&to='+date;
 const {saved,error,retry}=useVisibleRead<{report:InspectionReport}>(url,60_000,true);
 const day=saved?.report?.days?.find(d=>d.date===date);
 return <div className={styles.gaps}>
  <b>Check-ins without a recorded inspection</b>
  {error?<p role="status">Inspection history unavailable. <button onClick={retry}>Retry</button></p>
   :!saved?<p>Checking inspection history…</p>
   :!day?.missing?<p>Today’s inspection coverage is unconfirmed.</p>
   :day.missing.length?<><p>Front Desk should confirm whether the inspection was missed or just wasn’t recorded.</p>
    <ul>{day.missing.map(label=><li key={label}>{label}</li>)}</ul></>:<p>No gaps recorded for this operating day.</p>}
  <Link prefetch={false} className={styles.moreLink} href={'/tools/reports/bed-inspections?from='+date+'&to='+date}>Bed Inspections · {date} →</Link>
  <details className={styles.more} onToggle={e=>setCompare(e.currentTarget.open)}><summary>Compare the last two weeks</summary>{compare&&<InspectionComparison date={date}/>}</details>
 </div>;
}

function Review({model,complete,owner,inspections}:{model:Model;complete:boolean;owner:boolean;inspections:boolean}){
 const [filter,setFilter]=useState<Filter>("all");
 const rows=model.review?.rows??model.requirements.map(r=>reviewRow(r,true,r.priority==='HIGH'||r.priority==='CRITICAL',model.asOf));
 const {decisions,issues,retiredTargets,other}=managementReview(rows);
 const grouped=new Set(decisions.flatMap(row=>row.profileSources?.map(s=>s.id)??[]));
 const departmentRows=other.filter(row=>!grouped.has(row.requirementId));
 const groups={all:decisions,issues,attention:decisions.filter(r=>r.attention),risk:decisions.filter(r=>r.atRisk),
  late:decisions.filter(r=>r.overdue),verify:decisions.filter(r=>r.verify)};
 const shown=groups[filter];
 const metric=(value:number|undefined)=>value!==undefined&&(value>0||complete)?String(value):"—";
 const top=decisions[0];
 const lead=groups.risk.length?groups.risk.length+(groups.risk.length===1?' item is':' items are')+' at risk':
  issues.length?'Review blocked or rejected work':groups.late.length?'Follow up on overdue work':groups.verify.length?'Check the submitted work':top?'Review open commitments':'No current requirements need attention.';
 const due=groups.late[0];
 const action=top&&(top.next||(top.observation.startsWith('Authorized Guest Moment')?'Confirm what the guest received and record the outcome.':'Check the evidence and agree the next action.'));
 const repeats=model.review?.repeats;
 return <>
  <section className={styles.summary} aria-label="Executive summary">
   <div className={styles.kicker}>Executive summary</div>
   <div className={styles.lead}>{complete?lead:'Current action totals are unconfirmed.'}</div>
   {top&&<p><b>{shortOwner(top.owner)}</b> · {top.observation||top.requiredOutcome}{hasDeadline(top)?' · Due '+time(top.deadline):''}</p>}
   {action&&complete&&<p><b>Next step</b> · {action}</p>}
   {due&&due!==top&&<p><b>Overdue</b> · {shortOwner(due.owner)} · {due.observation}</p>}
   {groups.verify.length>0&&<p>{groups.verify.length===1?'One outcome needs':groups.verify.length+' outcomes need'} verification before closure.</p>}
   <div className={styles.metrics}>
    {filters.map(([id,label])=><button type="button" key={id} aria-pressed={filter===id} aria-controls="review-list" onClick={()=>setFilter(filter===id?'all':id)}>
     <b>{metric(groups[id].length)}</b><span>{label}</span>
    </button>)}
   </div>
   <div className={styles.caption}>Select a count to filter the list. An item can appear in more than one group.</div>
  </section>
  {owner&&<><OwnerInterventions/><OpsSummary/></>}
  <div className={styles.primary}>
   <section className={styles.panel} id="review-list">
    <div className={styles.sectionHead}><h2>Required outcomes</h2>{filter!=='all'&&<button onClick={()=>setFilter('all')}>Show all</button>}</div>
    <p className={styles.counts} aria-live="polite">{filter==='all'?'Management review':filter==='issues'?'Blocked or rejected':filters.find(([id])=>id===filter)?.[1]} · {metric(shown.length)}</p>
    {shown.length?<Outcomes key={filter} rows={shown}/>:<p className={styles.body}>{!complete?'Current action totals are unconfirmed.':filter==='all'?'No current requirements need attention.':'No items in this group.'}</p>}
   </section>
   <div className={styles.stack}>
    <section className={styles.panel}>
     <h3>Operational exceptions</h3>
     <div className={styles.body}>
      {issues.length?<button className={styles.moreLink} aria-controls="review-list" aria-pressed={filter==='issues'} onClick={()=>{setFilter(filter==='issues'?'all':'issues');document.getElementById('review-list')?.scrollIntoView({block:'start'});}}>{issues.length} blocked or rejected · {filter==='issues'?'Show all':'Review'} →</button>:<p>{complete?'No blocked or rejected work recorded.':'Blocked and rejected work is unconfirmed.'}</p>}
      {inspections&&<InspectionGaps key={operatingDateFor(new Date(model.asOf))} date={operatingDateFor(new Date(model.asOf))}/>}
     </div>
    </section>
    <section className={styles.panel}>
     <h3>Recurring problems</h3>
     <div className={styles.body}>
      {repeats?.length?repeats.map(group=><details key={group.ids[0]} className={styles.more}><summary>{group.title} · {group.ids.length} rejected outcomes</summary>
       {group.ids.map((id,index)=><Link key={id} className={styles.work} prefetch={false} href={requirementHref(id)}>Review evidence {index+1} →</Link>)}
      </details>):<p>{repeats?'No repeated rejections under the same standard in this sample.':'Recent history unavailable.'}</p>}
      {repeats&&<p className={styles.note}>Based on {model.review.sampleSize} recent records. Routine tasks don’t count as failures.</p>}
     </div>
    </section>
   </div>
  </div>
  {!!model.review?.pastWork?.length&&<details className={styles.panel}>
   <summary>Past work &amp; closed cases ({model.review.pastWork.length})</summary>
   <p className={styles.body}>These records are outside current attention counts. Passing a date does not confirm delivery or completion.</p>
   {model.review.pastWork.map(({row,reason,deskClosedAt})=><div key={row.requirementId}>
    {deskClosedAt?<Link className={styles.work} href={requirementHref(row.requirementId)} prefetch={false}>
     <div className={styles.workHeading}><b>{row.observation}</b><small className={styles.tag}>Closed</small></div>
     <span>{reason} · {time(deskClosedAt)}</span>
     <div className={styles.meta}><b>Evidence &amp; history →</b></div>
    </Link>:<><b className={styles.counts}>{reason}</b><Outcome archive row={row}/></>}
   </div>)}
  </details>}
  <details className={styles.panel}><summary>Department work &amp; history</summary>
   <div className={styles.body}>
    <p>Alerts · {metric(model.attentionSummary?.needsAttention)} need attention · {metric(model.attentionSummary?.atRisk)} at risk</p>
    {model.metrics.awaitingVerification>0&&<p>{model.metrics.awaitingVerification} awaiting verification</p>}
    <p>{model.requirementPopulation.total} records across departments. Original counts include past targets where still open.</p>
   </div>
   {retiredTargets.length>0&&<details className={styles.more}><summary>Past bar targets ({retiredTargets.length})</summary><Outcomes archive rows={retiredTargets}/></details>}
   {departmentRows.length>0&&<details className={styles.more}><summary>Routine and other work ({departmentRows.length})</summary><Outcomes archive rows={departmentRows}/></details>}
   <h2>Recent changes</h2>
   {model.changes.filter(x=>x.href).map(change=><ChangeRow key={change.id} change={change}/>)}
   {!model.changes.some(x=>x.href)&&<p className={styles.body}>No linked work changes in the recent sample.</p>}
   {model.changes.some(x=>!x.href)&&<details className={styles.more}><summary>System activity and other changes</summary>{model.changes.filter(x=>!x.href).map(change=><ChangeRow key={change.id} change={change}/>)}</details>}
  </details>
 </>;
}

export default function AutomationPage(){
 const {verification,user,profile}=useAccessSession();
 const enabled=verification==="AUTHENTICATED";
 const {saved:model,error,retry}=useVisibleRead<Model>("/api/deeper-house",60_000,enabled);
 const [revenueOpen,setRevenueOpen]=useState(false);
 const complete=Boolean(enabled&&!error&&model?.currentRelevance?.status==="ESTABLISHED"&&model.currentRelevance.uncertain===0);
 const metric=(value:number|undefined)=>value!==undefined&&(value>0||complete)?String(value):"—";
 return <div className={styles.page}>
  <header className={styles.head}><h1>Deeper House</h1><span>{model?`${error||!enabled?"Last confirmed":"Updated"} ${time(model.asOf)} · Mexico City`:error?"Unavailable":"Loading…"}</span></header>
  {error&&<div className={styles.notice} role="status"><span>{model?"Showing the last confirmed records. ":""}{error}</span><button type="button" onClick={retry}>Retry</button></div>}
  {model&&!complete&&<p className={styles.notice} role="status">Current coverage is incomplete. {model.currentRelevance?.uncertain?model.currentRelevance.uncertain+" requirements need source confirmation. ":""}Totals are unconfirmed.</p>}
  {enabled&&profile&&user&&canAccessProductionPath(profile,"/operations")&&<ManagementActions key={clientSecurityIdentity(user,profile)}/>}
  {model?<Review key={user?.id} model={model} complete={complete} owner={enabled&&canReadBusinessPlan(user,profile)} inspections={enabled&&canReadBedInspections(profile)}/>:<p className={styles.notice}>{error?"Current work is unavailable.":"Reading current work…"}</p>}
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
