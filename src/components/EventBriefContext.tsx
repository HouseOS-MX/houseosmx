import type {EventPlan} from "@/domain/tools";

const List=({items,empty}:{items?:string[];empty:string})=>items?.length?<ul>{items.map((item,index)=><li key={`${item}-${index}`}>{item}</li>)}</ul>:<p>{empty}</p>;

export function EventBriefContext({plan}:{plan:EventPlan}){
  return <section className="card" aria-label="Published planning context">
    <div className="cardhead"><h3>Published planning context</h3><span>brief → execution</span></div>
    <div className="event-command-brief">
      <div><span>Intention</span><p>{plan.intention||"No intention recorded."}</p><b>Guest promise</b><p>{plan.guestPromise||"No guest promise recorded."}</p></div>
      <div><span>Must not become</span><List items={plan.antiStandards} empty="No anti-standard recorded."/></div>
      <div><span>Uniquely Apapacho</span><p>{plan.propertyExpression||"No property-specific expression recorded."}</p><List items={plan.experienceStandards} empty="No guest experience standards recorded."/></div>
      <div><span>Decision rules</span><List items={plan.decisionRules} empty="No decision rules recorded."/></div>
    </div>
  </section>;
}
