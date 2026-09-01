"use client";

import Link from "next/link";
import {useMemo} from "react";
import {useHouseAutomation} from "@/components/HouseAutomationRuntime";
import type {HouseRequirement} from "@/domain/house-automation";
import styles from "./automation.module.css";

const priorityClass=(item:HouseRequirement)=>item.priority==="CRITICAL"?styles.critical:item.priority==="AT_RISK"?styles.risk:item.priority==="ATTENTION"?styles.attention:"";
const query=(key:string,value:string)=>`${key}=${encodeURIComponent(value)}`;

function requirementHref(item:HouseRequirement){
  const focus=item.taskId??item.sourceRef;
  if(item.rule==="ROOM_CONDITION"||item.source==="ROOM")return `/operations/rooms?${query("focus",item.sourceRef)}`;
  if(item.rule==="GUEST_FOLLOW_UP"||item.source==="GUEST")return `/operations/guest-care?${query("focus",item.sourceRef)}`;
  if(item.rule==="EVENT_PREFLIGHT"||item.source==="EVENT")return `/operations/events?${query("focus",item.sourceRef)}`;
  if(item.rule==="STANDARD_AUDIT"||item.source==="STANDARD")return `/operations/standards?${query("focus",item.sourceRef)}`;
  if(item.source==="MAINTENANCE")return `/tools/maintenance?${query("focus",focus)}`;
  if(item.source==="ROSTER_GAP")return `/tools/schedule?${query("focus",item.sourceRef)}`;
  if(item.source==="PUBLISHED_ROSTER"||item.source==="GENERATED_PLAN")return `/app?${query("focus",focus)}`;
  if(item.source==="RECOVERY")return `/operations?${query("focus",focus)}`;
  return `/operations?${query("focus",focus)}`;
}

function requirementDestination(item:HouseRequirement){
  if(item.rule==="ROOM_CONDITION"||item.source==="ROOM")return "Living house";
  if(item.rule==="GUEST_FOLLOW_UP"||item.source==="GUEST")return "Guest care";
  if(item.rule==="EVENT_PREFLIGHT"||item.source==="EVENT")return "Event command";
  if(item.rule==="STANDARD_AUDIT"||item.source==="STANDARD")return "Standards + audits";
  if(item.source==="MAINTENANCE")return "Maintenance";
  if(item.source==="ROSTER_GAP")return "Schedule";
  if(item.source==="PUBLISHED_ROSTER"||item.source==="GENERATED_PLAN")return "Front Desk / active work";
  return "Command center";
}

function definitionHref(value:string){
  const text=value.toLowerCase();
  if(text.includes("assignment")||text.includes("owner")||text.includes("roster"))return "/tools/schedule";
  if(text.includes("event")||text.includes("readiness"))return "/tools/events";
  if(text.includes("maintenance"))return "/tools/maintenance";
  return "/tools/standards";
}

export default function AutomationPage(){
  const {requirements,summary}=useHouseAutomation();
  const missingDefinitions=useMemo(()=>Array.from(new Set(requirements.flatMap(item=>item.missingDefinitions))).sort(),[requirements]);
  return <div className={styles.page}>
    <header className={styles.head}><div><div className={styles.eyebrow}>Deeper House · requirement engine</div><h1>Automation console</h1><p>House OS interprets recorded operating state into explicit required outcomes. Click any Requirement to open the operating source that created it. House still does not invent deadlines, acceptance criteria or escalation thresholds that Operations has not defined.</p></div></header>

    <section className={styles.metrics}>
      <div className={styles.metric}><span>Active requirements</span><b>{summary.total}</b></div>
      <div className={styles.metric}><span>Critical + at risk</span><b>{summary.critical+summary.atRisk}</b></div>
      <div className={styles.metric}><span>Awaiting verification</span><b>{summary.awaitingVerification}</b></div>
      <div className={styles.metric}><span>Missing definitions</span><b>{summary.missingDefinitions}</b></div>
    </section>

    <div className={styles.grid}>
      <section className={styles.panel}>
        <div className={styles.panelHead}><h2>Required outcomes</h2><span>Click a Requirement to open its source</span></div>
        {requirements.length?requirements.slice(0,40).map(item=><Link className={styles.requirementLink} href={requirementHref(item)} key={item.id} aria-label={`Open ${item.title} in ${requirementDestination(item)}`}>
          <article className={styles.requirement}>
            <div className={styles.row}><div><div className={styles.eyebrow}>{item.rule.replaceAll("_"," ")} · {item.source.replaceAll("_"," ")}</div><div className={styles.title}>{item.title}</div></div><span className={`${styles.badge} ${priorityClass(item)}`}>{item.priority.replaceAll("_"," ")} · {item.status.replaceAll("_"," ")}</span></div>
            <div className={styles.meta}><div><span>Owner</span><b>{item.owner}</b></div><div><span>Deadline</span><b>{item.deadline}</b></div><div><span>Verification</span><b>{item.verificationPolicy?.replaceAll("_"," ")||"Not configured"}</b></div></div>
            <p className={styles.outcome}><strong>Required outcome:</strong> {item.requiredOutcome}</p>
            <p className={styles.reason}>{item.reason}</p>
            {item.missingDefinitions.length>0&&<ul className={styles.missing}>{item.missingDefinitions.map(value=><li key={value}>{value}</li>)}</ul>}
            <div className={styles.openSource}><span>Open source</span><b>{requirementDestination(item)} →</b></div>
          </article>
        </Link>):<div className={styles.empty}>No unresolved House OS requirement is currently recorded. This does not mean every external operating condition is clear; the engine only evaluates state House OS currently knows.</div>}
      </section>

      <aside className={styles.panel}>
        <div className={styles.panelHead}><h2>Automation model</h2><span>v1 backbone</span></div>
        <div className={styles.chain}>STATE<br/>↓<br/>INTERPRETATION<br/>↓<br/>REQUIRED OUTCOME<br/>↓<br/>OWNER<br/>↓<br/>WORK<br/>↓<br/>VERIFICATION<br/>↓<br/>ESCALATION<br/>↓<br/>LEARNING</div>
        <div className={styles.note}><strong>Current boundary:</strong> the engine derives Requirements from recorded tasks, exceptions, room conditions, due guest follow-ups, event preflight risks and standard audits. Clicking a Requirement now takes you to the module that owns the underlying truth.</div>
        <div className={styles.panelHead}><h2>Definitions still needed</h2><span>{missingDefinitions.length}</span></div>
        {missingDefinitions.length?<div className={styles.definitionLinks}>{missingDefinitions.map(value=><Link href={definitionHref(value)} className={styles.definitionLink} key={value}><span>{value}</span><b>Configure →</b></Link>)}</div>:<div className={styles.empty}>No missing rule is exposed by the current active requirements.</div>}
      </aside>
    </div>
  </div>;
}
