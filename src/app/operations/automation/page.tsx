"use client";

import Link from "next/link";
import {useEffect,useMemo,useState} from "react";
import styles from "./automation.module.css";

type QueueItem={
  requirementId:string;
  source:string;
  sourceRef:string;
  observation:string;
  owner:string;
  requiredOutcome:string;
  deadline:string;
  priority:"CRITICAL"|"HIGH"|"NORMAL"|"LOW";
  status:string;
  verification:string;
  standardId?:string;
  standardVersion?:number;
  policySource:"PUBLISHED_STANDARD"|"SOURCE_TRUTH"|"LEGACY_UNBOUND";
  escalation:{level:string;reason:string;notify:string[];overdueMinutes:number|null;acknowledged:boolean};
};
type Queue={ok:true;asOf:string;items:QueueItem[];counts:{open:number;critical:number;high:number;escalated:number;unacknowledged:number}};

const priorityClass=(item:QueueItem)=>item.priority==="CRITICAL"?styles.critical:item.priority==="HIGH"?styles.risk:"";

export default function AutomationPage(){
  const [queue,setQueue]=useState<Queue|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{let active=true;const load=()=>fetch("/api/control/queue",{cache:"no-store"}).then(async response=>{const data=await response.json();if(!response.ok||!data.ok)throw new Error(data.error||"Requirement engine unavailable");if(active){setQueue(data as Queue);setError("")}}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:"Requirement engine unavailable")});void load();const timer=window.setInterval(()=>void load(),60_000);return()=>{active=false;window.clearInterval(timer)}},[]);
  const requirements=queue?.items||[];
  const policyGaps=useMemo(()=>requirements.filter(item=>item.policySource!=="PUBLISHED_STANDARD"),[requirements]);
  const awaitingVerification=useMemo(()=>requirements.filter(item=>item.status==="WAITING_VERIFICATION").length,[requirements]);

  return <div className={styles.page}>
    <header className={styles.head}><div><div className={styles.eyebrow}>Deeper House · canonical Requirement engine</div><h1>Automation console</h1><p>This console is a read model of the same Requirements used by Control Queue. It does not derive a second set of work, priorities or deadlines. Source truth creates context; published Standards define policy; Requirements remain the canonical obligation.</p></div></header>

    <section className={styles.metrics}>
      <div className={styles.metric}><span>Active requirements</span><b>{queue?.counts.open??"—"}</b></div>
      <div className={styles.metric}><span>Critical + high</span><b>{queue?(queue.counts.critical+queue.counts.high):"—"}</b></div>
      <div className={styles.metric}><span>Awaiting verification</span><b>{queue?awaitingVerification:"—"}</b></div>
      <div className={styles.metric}><span>Without published policy</span><b>{queue?policyGaps.length:"—"}</b></div>
    </section>

    {error&&<section className={styles.panel}><div className={styles.empty}>{error}</div></section>}
    <div className={styles.grid}>
      <section className={styles.panel}>
        <div className={styles.panelHead}><h2>Required outcomes</h2><span>Canonical Requirements · exact drill-down</span></div>
        {requirements.length?requirements.slice(0,40).map(item=><Link className={styles.requirementLink} href={`/operations/requirements/${encodeURIComponent(item.requirementId)}`} key={item.requirementId} aria-label={`Open Requirement ${item.observation}`}>
          <article className={styles.requirement}>
            <div className={styles.row}><div><div className={styles.eyebrow}>{item.source.replaceAll("_"," ")} · {item.policySource.replaceAll("_"," ")}</div><div className={styles.title}>{item.observation}</div></div><span className={`${styles.badge} ${priorityClass(item)}`}>{item.priority.replaceAll("_"," ")} · {item.status.replaceAll("_"," ")}</span></div>
            <div className={styles.meta}><div><span>Owner</span><b>{item.owner||"Unassigned"}</b></div><div><span>Deadline</span><b>{item.deadline||"Not configured"}</b></div><div><span>Verification</span><b>{item.verification?.replaceAll("_"," ")||"Not configured"}</b></div></div>
            <p className={styles.outcome}><strong>Required outcome:</strong> {item.requiredOutcome}</p>
            <p className={styles.reason}>{item.standardId?`Published Standard ${item.standardId}${item.standardVersion?` · v${item.standardVersion}`:""}`:"No published Standard is bound to this Requirement."}</p>
            {item.escalation.level!=="NONE"&&<ul className={styles.missing}><li>{item.escalation.reason}{item.escalation.notify.length?` · notify ${item.escalation.notify.join(", ")}`:""}</li></ul>}
            <div className={styles.openSource}><span>Open Requirement</span><b>Outcome + evidence + history →</b></div>
          </article>
        </Link>):queue?<div className={styles.empty}>No unresolved canonical Requirement is currently recorded.</div>:<div className={styles.empty}>Reading canonical Requirements…</div>}
      </section>

      <aside className={styles.panel}>
        <div className={styles.panelHead}><h2>Execution model</h2><span>one engine</span></div>
        <div className={styles.chain}>TRUTH<br/>↓<br/>STANDARD<br/>↓<br/>REQUIREMENT<br/>↓<br/>WORK<br/>↓<br/>EVIDENCE<br/>↓<br/>VERIFICATION<br/>↓<br/>OUTCOME<br/>↓<br/>HISTORY<br/>↓<br/>LEARNING</div>
        <div className={styles.note}><strong>Canonical boundary:</strong> this page no longer invents room recovery deadlines, priority bands, guest follow-up escalation or event consequences. Those decisions must come from the Requirement's published Standard snapshot.</div>
        <div className={styles.panelHead}><h2>Policy gaps</h2><span>{queue?policyGaps.length:"—"}</span></div>
        {policyGaps.length?<div className={styles.definitionLinks}>{policyGaps.slice(0,12).map(item=><Link href={`/operations/requirements/${encodeURIComponent(item.requirementId)}`} className={styles.definitionLink} key={item.requirementId}><span>{item.observation}</span><b>Inspect →</b></Link>)}</div>:queue?<div className={styles.empty}>Every active Requirement is currently bound to a published Standard.</div>:<div className={styles.empty}>Reading policy state…</div>}
      </aside>
    </div>
  </div>;
}
