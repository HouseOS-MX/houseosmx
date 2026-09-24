'use client';

import React from 'react';
import type {CalendarEvent,EventDebrief,EventPerformance,EventPlan,RosterPerson} from '@/domain/tools';
import {formatMeasureValue,measureActual,measureResultState,measureSourceDescription,measureVariance,updateResultMeasure} from '@/domain/event-execution-plan';
import {EMPTY_EVENT_DEBRIEF,standardRevisionRequested,type PriorOccurrenceLearning} from '@/domain/event-debrief';

const learningLabels:Record<'worked'|'improve'|'surprised'|'nextChange',string>={worked:'What worked?',improve:'What needs improvement?',surprised:'What surprised us?',nextChange:'What should change next time?'};
const performanceFields:[keyof Omit<EventPerformance,'recordedAt'|'notes'>,string][]=[['spotsSold','Spots / tickets sold'],['participants','Actual participants'],['guestsInHouse','Guests in house'],['capacity','Capacity'],['ticketPrice','Price / person · MXN'],['eventRevenue','Gross revenue · MXN'],['commissionAmount','Commission · MXN']];
const numberValue=(value:string)=>value===''?undefined:Number(value);

export function EventResultsPanel({plan,eventType,people=[],priorLearning,onChange,editable}:{plan:EventPlan;eventType?:CalendarEvent['type'];people?:RosterPerson[];priorLearning?:PriorOccurrenceLearning|null;onChange?:(plan:EventPlan)=>void;editable:boolean}){
 const performance=plan.performance||{};
 const setPerformance=(key:keyof EventPerformance,value:string)=>onChange?.({...plan,performance:{...performance,[key]:key==='notes'?value:numberValue(value),recordedAt:new Date().toISOString()}});
 const changeMeasure=(id:string,patch:Parameters<typeof updateResultMeasure>[1])=>onChange?.({...plan,successMeasures:(plan.successMeasures||[]).map(measure=>measure.id===id?updateResultMeasure(measure,patch):measure)});
 const debrief={...EMPTY_EVENT_DEBRIEF,...plan.debrief};
 const setDebrief=(patch:Partial<EventDebrief>)=>onChange?.({...plan,debrief:{...debrief,...patch}});
 const activePeople=people.filter(person=>person.active||person.id===debrief.improvementOwnerId).sort((a,b)=>a.name.localeCompare(b.name));
 const ownerValue=debrief.improvementOwnerId||'';
 const displayedOwnerValue=ownerValue||(debrief.improvementOwner?'__legacy__':'');
 const setOwner=(id:string)=>{if(id==='__legacy__')return;const owner=people.find(person=>person.id===id);setDebrief({improvementOwnerId:id||undefined,improvementOwner:owner?.name||''})};
 const isActivity=eventType?eventType==='ACTIVITY':Boolean(plan.activityStandardId);
 const net=performance.eventRevenue!==undefined&&performance.commissionAmount!==undefined?performance.eventRevenue-performance.commissionAmount:undefined;
 const participation=performance.participants!==undefined&&performance.guestsInHouse!==undefined&&performance.guestsInHouse>0?100*performance.participants/performance.guestsInHouse:undefined;
 return <section className="card tool-full" aria-label="Event results">
  <div className="cardhead"><h3>Results and learning</h3><span>EVENT COMMAND · ACTUALS ONLY</span></div>
  <p className="policy">Approved targets come from Event Builder. Record actuals and explanations here after execution. Missing actuals remain unknown; House OS does not fabricate performance or financial attribution.</p>
  <h4>Occurrence performance</h4><div className="formgrid">{performanceFields.map(([key,label])=><label key={key}><span className="eyebrow">{label}</span>{editable?<input type="number" min="0" value={(performance[key] as number|undefined)??''} onChange={event=>setPerformance(key,event.target.value)}/>:<p>{performance[key]??'Unknown'}</p>}</label>)}</div>
  <p>Net after commission: {net===undefined?'Unknown':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(net)} · Participation: {participation===undefined?'Unknown':`${participation.toFixed(1)}%`}</p>
  <label className="field">Result notes{editable?<textarea value={performance.notes||''} onChange={event=>setPerformance('notes',event.target.value)} placeholder="What happened?"/>:<p>{performance.notes||'Not recorded'}</p>}</label>
  <h4>Target results</h4>{!(plan.successMeasures||[]).length&&<p>No approved targets are available. Add and publish targets in Event Builder before recording results.</p>}
  <div className="event-results-list">{(plan.successMeasures||[]).map(measure=>{const actual=measureActual(measure,performance),derived=Boolean(measure.metric&&measure.metric!=='manual'),variance=measureVariance(measure.target,actual),state=measureResultState(measure.target,actual);return <article className="event-result" key={measure.id} aria-label={`${measure.name} result`}>
   <header><div><span className="eyebrow">Approved target</span><h5>{measure.name}</h5></div><span className={`event-result-state state-${state.toLowerCase().replace('_','-')}`}>{state.replace('_',' ')}</span></header>
   <div className="event-result-values"><div><span>Target</span><b>{formatMeasureValue(measure.target,measure.unit)}</b></div><div><span>Actual</span>{editable&&!derived?<input aria-label={`${measure.name} actual`} type="number" value={actual??''} placeholder="Unknown" onChange={event=>changeMeasure(measure.id,{actual:numberValue(event.target.value)})}/>:<b>{formatMeasureValue(actual,measure.unit)}</b>}</div><div><span>Variance</span><b>{variance===null?'Unknown':formatMeasureValue(variance,measure.unit,{signed:true})}</b></div></div>
   <p className="event-result-source">{measureSourceDescription(measure)}</p>
   <p className="event-result-meta">Success threshold: {measure.successThreshold||'Not set'} · Planning assumptions: {measure.planningAssumptions||'Not set'}</p>
   <label>Explanation{editable?<textarea value={measure.explanation||''} onChange={event=>changeMeasure(measure.id,{explanation:event.target.value})} placeholder="Explain the result or why the actual is still unknown."/>:<p>{measure.explanation||'Not recorded'}</p>}</label>
  </article>})}</div>
  <h4>Structured debrief</h4>
  <p className="policy">Learning stays on this occurrence. It does not rewrite planning targets, results, Activity Standards or recurring series.</p>
  {(Object.keys(learningLabels) as (keyof typeof learningLabels)[]).map(key=><label className="event-plan-debrief" key={key}>{learningLabels[key]}{editable?<textarea aria-label={learningLabels[key]} value={debrief[key]} onChange={event=>setDebrief({[key]:event.target.value})}/>:<p>{debrief[key]||'Not recorded'}</p>}</label>)}
  <label className="event-plan-debrief">Improvement owner{editable?<select aria-label="Improvement owner" value={displayedOwnerValue} onChange={event=>setOwner(event.target.value)}><option value="">Unassigned</option>{!ownerValue&&debrief.improvementOwner&&<option value="__legacy__">{debrief.improvementOwner} · retained assignment</option>}{activePeople.map(person=><option key={person.id} value={person.id}>{person.name} · {person.primaryFunction}</option>)}</select>:<p>{debrief.improvementOwner||'Unassigned'}</p>}</label>
  {isActivity?<div className="event-plan-debrief event-standard-review"><label><input type="checkbox" checked={standardRevisionRequested(debrief)} disabled={!editable} onChange={event=>setDebrief({standardRevisionNeeded:event.target.checked})}/> Standard revision needed</label><p className="policy">This records a Management review signal only. It does not revise the Standard or upgrade the recurring series.</p><label>Standard revision review note{editable?<textarea aria-label="Standard revision review note" value={debrief.standardRevision} onChange={event=>setDebrief({standardRevision:event.target.value})}/>:<p>{debrief.standardRevision||'Not recorded'}</p>}</label></div>:<p className="policy">Standard revision review applies only to Activities.</p>}
  {priorLearning&&<aside className="event-prior-learning" aria-label="Prior occurrence learning"><h5>Prior occurrence learning · read only</h5><p>{priorLearning.title} · {priorLearning.date}</p><dl><dt>What worked</dt><dd>{priorLearning.debrief.worked||'Not recorded'}</dd><dt>Needs improvement</dt><dd>{priorLearning.debrief.improve||'Not recorded'}</dd><dt>Change next time</dt><dd>{priorLearning.debrief.nextChange||'Not recorded'}</dd><dt>Owner</dt><dd>{priorLearning.debrief.improvementOwner||'Unassigned'}</dd></dl><p className="policy">Visible for review only; nothing is copied into this occurrence.</p></aside>}
 </section>;
}
