'use client';

import React from 'react';
import type {EventDebrief,EventPerformance,EventPlan} from '@/domain/tools';
import {measureActual,measureVariance,updateResultMeasure} from '@/domain/event-execution-plan';

const emptyDebrief:EventDebrief={worked:'',improve:'',surprised:'',nextChange:'',improvementOwner:'',standardRevision:''};
const debriefLabels:Record<keyof EventDebrief,string>={worked:'What worked?',improve:'What needs improvement?',surprised:'What surprised us?',nextChange:'What should change next time?',improvementOwner:'Improvement owner',standardRevision:'Does the Standard need revision? Explain.'};
const performanceFields:[keyof Omit<EventPerformance,'recordedAt'|'notes'>,string][]=[['spotsSold','Spots / tickets sold'],['participants','Actual participants'],['guestsInHouse','Guests in house'],['capacity','Capacity'],['ticketPrice','Price / person · MXN'],['eventRevenue','Gross revenue · MXN'],['commissionAmount','Commission · MXN']];
const numberValue=(value:string)=>value===''?undefined:Number(value);

export function EventResultsPanel({plan,onChange,editable}:{plan:EventPlan;onChange?:(plan:EventPlan)=>void;editable:boolean}){
 const performance=plan.performance||{};
 const setPerformance=(key:keyof EventPerformance,value:string)=>onChange?.({...plan,performance:{...performance,[key]:key==='notes'?value:numberValue(value),recordedAt:new Date().toISOString()}});
 const changeMeasure=(id:string,patch:Parameters<typeof updateResultMeasure>[1])=>onChange?.({...plan,successMeasures:(plan.successMeasures||[]).map(measure=>measure.id===id?updateResultMeasure(measure,patch):measure)});
 const setDebrief=(key:keyof EventDebrief,value:string)=>onChange?.({...plan,debrief:{...emptyDebrief,...plan.debrief,[key]:value}});
 const net=performance.eventRevenue!==undefined&&performance.commissionAmount!==undefined?performance.eventRevenue-performance.commissionAmount:undefined;
 const participation=performance.participants!==undefined&&performance.guestsInHouse!==undefined&&performance.guestsInHouse>0?100*performance.participants/performance.guestsInHouse:undefined;
 return <section className="card tool-full" aria-label="Event results">
  <div className="cardhead"><h3>Results and learning</h3><span>EVENT COMMAND · ACTUALS ONLY</span></div>
  <p className="policy">Approved targets come from Event Builder. Record actuals and explanations here after execution. Missing actuals remain unknown; House OS does not fabricate performance or financial attribution.</p>
  <h4>Occurrence performance</h4><div className="formgrid">{performanceFields.map(([key,label])=><label key={key}><span className="eyebrow">{label}</span>{editable?<input type="number" min="0" value={(performance[key] as number|undefined)??''} onChange={event=>setPerformance(key,event.target.value)}/>:<p>{performance[key]??'Unknown'}</p>}</label>)}</div>
  <p>Net after commission: {net===undefined?'Unknown':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(net)} · Participation: {participation===undefined?'Unknown':`${participation.toFixed(1)}%`}</p>
  <label className="field">Result notes{editable?<textarea value={performance.notes||''} onChange={event=>setPerformance('notes',event.target.value)} placeholder="What happened?"/>:<p>{performance.notes||'Not recorded'}</p>}</label>
  <h4>Target results</h4>{!(plan.successMeasures||[]).length&&<p>No approved targets are available. Add and publish targets in Event Builder before recording results.</p>}
  {(plan.successMeasures||[]).map(measure=>{const actual=measureActual(measure,performance),derived=measure.metric&&measure.metric!=='manual';const variance=measureVariance(measure.target,actual);return <div className="event-plan-fields" key={measure.id}>
   <p>Target: {measure.name}</p><p>Planned: {measure.target??'Not set'} {measure.unit}</p><p>Success threshold: {measure.successThreshold||'Not set'}</p>
   <label>Actual{editable?<input type="number" readOnly={Boolean(derived)} value={actual??''} onChange={event=>changeMeasure(measure.id,{actual:numberValue(event.target.value)})}/>:<p>{actual??'Unknown'}</p>}</label>
   <p>Variance: {variance??'Unknown'} {measure.unit}</p>
   <label>Explanation{editable?<input value={measure.explanation||''} onChange={event=>changeMeasure(measure.id,{explanation:event.target.value})}/>:<p>{measure.explanation||'Not recorded'}</p>}</label>
  </div>})}
  <h4>Structured debrief</h4>{(Object.keys(debriefLabels) as (keyof EventDebrief)[]).map(key=><label className="event-plan-debrief" key={key}>{debriefLabels[key]}{editable?<textarea value={plan.debrief?.[key]||''} onChange={event=>setDebrief(key,event.target.value)}/>:<p>{plan.debrief?.[key]||'Not recorded'}</p>}</label>)}
 </section>;
}
