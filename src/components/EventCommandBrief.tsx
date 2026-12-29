import React from "react";
import {EventExecutionPlan} from "@/components/EventExecutionPlan";
import type {EventPlan} from "@/domain/tools";

const List=({items,empty}:{items?:string[];empty:string})=>items?.length?<ul>{items.map((item,index)=><li key={`${item}-${index}`}>{item}</li>)}</ul>:<p>{empty}</p>;

export function EventCommandBrief({plan,referenceOnly=false}:{plan:EventPlan;referenceOnly?:boolean}){
  return <section className="card event-command-execution-brief" aria-label="Approved execution brief">
    <div className="cardhead"><h3>Approved execution brief</h3><span>READ ONLY · CANONICAL PLAN</span></div>
    <p className="policy">Use this reference during execution. Live timing and status updates remain in the Day Sheet.</p>
    {!referenceOnly&&<EventExecutionPlan plan={plan}/>}
    <div className="event-command-supporting-context">
      <article><span>Dependencies / readiness</span><List items={plan.dependencies} empty="No plan-level dependencies recorded."/></article>
      <article><span>Contingencies</span><List items={plan.contingencies} empty="No contingencies recorded."/></article>
      <article><span>Execution notes</span><p>{plan.notes||"No execution notes recorded."}</p></article>
    </div>
  </section>;
}
