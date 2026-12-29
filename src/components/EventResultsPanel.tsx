'use client';

import React from 'react';
import type {CalendarEvent,EventActualFact,EventActualVerification,EventDebrief,EventPerformance,EventPerformanceFactKey,EventPlan,RosterPerson} from '@/domain/tools';
import {debriefQuestions as learningLabels} from '@/domain/event-closeout';
import {eventResultBasis,formatMeasureValue,labelBasis,measureActual,measureActualFact,measureResultState,measureSourceDescription,measureVariance,updateResultMeasure} from '@/domain/event-execution-plan';
import {eventNightPerformance,type EventNightBarRevenue} from '@/domain/event-night-bar-revenue';
import {barDailyGoal,LEGACY_BAR_GOAL} from '@/domain/bar-goals';
import {EMPTY_EVENT_DEBRIEF,standardRevisionRequested,type PriorOccurrenceLearning} from '@/domain/event-debrief';
import {eventFactInputId} from '@/domain/event-results-feedback';

const performanceFields:[keyof Pick<EventPerformance,'spotsSold'|'capacity'|'ticketPrice'|'commissionAmount'>,string][]=[['spotsSold','Spots / tickets sold'],['capacity','Capacity'],['ticketPrice','Price / person · MXN'],['commissionAmount','Commission · MXN']];
const factFields:[EventPerformanceFactKey,string,string][]=[
 ['FULL_NIGHT_BAR_REVENUE','BAR REVENUE FOR THE NIGHT','All verified Bar revenue for the defined night. This is not revenue attributed to the Activity/Event.'],
 ['EVENT_ATTRIBUTED_BAR_REVENUE','EVENT-ATTRIBUTED BAR REVENUE','Only revenue explicitly attributed to this Activity/Event.'],
 ['UNIQUE_EVENT_PARTICIPANTS','Unique event participants','People counted once for this event'],
 ['AVERAGE_ATTENDANCE','Average attendance','Average people present across defined checkpoints'],
 ['PEAK_ATTENDANCE','Peak attendance','Highest concurrent attendance observed'],
 ['GUESTS_IN_HOUSE','Guests in house','Verified eligible in-house population'],
];
const numberValue=(value:string)=>value===''?undefined:Number(value);
const emptyFact=():EventActualFact=>({verification:'UNKNOWN'});
const verificationLabel=(value:EventActualVerification)=>value.replaceAll('_',' ');

export function EventResultsPanel({plan,nightBarRevenue,eventDate,eventType,people=[],priorLearning,actorName='Authorized Event Command operator',onChange,editable,debriefEditable=editable}:{plan:EventPlan;nightBarRevenue?:EventNightBarRevenue;eventDate?:string;eventType?:CalendarEvent['type'];people?:RosterPerson[];priorLearning?:PriorOccurrenceLearning|null;actorName?:string;onChange?:(plan:EventPlan)=>void;editable:boolean;debriefEditable?:boolean}){
 const date=nightBarRevenue?.serviceDate||eventDate;
 const goal=date?barDailyGoal(date):LEGACY_BAR_GOAL;
 const recordedPerformance=plan.performance||{};
 const performance=eventNightPerformance(recordedPerformance,nightBarRevenue);
 const sourceNight=nightBarRevenue?.state==='VERIFIED_SOURCE'&&Boolean(nightBarRevenue.fact);
 const setPerformance=(key:keyof EventPerformance,value:string)=>onChange?.({...plan,performance:{...recordedPerformance,[key]:key==='notes'?value:numberValue(value),recordedAt:new Date().toISOString()}});
 const setFact=(key:EventPerformanceFactKey,patch:Partial<EventActualFact>)=>{const current=recordedPerformance.facts?.[key]||emptyFact(),next={...current,...patch};onChange?.({...plan,performance:{...recordedPerformance,facts:{...recordedPerformance.facts,[key]:next},recordedAt:new Date().toISOString()}})};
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
  <p className="policy">Enter each figure once. Verified results update the targets below. Parrot totals cover the whole night.</p>
  <h4>Occurrence facts</h4><p className="policy">Average attendance, peak attendance and unique participants are separate populations. Full-night Bar revenue and event-attributed revenue are separate revenue bases. A value becomes an Actual only after its verification and source are recorded.</p>
  <div className="event-results-list">{factFields.map(([key,label,definition])=>{
   const nightly=key==='FULL_NIGHT_BAR_REVENUE',revenue=nightly||key==='EVENT_ATTRIBUTED_BAR_REVENUE';
   const actualFact=performance.facts?.[key]||emptyFact(),fact=nightly&&sourceNight?actualFact:recordedPerformance.facts?.[key]||emptyFact();
   const canEditFact=editable&&!(nightly&&sourceNight),actual=actualFact.verification==='UNKNOWN'?undefined:actualFact.value;
   return <article className="event-result" key={key} aria-label={`${label} occurrence fact`}><header><div><span className="eyebrow">{nightly?'FULL-NIGHT BAR REVENUE':'Occurrence fact'}</span><h5>{label}</h5></div><span className={`event-result-state state-${actualFact.verification==='UNKNOWN'?'unknown':'met'}`}>{verificationLabel(actualFact.verification)}</span></header>
    {revenue&&!nightly&&canEditFact&&<div className="event-result-values"><b>{formatMeasureValue(actual,'MXN')}</b></div>}
    {nightly&&<section aria-label="Whole-night Bar performance">
     <div className="event-result-values"><div><span>Overall nightly Bar target</span><b>{formatMeasureValue(goal,'MXN')}</b></div><div><span>Whole-night net sales</span><b>{formatMeasureValue(actual,'MXN')}</b></div><div><span>Variance vs nightly target</span><b>{actual===undefined?'Unknown':formatMeasureValue(actual-goal,'MXN',{signed:true})}</b></div></div>
     <p className="policy">Existing Bar daily target · whole-night sales are not attributed to this Activity/Event. Saved planning targets below remain separate and unchanged.</p>
    </section>}
    <details className="result-method"><summary>Definition and source</summary><p>{definition}</p>
    {canEditFact&&<p className="policy" id={eventFactInputId(key,'help')}>To verify this fact, enter its value, choose verification and name the source. Verification records the current actor and time. Unknown / unverified input can be saved, but does not count as a verified Actual.</p>}
    {nightly&&<><p className="event-result-source">{actualFact.revenueSalesBasis==='NET_FINISHED_ORDER_SALES'?'NET FINISHED-ORDER SALES':'SALES BASIS NOT CONFIRMED'}</p>{nightBarRevenue&&<p className="policy">{nightBarRevenue.explanation}</p>}{sourceNight&&<p className="policy">Read from the canonical Parrot report. No manual re-entry is needed.</p>}{!sourceNight&&fact.value!==undefined&&fact.revenueSalesBasis!=='NET_FINISHED_ORDER_SALES'&&<p className="policy">Recorded value: {formatMeasureValue(fact.value,'MXN')} · {fact.revenueSalesBasis==='GROSS_BEFORE_DISCOUNTS'?'Gross before discounts is not the nightly net Actual.':'Its sales basis is not recorded. Confirm net finished-order sales before using it as the nightly Actual.'} The original record remains preserved.</p>}</>}
    </details><div className="event-plan-fields">{(!nightly||canEditFact)&&<label>Value{canEditFact?<input id={eventFactInputId(key,'value')} aria-describedby={eventFactInputId(key,'help')} aria-label={`${label} value`} type="number" min="0" value={fact.value??''} onChange={event=>setFact(key,{value:numberValue(event.target.value)})}/>:<p>{revenue?formatMeasureValue(actual,'MXN'):actual??'Unknown'}</p>}</label>}<label>Verification{canEditFact?<select id={eventFactInputId(key,'verification')} aria-describedby={eventFactInputId(key,'help')} aria-label={`${label} verification`} value={fact.verification} onChange={event=>setFactVerification(key,event.target.value as EventActualVerification)}><option value="UNKNOWN">Unknown / unverified</option><option value="VERIFIED_SOURCE">Verified source</option><option value="VERIFIED_MANUAL">Verified manual</option></select>:<p>{verificationLabel(actualFact.verification)}</p>}</label><label>Source{canEditFact?<input id={eventFactInputId(key,'source')} aria-describedby={eventFactInputId(key,'help')} aria-label={`${label} source`} value={fact.source||''} onChange={event=>setFact(key,{source:event.target.value})} placeholder="Named system, ledger or observation method"/>:<p>{fact.source||'Not recorded'}</p>}</label>{nightly&&canEditFact&&<label>Sales basis<select id={eventFactInputId(key,'basis')} aria-label="Nightly Bar sales basis" value={fact.revenueSalesBasis||''} onChange={event=>setFact(key,{revenueSalesBasis:event.target.value==='NET_FINISHED_ORDER_SALES'?'NET_FINISHED_ORDER_SALES':undefined})}><option value="">Not confirmed</option><option value="NET_FINISHED_ORDER_SALES">Net finished-order sales</option>{fact.revenueSalesBasis==='GROSS_BEFORE_DISCOUNTS'&&<option value="GROSS_BEFORE_DISCOUNTS">Recorded gross before discounts · not nightly net Actual</option>}</select></label>}</div>
    <p className="event-result-meta">Actor: {fact.actor||'Not recorded'} · Verified at: {fact.recordedAt||'Not recorded'}</p>
   </article>;
  })}</div>
  <h4>Other occurrence performance</h4><div className="formgrid">{performanceFields.map(([key,label])=><label key={key}><span className="eyebrow">{label}</span>{editable?<input type="number" min="0" value={(performance[key] as number|undefined)??''} onChange={event=>setPerformance(key,event.target.value)}/>:<p>{performance[key]??'Unknown'}</p>}</label>)}</div>
  {(performance.participants!==undefined||performance.eventRevenue!==undefined||performance.guestsInHouse!==undefined)&&<p className="policy">Legacy occurrence totals remain preserved for history. They are not treated as verified target Actuals until recorded in the typed occurrence facts above.</p>}
  <p>Net after commission: {net===undefined?'Unknown':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(net)} · Participation: {participation===undefined?'Unknown':`${participation.toFixed(1)}%`}</p>
  <label className="field">Result notes{editable?<textarea value={performance.notes||''} onChange={event=>setPerformance('notes',event.target.value)} placeholder="What happened?"/>:<p>{performance.notes||'Not recorded'}</p>}</label>
  <h4>Target results</h4>{!(plan.successMeasures||[]).length&&<p>No approved targets are available. Add and publish targets in Event Builder before recording results.</p>}
  <div className="event-results-list">{(plan.successMeasures||[]).map(saved=>{const measure=eventResultBasis(saved),adjusted=measure!==saved,actual=measureActual(measure,performance),derived=Boolean(measure.metric&&measure.metric!=='manual'),actualFact=measureActualFact(measure,performance),variance=adjusted?null:measureVariance(measure.target,actual),state=measureResultState(adjusted?undefined:measure.target,actual);return <article className="event-result" key={measure.id} aria-label={`${measure.name} result`}>
   <header><div><span className="eyebrow">Approved target</span><h5>{measure.name}</h5></div><span className={`event-result-state state-${state.toLowerCase().replace('_','-')}`}>{state.replace('_',' ')}</span></header>
   <div className="event-result-values"><div><span>{adjusted?'Original target':'Target'}</span><b>{formatMeasureValue(saved.target,saved.unit)}</b></div><div><span>Actual</span>{editable&&!derived?<input aria-label={`${measure.name} actual`} type="number" value={actual??''} placeholder="Unknown" onChange={event=>changeManualActual(measure.id,event.target.value)}/>:<b>{formatMeasureValue(actual,measure.unit)}</b>}</div><div><span>Variance</span><b>{adjusted?'Not comparable':variance===null?'Unknown':formatMeasureValue(variance,measure.unit,{signed:true})}</b></div></div>
   {adjusted&&<details><summary>Original target uses a different calculation</summary>
    <p>Original revenue basis · {labelBasis(saved.numerator||'unspecified')} · Original population · {labelBasis(saved.denominator||'unspecified')}. The original target is preserved and excluded from scoring.</p>
   </details>}
   <details className="result-method"><summary>How this is calculated</summary><p className="event-result-source">{measureSourceDescription(measure)}</p>
   {measure.metric==='eventRevenue'&&<p className="policy">Saved planning target · {measure.numerator==='FULL_NIGHT_BAR_REVENUE'||!measure.numerator&&measure.measurementScope==='FULL_NIGHT_BAR'?'full-night Bar revenue':'event-attributed Bar revenue'}. This is separate from the overall nightly Bar target.{!measure.numerator&&!measure.measurementScope?' No revenue basis was saved with this historical target; the existing event-attributed calculation is retained. Review its intended basis through Event Builder governance.':''}</p>}
   <p className="event-result-meta">Scope: {labelBasis(measure.measurementScope||'OCCURRENCE')} · Revenue basis: {measure.numerator?labelBasis(measure.numerator):'Not applicable / not defined'} · Population: {measure.denominator?labelBasis(measure.denominator):'Not applicable / not defined'}</p>
   <p className="event-result-meta">Actual truth: {actualFact?.verification?verificationLabel(actualFact.verification):'UNKNOWN'} · Source: {actualFact?.source||'Not recorded'} · Actor: {actualFact?.actor||'Not recorded'} · Verified at: {actualFact?.recordedAt||'Not recorded'}</p>
   {!derived&&measure.actual!==undefined&&!measure.actualVerification&&<p className="policy">A historical manual value ({formatMeasureValue(measure.actual,measure.unit)}) is preserved but remains unverified, so the canonical Actual is Unknown.</p>}
   <p className="event-result-meta">Success threshold: {measure.successThreshold||'Not set'} · Planning assumptions: {measure.planningAssumptions||'Not set'}</p>
   </details><label>Explanation{editable?<textarea value={measure.explanation||''} onChange={event=>changeMeasure(measure.id,{explanation:event.target.value})} placeholder="Explain the result or why the actual is still unknown."/>:<p>{measure.explanation||'Not recorded'}</p>}</label>
  </article>})}</div>
  <h4>Structured debrief</h4>
  <p className="policy">Learning stays on this occurrence. It does not rewrite planning targets, results, Activity Standards or recurring series.</p>
  {(Object.keys(learningLabels) as (keyof typeof learningLabels)[]).map(key=><label className="event-plan-debrief" key={key}>{learningLabels[key]}{debriefEditable?<textarea id={'event-debrief-'+key} aria-label={learningLabels[key]} value={debrief[key]} onChange={event=>setDebrief({[key]:event.target.value})}/>:<p>{debrief[key]||'Not recorded'}</p>}</label>)}
  <label className="event-plan-debrief">Improvement owner{debriefEditable?<select id="event-debrief-improvementOwner" aria-label="Improvement owner" value={displayedOwnerValue} onChange={event=>setOwner(event.target.value)}><option value="">Unassigned</option>{!ownerValue&&debrief.improvementOwner&&<option value="__legacy__">{debrief.improvementOwner} · retained assignment</option>}{activePeople.map(person=><option key={person.id} value={person.id}>{person.name} · {person.primaryFunction}</option>)}</select>:<p>{debrief.improvementOwner||'Unassigned'}</p>}</label>
  {isActivity?<div className="event-plan-debrief event-standard-review"><label><input type="checkbox" checked={standardRevisionRequested(debrief)} disabled={!debriefEditable} onChange={event=>setDebrief({standardRevisionNeeded:event.target.checked})}/> Standard revision needed</label><p className="policy">This records a Management review signal only. It does not revise the Standard or upgrade the recurring series.</p><label>Standard revision review note{debriefEditable?<textarea id="event-debrief-standardRevision" aria-label="Standard revision review note" value={debrief.standardRevision} onChange={event=>setDebrief({standardRevision:event.target.value})}/>:<p>{debrief.standardRevision||'Not recorded'}</p>}</label></div>:<p className="policy">Standard revision review applies only to Activities.</p>}
  <label className="event-plan-debrief">Notes <span className="policy">(optional)</span>{debriefEditable?<textarea aria-label="Notes" value={debrief.notes??''} onChange={event=>setDebrief({notes:event.target.value})}/>:<p style={{whiteSpace:'pre-wrap'}}>{debrief.notes||'Not recorded'}</p>}</label>
  {priorLearning&&<aside className="event-prior-learning" aria-label="Prior occurrence learning"><h5>Prior occurrence learning · read only</h5><p>{priorLearning.title} · {priorLearning.date}</p><dl><dt>What worked</dt><dd>{priorLearning.debrief.worked||'Not recorded'}</dd><dt>Needs improvement</dt><dd>{priorLearning.debrief.improve||'Not recorded'}</dd><dt>Change next time</dt><dd>{priorLearning.debrief.nextChange||'Not recorded'}</dd><dt>Owner</dt><dd>{priorLearning.debrief.improvementOwner||'Unassigned'}</dd></dl><p className="policy">Visible for review only; nothing is copied into this occurrence.</p></aside>}
 </section>;
}
