import React from 'react';
import type {EventActionAssessment,EventExecutionReadiness} from '@/domain/event-action-readiness';

export function EventExecutionReadinessSummary({readiness,canRepair=false,onRestore}:{readiness:EventExecutionReadiness;canRepair?:boolean;onRestore?:(assessment:EventActionAssessment)=>void}){
 return <section className="event-execution-readiness" aria-label="Execution readiness">
  <div className="cardhead"><div><span className="eyebrow">Execution readiness</span><h3>{readiness.state.replace('_',' ')}</h3></div><span className={`tag ${readiness.level==='CLEAR'?'green':readiness.level==='WARNING'?'yellow':'red'}`}>{readiness.level}</span></div>
  <div className="consequence-grid"><div className="consequence"><span>Required actions</span><b>{readiness.requiredActions}</b></div><div className="consequence"><span>Live actions</span><b>{readiness.liveActions}</b></div><div className="consequence"><span>Missing</span><b>{readiness.missing.length}</b></div><div className="consequence"><span>Unassigned</span><b>{readiness.unassigned.length}</b></div></div>
  {readiness.missing.length>0&&<div className="rows"><div className="row"><div><b>Missing approved actions</b><p>These required actions exist in the approved brief but are absent from live execution.</p></div></div>{readiness.missing.map(item=><div className="row" key={item.source.id}><div><b>{item.source.task}</b><p>{item.source.department} · stable action {item.source.sourceActionId||item.source.id}</p></div>{canRepair&&onRestore&&<button className="btn" onClick={()=>onRestore(item)}>Restore live action</button>}</div>)}</div>}
  {readiness.unassigned.length>0&&<div className="rows"><div className="row"><div><b>Unassigned execution actions</b><p>A named action owner is required before this event is ready.</p></div></div>{readiness.unassigned.map(item=><div className="row" key={item.id}><div><b>{item.task}</b><p>{item.department} · ACTION OWNER UNASSIGNED</p></div></div>)}</div>}
  {readiness.excluded.length>0&&<div className="rows"><div className="row"><div><b>Explicitly excluded from live execution</b><p>These approved brief items are retained with their exclusion reason and do not block readiness.</p></div></div>{readiness.excluded.map(item=><div className="row" key={item.source.id}><div><b>{item.source.task}</b><p>{item.reason}</p></div></div>)}</div>}
  {readiness.state==='READY'&&<p>All required approved actions are present in live execution and have named action owners.</p>}
  {readiness.state==='NOT_READY'&&<p role="alert">Execution is not ready. Resolve missing and unassigned required actions before execution starts.</p>}
 </section>;
}
