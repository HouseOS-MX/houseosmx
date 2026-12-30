import React from "react";
import type {EventPlan} from "@/domain/tools";
import {activityPlanningMeasures} from "@/domain/event-brief";

const List=({items,empty}:{items?:string[];empty:string})=>items?.length?<ul>{items.map((item,index)=><li key={`${item}-${index}`}>{item}</li>)}</ul>:<p>{empty}</p>;

export function EventBriefContext({plan,showTargets=true}:{plan:EventPlan;showTargets?:boolean}){
  const targets=activityPlanningMeasures(plan);
  return <section className="card" aria-label="Event overview">
    <div className="cardhead"><h3>Event overview</h3><span>{plan.status.replaceAll("_"," ")} brief · read only</span></div>
    <div className="event-command-promise"><span>Guest promise</span><p>{plan.guestPromise||"No guest promise recorded."}</p></div>
    <div className="event-command-brief">
      <article data-overview-section="intention"><span>01 · Intention</span><p>{plan.intention||"No intention recorded."}</p></article>
      <article data-overview-section="anti-standards"><span>02 · What this event must not become</span><List items={plan.antiStandards} empty="No anti-standard recorded."/></article>
      <article data-overview-section="property-expression"><span>03 · What makes this activity uniquely Apapacho</span><p>{plan.propertyExpression||"Not recorded for this event."}</p></article>
      <article data-overview-section="decision-rules"><span>04 · Decision Rules</span><List items={plan.decisionRules} empty="No decision rules recorded."/></article>
      {showTargets&&<article className="event-command-targets" data-overview-section="targets"><span>05 · Targets</span>{targets.length?targets.map(target=><div key={target.id} className="event-command-target"><b>{target.name}</b><p>{target.target??"Not set"} {target.unit||""}</p><small>Threshold: {target.successThreshold||"Not set"}</small><small>Assumptions: {target.planningAssumptions||"Not set"}</small></div>):<p>No approved planning targets recorded.</p>}</article>}
    </div>
  </section>;
}

// Event Command already has a working Day Sheet. Its reference view only
// needs supporting context and should not load the Event Builder editor.
export function EventCommandReference({plan,children}:{plan:EventPlan;children?:React.ReactNode}){
  return <section className="card event-command-execution-brief" aria-label="Approved execution brief">
    <div className="cardhead"><h3>Approved execution brief</h3><span>READ ONLY · CANONICAL PLAN</span></div>
    <p className="policy">Use this reference during execution. Live timing and status updates remain in the Day Sheet.</p>
    {children}
    <div className="event-command-supporting-context">
      <article><span>Dependencies / readiness</span><List items={plan.dependencies} empty="No plan-level dependencies recorded."/></article>
      <article><span>Contingencies</span><List items={plan.contingencies} empty="No contingencies recorded."/></article>
      <article><span>Execution notes</span><p>{plan.notes||"No execution notes recorded."}</p></article>
    </div>
  </section>;
}

export function BriefDetails({plan}:{plan:EventPlan}){
 return <><EventBriefContext plan={plan} showTargets={false}/><EventCommandReference plan={plan}/></>;
}
