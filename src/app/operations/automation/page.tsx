"use client";

import Link from "next/link";
import {useCallback,useEffect,useState} from "react";
import styles from "./automation.module.css";

type QueueItem={
  requirementId:string;source:string;sourceRef:string;observation:string;owner:string;requiredOutcome:string;deadline:string;priority:"CRITICAL"|"HIGH"|"NORMAL"|"LOW";status:string;verification:string;standardId?:string;standardVersion?:number;policySource:"PUBLISHED_STANDARD"|"SOURCE_TRUTH"|"LEGACY_UNBOUND";escalation:{level:string;reason:string;notify:string[];overdueMinutes:number|null;acknowledged:boolean};
};
type Insight={id:string;tone:"critical"|"attention"|"normal";kicker:string;title:string;detail:string;href?:string};
type Change={id:string;occurredAt:string;title:string;detail:string;href?:string};
type Pattern={id:string;title:string;detail:string;count:number;href?:string};
type GuestVerificationItem={requirementId:string;guest:string;reservationID:string|null;kind:"NO_SHOW"|"LATE_CHECKOUT";sourceState:"SOURCE_CLEARED";requirementStatus:string;ownerName:string;ownerPersonId:string|null;consequences:Array<{id:string;label:string;state:"UNKNOWN"|"RECORDED"|"VERIFIED";value:string;evidenceIds:string[]}>;missingCount:number;evidenceCount:number;createdAt:string;deadline:string|null};
type Model={ok:true;asOf:string;metrics:{needsAttention:number;atRisk:number;awaitingVerification:number;withoutStandard:number};understands:Insight[];doing:Insight[];changes:Change[];patterns:Pattern[];requirementPopulation:{status:"COMPLETE";total:number;visible:number};requirements:QueueItem[];guestConsequenceVerification:{counts:{verificationRequired:number;genuinelyOpen:number;ambiguous:number;unassigned:number};items:GuestVerificationItem[]}};
type RevenueModel={ok:true;status:string;policy:null|{standardTitle:string;standardVersion:number};upgradeOpportunities:Array<{date:string;occupancyPct:number;fromTier:number;toTier:number;reopenBeds:number;eligibleReservations:Array<{reservationID:string}>;rationale:string}>;eventCheckpoints:Array<{eventId:string;title:string;date:string;daysUntil:number;cumulativeReleaseTargetPct:number;priceIncreasePct:number;rationale:string}>;warnings:string[]};

const readableTime=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?value:date.toLocaleString([],{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})};
const priorityClass=(item:QueueItem)=>item.priority==="CRITICAL"?styles.critical:item.priority==="HIGH"?styles.risk:"";
const insightClass=(tone:Insight["tone"])=>tone==="critical"?styles.criticalInsight:tone==="attention"?styles.attentionInsight:styles.normalInsight;

async function readModel(response:Response){
  const text=await response.text();
  if(!text.trim())throw new Error(`Empty response (${response.status})`);
  let data:unknown;try{data=JSON.parse(text)}catch{throw new Error(`Unreadable response (${response.status})`)}
  const row=data&&typeof data==="object"&&!Array.isArray(data)?data as {ok?:boolean;error?:string}:null;
  if(!response.ok||!row?.ok)throw new Error(row?.error||`House intelligence unavailable (${response.status})`);
  return data as Model;
}

export default function AutomationPage(){
  const [model,setModel]=useState<Model|null>(null);
  const [revenue,setRevenue]=useState<RevenueModel|null>(null);
  const [error,setError]=useState(false);
  const [revenueError,setRevenueError]=useState(false);
  const [loading,setLoading]=useState(true);
  const [guestFilter,setGuestFilter]=useState("ALL");
  const load=useCallback(async()=>{setLoading(true);try{const response=await fetch("/api/deeper-house",{cache:"no-store"});const data=await readModel(response);setModel(data);setError(false)}catch(reason){console.error("Deeper House refresh failed",reason);setError(true)}finally{setLoading(false)}},[]);
  const loadRevenue=useCallback(async()=>{try{const response=await fetch("/api/revenue/opportunities",{cache:"no-store"}),data=await response.json();if(!response.ok||data?.ok!==true)throw new Error(data?.error||"Revenue intelligence unavailable");setRevenue(data as RevenueModel);setRevenueError(false)}catch(reason){console.error("Revenue intelligence refresh failed",reason);setRevenueError(true)}},[]);
  useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),60_000);return()=>window.clearInterval(timer)},[load]);
  useEffect(()=>{void loadRevenue();const timer=window.setInterval(()=>void loadRevenue(),300_000);return()=>window.clearInterval(timer)},[loadRevenue]);
  const requirements=model?.requirements||[];
  const guestVerification=model?.guestConsequenceVerification,guestItems=(guestVerification?.items||[]).filter(item=>guestFilter==="ALL"||guestFilter==="UNASSIGNED"&&!item.ownerPersonId||guestFilter==="OVERDUE"&&Boolean(item.deadline&&Date.parse(item.deadline)<Date.now())||guestFilter===item.kind||guestFilter===`OWNER:${item.ownerName}`);
  const ownerFilters=[...new Set((guestVerification?.items||[]).map(item=>item.ownerName).filter(name=>name!=="UNASSIGNED"))];

  return <div className={styles.page}>
    <header className={styles.head}>
      <div><div className={styles.eyebrow}>Deeper House · house intelligence</div><h1>Deeper House</h1><p>What House OS understands about the house, what must become true, what it is already doing about it, what changed, and what the operating history is beginning to reveal.</p></div>
      <div className={styles.asOf}>{model?`Updated ${readableTime(model.asOf)}`:loading?"Reading house intelligence…":"House intelligence unavailable"}</div>
    </header>

    <section className={styles.metrics}>
      <div className={styles.metric}><span>Needs attention</span><b>{model?.metrics.needsAttention??0}</b><small>Active required outcomes</small></div>
      <div className={styles.metric}><span>At risk</span><b>{model?.metrics.atRisk??0}</b><small>High / critical / rejected / escalated</small></div>
      <div className={styles.metric}><span>Awaiting verification</span><b>{model?.metrics.awaitingVerification??0}</b><small>Work done is not yet truth</small></div>
      <div className={styles.metric}><span>Without a Standard</span><b>{model?.metrics.withoutStandard??0}</b><small>Policy gap, not hidden policy</small></div>
    </section>

    {error&&<section className={styles.serviceState}><div><b>House intelligence temporarily unavailable.</b><span>The operating system is still running; this read model could not refresh.</span></div><button type="button" onClick={()=>void load()}>Retry</button></section>}

    <div className={styles.intelligenceGrid}>
      <section className={`${styles.panel} ${styles.understands}`}>
        <div className={styles.panelHead}><div><span className={styles.sectionNumber}>01</span><h2>House OS understands</h2></div><span>Why these outcomes matter now</span></div>
        <div className={styles.insightList}>{model?.understands.length?model.understands.map(insight=>insight.href?<Link key={insight.id} href={insight.href} className={`${styles.insight} ${insightClass(insight.tone)}`}><span className={styles.insightKicker}>{insight.kicker}</span><b>{insight.title}</b><p>{insight.detail}</p><small>Open Requirement →</small></Link>:null):<div className={styles.empty}>{loading?"Reading the current house state…":"No active Requirement is asking House OS to intervene right now."}</div>}</div>
      </section>

      <aside className={styles.panel}>
        <div className={styles.panelHead}><div><span className={styles.sectionNumber}>02</span><h2>House OS is doing</h2></div><span>Execution already in motion</span></div>
        <div className={styles.doingList}>{model?.doing.map(item=><article className={`${styles.doingItem} ${insightClass(item.tone)}`} key={item.id}><span>{item.kicker}</span><b>{item.title}</b><p>{item.detail}</p></article>)||<div className={styles.empty}>Reading execution state…</div>}</div>
      </aside>
    </div>

    <div className={styles.intelligenceGrid}>
      <section className={styles.panel}>
        <div className={styles.panelHead}><div><span className={styles.sectionNumber}>03</span><h2>What changed</h2></div><span>Permanent operational history</span></div>
        <div className={styles.changeList}>{model?.changes.length?model.changes.map(change=>change.href?<Link className={styles.change} href={change.href} key={change.id}><time>{readableTime(change.occurredAt)}</time><div><b>{change.title}</b><span>{change.detail}</span></div><i>→</i></Link>:<div className={styles.change} key={change.id}><time>{readableTime(change.occurredAt)}</time><div><b>{change.title}</b><span>{change.detail}</span></div></div>):<div className={styles.empty}>{loading?"Reading permanent history…":"No operational events have been recorded yet."}</div>}</div>
      </section>

      <aside className={styles.panel}>
        <div className={styles.panelHead}><div><span className={styles.sectionNumber}>04</span><h2>Patterns + learning</h2></div><span>Observed repetition, no invented threshold</span></div>
        <div className={styles.patternList}>{model?.patterns.length?model.patterns.map(pattern=>pattern.href?<Link href={pattern.href} className={styles.pattern} key={pattern.id}><span>{pattern.count}× observed</span><b>{pattern.title}</b><p>{pattern.detail}</p></Link>:null):<div className={styles.empty}>{loading?"Reading retained history…":"Not enough repeated Requirement history yet. House OS will surface repetition as the history grows."}</div>}</div>
      </aside>
    </div>

    <section className={styles.panel}>
      <div className={styles.panelHead}><div><span className={styles.sectionNumber}>05</span><h2>Revenue intelligence</h2></div><span>{revenue?.policy?`${revenue.policy.standardTitle} · v${revenue.policy.standardVersion}`:"Published Revenue Standard required"}</span></div>
      {revenueError?<div className={styles.empty}>Revenue intelligence could not refresh. Deeper House remains available because this live forward scan is intentionally independent of the retained operating read model.</div>:revenue?<div className={styles.doingList}>
        {revenue.upgradeOpportunities.slice(0,8).map(opportunity=><Link href="/operations/money" className={`${styles.doingItem} ${styles.attentionInsight}`} key={`${opportunity.date}-${opportunity.fromTier}-${opportunity.toTier}`}><span>UPGRADE OPPORTUNITY · {opportunity.date}</span><b>{opportunity.fromTier}-bed sold out at {opportunity.occupancyPct}% occupancy · {opportunity.fromTier}→{opportunity.toTier}</b><p>{opportunity.reopenBeds} bed{opportunity.reopenBeds===1?"":"s"} can potentially reopen · {opportunity.eligibleReservations.length} eligible booking{opportunity.eligibleReservations.length===1?"":"s"}. Recommendation only.</p></Link>)}
        {revenue.eventCheckpoints.slice(0,6).map(event=><Link href="/operations/money" className={`${styles.doingItem} ${styles.normalInsight}`} key={event.eventId}><span>EVENT REVENUE · T-{event.daysUntil}</span><b>{event.title} · target {event.cumulativeReleaseTargetPct}% cumulative release</b><p>{event.priceIncreasePct?`Pricing checkpoint +${event.priceIncreasePct}%. `:"Base seasonal rate checkpoint. "}Actual release and rate remain unverified until those Cloudbeds feeds are connected.</p></Link>)}
        {!revenue.upgradeOpportunities.length&&!revenue.eventCheckpoints.length&&<div className={styles.empty}>No current forward upgrade opportunity or active revenue-managed event checkpoint is detected under the published strategy.</div>}
      </div>:<div className={styles.empty}>Reading the forward Cloudbeds revenue scan…</div>}
    </section>

    <section className={`${styles.panel} ${styles.outcomesPanel}`}>
      <div className={styles.panelHead}><div><span className={styles.sectionNumber}>06</span><h2>Guest consequence verification</h2></div><span>{guestVerification?`${guestVerification.counts.verificationRequired} VERIFICATION REQUIRED · ${guestVerification.counts.unassigned} UNASSIGNED`:"Complete canonical Guest Requirement read"}</span></div>
      <p className={styles.empty}>A cleared source case is not a completed Requirement. Every published consequence, its evidence, named verifier and timestamp must be verified before terminalization.</p>
      <div className={styles.meta}>{[["ALL","Verification required"],["UNASSIGNED","Unassigned"],["OVERDUE","Overdue"],["NO_SHOW","No-show"],["LATE_CHECKOUT","Late checkout"],...ownerFilters.map(name=>[`OWNER:${name}`,name])].map(([value,label])=><button className="btn" type="button" key={value} aria-pressed={guestFilter===value} onClick={()=>setGuestFilter(value)}>{label}</button>)}</div>
      {guestVerification&&<p className={styles.reason}>{guestVerification.counts.genuinelyOpen} genuinely open Guest control{guestVerification.counts.genuinelyOpen===1?"":"s"} remain outside this queue · {guestVerification.counts.ambiguous} ambiguous Guest control{guestVerification.counts.ambiguous===1?"":"s"} remain unchanged.</p>}
      {guestItems.map(item=><Link className={styles.requirementLink} href={`/operations/requirements/${encodeURIComponent(item.requirementId)}`} key={item.requirementId}><article className={styles.requirement}><div className={styles.row}><div><div className={styles.eyebrow}>{item.kind.replaceAll("_"," ")} · SOURCE CLEARED</div><div className={styles.title}>{item.guest}{item.reservationID?` · ${item.reservationID}`:""}</div></div><span className={`${styles.badge} ${styles.risk}`}>VERIFICATION REQUIRED</span></div><div className={styles.meta}><div><span>Owner</span><b>{item.ownerName}</b></div><div><span>Missing verification</span><b>{item.missingCount}</b></div><div><span>Evidence</span><b>{item.evidenceCount} item{item.evidenceCount===1?"":"s"}</b></div></div><ul className={styles.missing}>{item.consequences.map(row=><li key={row.id}>{row.label}: <strong>{row.state}</strong> · {row.value}</li>)}</ul><div className={styles.openSource}><span>{item.deadline?`Due ${readableTime(item.deadline)}`:"No deadline configured"}</span><b>Open checklist, evidence and ownership →</b></div></article></Link>)}
      {!guestItems.length&&<div className={styles.empty}>{loading?"Reading Guest consequence verification…":"No Requirement matches this verification filter."}</div>}
    </section>

    <section className={`${styles.panel} ${styles.outcomesPanel}`}>
      <div className={styles.panelHead}><div><span className={styles.sectionNumber}>07</span><h2>Required outcomes</h2></div><span>{model?`Showing ${model.requirementPopulation.visible} of ${model.requirementPopulation.total} canonical Requirements`:"Canonical Requirements · exact drill-down"}</span></div>
      {requirements.length?requirements.map(item=><Link className={styles.requirementLink} href={`/operations/requirements/${encodeURIComponent(item.requirementId)}`} key={item.requirementId} aria-label={`Open Requirement ${item.observation}`}>
        <article className={styles.requirement}>
          <div className={styles.row}><div><div className={styles.eyebrow}>{item.source.replaceAll("_"," ")} · {item.policySource.replaceAll("_"," ")}</div><div className={styles.title}>{item.observation}</div></div><span className={`${styles.badge} ${priorityClass(item)}`}>{item.priority.replaceAll("_"," ")} · {item.status.replaceAll("_"," ")}</span></div>
          <div className={styles.meta}><div><span>Owner</span><b>{item.owner||"Unassigned"}</b></div><div><span>Deadline</span><b>{item.deadline||"Not configured"}</b></div><div><span>Verification</span><b>{item.verification?.replaceAll("_"," ")||"Not configured"}</b></div></div>
          <p className={styles.outcome}><strong>Must become true:</strong> {item.requiredOutcome}</p>
          <p className={styles.reason}>{item.standardId?`Governed by published Standard ${item.standardId}${item.standardVersion?` · v${item.standardVersion}`:""}.`:"No published Standard is bound to this Requirement."}</p>
          {item.escalation.level!=="NONE"&&<ul className={styles.missing}><li>{item.escalation.reason}{item.escalation.notify.length?` · notify ${item.escalation.notify.join(", ")}`:""}</li></ul>}
          <div className={styles.openSource}><span>Exact Requirement</span><b>Outcome + evidence + history →</b></div>
        </article>
      </Link>):<div className={styles.empty}>{loading?"Reading canonical Requirements…":"No unresolved canonical Requirement is currently recorded."}</div>}
    </section>

    <details className={styles.architecture}>
      <summary><span>How House OS works</span><small>Canonical execution model</small></summary>
      <div className={styles.architectureBody}><div className={styles.chain}>TRUTH <i>→</i> STANDARD <i>→</i> REQUIREMENT <i>→</i> WORK <i>→</i> EVIDENCE <i>→</i> VERIFICATION <i>→</i> OUTCOME <i>→</i> HISTORY <i>→</i> LEARNING</div><p>Deeper House is a read model over this chain. Live revenue intelligence is fetched independently so a Cloudbeds forward-scan failure cannot block retained operational understanding.</p></div>
    </details>
  </div>;
}
