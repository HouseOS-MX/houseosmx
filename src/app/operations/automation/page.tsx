"use client";

import {useMemo} from "react";
import {useHouseAutomation} from "@/components/HouseAutomationRuntime";
import type {HouseRequirement} from "@/domain/house-automation";
import styles from "./automation.module.css";

const priorityClass=(item:HouseRequirement)=>item.priority==="CRITICAL"?styles.critical:item.priority==="AT_RISK"?styles.risk:item.priority==="ATTENTION"?styles.attention:"";

export default function AutomationPage(){
  const {requirements,summary}=useHouseAutomation();
  const missingDefinitions=useMemo(()=>Array.from(new Set(requirements.flatMap(item=>item.missingDefinitions))).sort(),[requirements]);
  return <div className={styles.page}>
    <header className={styles.head}><div><div className={styles.eyebrow}>Deeper House · requirement engine</div><h1>Automation console</h1><p>House OS interprets recorded operating state into explicit required outcomes. This first layer is deterministic and read-only: it surfaces what must become true, who currently owns it, how urgent it is, what verification is known, and which operating rules are still undefined.</p></div></header>

    <section className={styles.metrics}>
      <div className={styles.metric}><span>Active requirements</span><b>{summary.total}</b></div>
      <div className={styles.metric}><span>Critical + at risk</span><b>{summary.critical+summary.atRisk}</b></div>
      <div className={styles.metric}><span>Awaiting verification</span><b>{summary.awaitingVerification}</b></div>
      <div className={styles.metric}><span>Missing definitions</span><b>{summary.missingDefinitions}</b></div>
    </section>

    <div className={styles.grid}>
      <section className={styles.panel}>
        <div className={styles.panelHead}><h2>Required outcomes</h2><span>Priority ordered · live House state</span></div>
        {requirements.length?requirements.slice(0,40).map(item=><article className={styles.requirement} key={item.id}>
          <div className={styles.row}><div><div className={styles.eyebrow}>{item.rule.replaceAll("_"," ")} · {item.source.replaceAll("_"," ")}</div><div className={styles.title}>{item.title}</div></div><span className={`${styles.badge} ${priorityClass(item)}`}>{item.priority.replaceAll("_"," ")} · {item.status.replaceAll("_"," ")}</span></div>
          <div className={styles.meta}><div><span>Owner</span><b>{item.owner}</b></div><div><span>Deadline</span><b>{item.deadline}</b></div><div><span>Verification</span><b>{item.verificationPolicy?.replaceAll("_"," ")||"Not configured"}</b></div></div>
          <p className={styles.outcome}><strong>Required outcome:</strong> {item.requiredOutcome}</p>
          <p className={styles.reason}>{item.reason}</p>
          {item.missingDefinitions.length>0&&<ul className={styles.missing}>{item.missingDefinitions.map(value=><li key={value}>{value}</li>)}</ul>}
        </article>):<div className={styles.empty}>No unresolved House OS requirement is currently recorded. This does not mean every external operating condition is clear; the engine only evaluates state House OS currently knows.</div>}
      </section>

      <aside className={styles.panel}>
        <div className={styles.panelHead}><h2>Automation model</h2><span>v1 backbone</span></div>
        <div className={styles.chain}>STATE<br/>↓<br/>INTERPRETATION<br/>↓<br/>REQUIRED OUTCOME<br/>↓<br/>OWNER<br/>↓<br/>WORK<br/>↓<br/>VERIFICATION<br/>↓<br/>ESCALATION<br/>↓<br/>LEARNING</div>
        <div className={styles.note}><strong>Current boundary:</strong> the engine derives Requirements from recorded tasks, exceptions, room conditions, due guest follow-ups, event preflight risks and standard audits. It does not yet invent deadlines, acceptance criteria or escalation thresholds that Operations has not defined.</div>
        <div className={styles.panelHead}><h2>Definitions still needed</h2><span>{missingDefinitions.length}</span></div>
        {missingDefinitions.length?<ul className={styles.definitions}>{missingDefinitions.map(value=><li key={value}>{value}</li>)}</ul>:<div className={styles.empty}>No missing rule is exposed by the current active requirements.</div>}
      </aside>
    </div>
  </div>;
}
