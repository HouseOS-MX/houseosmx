'use client';

import React from 'react';
import type {CalendarEvent,EventActualFact,EventActualVerification,EventDebrief,EventPerformance,EventPerformanceFactKey,EventPlan,RosterPerson} from '@/domain/tools';
import {formatMeasureValue,labelBasis,measureActual,measureActualFact,measureResultState,measureSourceDescription,measureVariance,updateResultMeasure} from '@/domain/event-execution-plan';
import {EMPTY_EVENT_DEBRIEF,standardRevisionRequested,type PriorOccurrenceLearning} from '@/domain/event-debrief';

const learningLabels:Record<'worked'|'improve'|'surprised'|'nextChange',string>={worked:'What worked?',improve:'What needs improvement?',surprised:'What surprised us?',nextChange:'What should change next time?'};
const performanceFields:[keyof Pick<EventPerformance,'spotsSold'|'capacity'|'ticketPrice'|'commissionAmount'>,string][]=[['spotsSold','Spots / tickets sold'],['capacity','Capacity'],['ticketPrice','Price / person · MXN'],['commissionAmount','Commission · MXN']];
const factFields:[EventPerformanceFactKey,string,string][]=[
 ['UNIQUE_EVENT_PARTICIPANTS','Unique event participants','People counted once for this event'],
 ['AVERAGE_ATTENDANCE','Average attendance','Average people present across defined checkpoints'],
 ['PEAK_ATTENDANCE','Peak attendance','Highest concurrent attendance observed'],
 ['GUESTS_IN_HOUSE','Guests in house','Verified eligible in-house population'],
 ['FULL_NIGHT_BAR_REVENUE','Full-night Bar revenue','All verified Bar revenue for the defined night'],
 ['EVENT_ATTRIBUTED_BAR_REVENUE','Event-attributed Bar revenue','Revenue explicitly attributed to this event'],
];
const numberValue=(value:string)=>value===''?undefined:Number(value);
const emptyFact=():EventActualFact=>({verification:'UNKNOWN'});
const verificationLabel=(value:EventActualVerification)=>value.replaceAll('_',' ');

export function EventResultsPanel({plan,eventType,people=[],priorLearning,actorName='Authorized Event Command operator',onChange,editable}:{plan:EventPlan;eventType?:CalendarEvent['type'];people?:RosterPerson[];priorLearning?:PriorOccurrenceLearning|null;actorName?:string;onChange?:(plan:EventPlan)=>void;editable:boolean}){
 const performance=plan.performance||{};
 const setPerformance=(key:keyof EventPerformance,value:string)=>onChange?.({...plan,performance:{...performance,[key]:key==='notes'?value:numberValue(value),recordedAt:new Date().toISOString()}});
 const setFact=(key:EventPerformanceFactKey,patch:Partial<EventActualFact>)=>{const current=performance.facts?.[key]||emptyFact(),next={...current,...patch};onChange?.({...plan,performance:{...performance,facts:{...performance.facts,[key]:next},recordedAt:new Date().toISOString()}})};
 const setFactVerification=(key:EventPerformanceFactKey,verification:EventActualVerification)=>setFact(key,{verification,actor:verification==='VERIFIED_MANUAL'?actorName:undefined,recordedAt:verification==='UNKNOWN'?undefined:new Date().toISOString()});
 const changeMeasure=(id:string,patch:Parameters<typeof updateResultMeasure>[1])=>onChange?.({...plan,successMeasures:(plan.successMeasures||[]).map(measure=>measure.id===id?updateResultMeasure(measure,patch):measure)});
 const changeManualActual=(id:string,value:string)=>{const actual=numberValue(value);changeMeasure(id,actual===undefined?{actual:undefined,actualVerification:'UNKNOWN',actualSource:undefined,actualActor:undefined,actualRecordedAt:undefined}:{actual,actualVerification:'VERIFIED_MANUAL',actualSource:'Event Command manual entry',actualActor:actorName,actualRecordedAt:new Date().toISOString()})};
 const debrief={...EMPTY_EVENT_DEBRIEF,...plan.debrief};
 const setDebrief=(patch:Partial<EventDebrief>)=>onChange?.({...plan,debrief:{...debrief,...patch}});
 const activePeople=people.filter(person=>person.active||person.id===debrief.improvementOwnerId).sort((a,b)=>a.name.localeCompare(b.name));
 const ownerValue=debrief.improvementOwnerId||'';
 const displayedOwnerValue=ownerValue||(debrief.improvementOwner?'__legacy__':'');
 const setOwner=(id:string)=>{if(id==='__legacy__')return;const owner=people.find(person=>person.id===id);setDebrief({improvementOwnerId:id||undefined,improvementOwner:owner?.name||''})};
 const isActivity=eventType?eventType==='ACTIVITY':Boolean(plan.activityStandardId);
 const fullNightRevenue=performance.facts?.FULL_NIGHT_BAR_REVENUE?.verification!=='UNKNOWN'?performance.facts?.FULL_NIGHT_BAR_REVENUE?.value:undefined;
 const uniqueParticipants=performance.facts?.UNIQUE_EVENT_PARTICIPANTS?.verification!=='UNKNOWN'?performance.facts?.UNIQUE_EVENT_PARTICIPANTS?.value:undefined;
 const guestsInHouse=performance.facts?.GUESTS_IN_HOUSE?.verification!=='UNKNOWN'?performance.facts?.GUESTS_IN_HOUSE?.value:undefined;
 const net=fullNightRevenue!==undefined&&performance.commissionAmount!==undefined?fullNightRevenue-performance.commissionAmount:undefined;
 const participation=uniqueParticipants!==undefined&&guestsInHouse!==undefined&&guestsInHouse>0?100*uniqueParticipants/guestsInHouse:undefined;
 return <section className="card tool-full" aria-label="Event results">
  <div className="cardhead"><h3>Results and learning</h3><span>EVENT COMMAND · ACTUALS ONLY</span></div>
  <p className="policy">Approved targets come from Event Builder. Record actuals and explanations here after execution. Missing actuals remain unknown; House OS does not fabricate performance or financial attribution.</p>
  <h4>Occurrence facts</h4><p className="policy">Average attendance, peak attendance and unique participants are separate populations. Full-night Bar revenue and event-attributed revenue are separate revenue bases. A value becomes an Actual only after its verification and source are recorded.</p>
  <div className="event-results-list">{factFields.map(([key,label,definition])=>{const fact=performance.facts?.[key]||emptyFact();return <article className="event-result" key={key} aria-label={`${label} occurrence fact`}><header><div><span className="eyebrow">Occurrence fact</span><h5>{label}</h5></div><span className={`event-result-state state-${fact.verification==='UNKNOWN'?'unknown':'met'}`}>{verificationLabel(fact.verification)}</span></header><p>{definition}</p><div className="event-plan-fields"><label>Value{editable?<input aria-label={`${label} value`} type="number" min="0" value={fact.value??''} onChange={event=>setFact(key,{value:numberValue(event.target.value)})}/>:<p>{fact.value??'Unknown'}</p>}</label><label>Verification{editable?<select aria-label={`${label} verification`} value={fact.verification} onChange={event=>setFactVerification(key,event.target.value as EventActualVerification)}><option value="UNKNOWN">Unknown / unverified</option><option value="VERIFIED_SOURCE">Verified source</option><option value="VERIFIED_MANUAL">Verified manual</option></select>:<p>{verificationLabel(fact.verification)}</p>}</label><label>Source{editable?<input aria-label={`${label} source`} value={fact.source||''} onChange={event=>setFact(key,{source:event.target.value})} placeholder="Named system, ledger or observation method"/>:<p>{fact.source||'Not recorded'}</p>}</label></div><p className="event-result-meta">Actor: {fact.actor||'Not recorded'} · Verified at: {fact.recordedAt||'Not recorded'}</p></article>})}</div>
  <h4>Other occurrence performance</h4><div className="formgrid">{performanceFields.map(([key,label])=><label key={key}><span className="eyebrow">{label}</span>{editable?<input type="number" min="0" value={(performance[key] as number|undefined)??''} onChange={event=>setPerformance(key,event.target.value)}/>:<p>{performance[key]??'Unknown'}</p>}</label>)}</div>
  {(performance.participants!==undefined||performance.eventRevenue!==undefined||performance.guestsInHouse!==undefined)&&<p className="policy">Legacy occurrence totals remain preserved for history. They are not treated as verified target Actuals until recorded in the typed occurrence facts above.</p>}
  <p>Net after commission: {net===undefined?'Unknown':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(net)} · Participation: {participation===undefined?'Unknown':`${participation.toFixed(1)}%`}</p>
  <label className="field">Result notes{editable?<textarea value={performance.notes||''} onChange={event=>setPerformance('notes',event.target.value)} placeholder="What happened?"/>:<p>{performance.notes||'Not recorded'}</p>}</label>
  <h4>Target results</h4>{!(plan.successMeasures||[]).length&&<p>No approved targets are available. Add and publish targets in Event Builder before recording results.</p>}
  <div className="event-results-list">{(plan.successMeasures||[]).map(measure=>{const actual=measureActual(measure,performance),derived=Boolean(measure.metric&&measure.metric!=='manual'),actualFact=measureActualFact(measure,performance),variance=measureVariance(measure.target,actual),state=measureResultState(measure.target,actual);return <article className="event-result" key={measure.id} aria-label={`${measure.name} result`}>
   <header><div><span className="eyebrow">Approved target</span><h5>{measure.name}</h5></div><span className={`event-result-state state-${state.toLowerCase().replace('_','-')}`}>{state.replace('_',' ')}</span></header>
   <div className="event-result-values"><div><span>Target</span><b>{formatMeasureValue(measure.target,measure.unit)}</b></div><div><span>Actual</span>{editable&&!derived?<input aria-label={`${measure.name} actual`} type="number" value={actual??''} placeholder="Unknown" onChange={event=>changeManualActual(measure.id,event.target.value)}/>:<b>{formatMeasureValue(actual,measure.unit)}</b>}</div><div><span>Variance</span><b>{variance===null?'Unknown':formatMeasureValue(variance,measure.unit,{signed:true})}</b></div></div>
   <p className="event-result-source">{measureSourceDescription(measure)}</p>
   <p className="event-result-meta">Scope: {labelBasis(measure.measurementScope||'OCCURRENCE')} · Revenue basis: {measure.numerator?labelBasis(measure.numerator):'Not applicable / not defined'} · Population: {measure.denominator?labelBasis(measure.denominator):'Not applicable / not defined'}</p>
   <p className="event-result-meta">Actual truth: {actualFact?.verification?verificationLabel(actualFact.verification):'UNKNOWN'} · Source: {actualFact?.source||'Not recorded'} · Actor: {actualFact?.actor||'Not recorded'} · Verified at: {actualFact?.recordedAt||'Not recorded'}</p>
   {!derived&&measure.actual!==undefined&&!measure.actualVerification&&<p className="policy">A historical manual value ({formatMeasureValue(measure.actual,measure.unit)}) is preserved but remains unverified, so the canonical Actual is Unknown.</p>}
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
