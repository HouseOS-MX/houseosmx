import {eventActualVerifications} from './event-execution-plan';
import type {EventResultsSnapshot} from './event-results-draft';
import {sameEventResults} from './event-results-draft';
import type {EventPerformanceFactKey} from './tools';

export type EventResultsSaveScope='all'|'results'|'debrief';
export type EventResultsSaveIssue={field:string;message:string;inputId?:string};
export const eventFactLabels:Record<EventPerformanceFactKey,string>={FULL_NIGHT_BAR_REVENUE:'Bar revenue for the night',EVENT_ATTRIBUTED_BAR_REVENUE:'Event-attributed Bar revenue',UNIQUE_EVENT_PARTICIPANTS:'Unique event participants',AVERAGE_ATTENDANCE:'Average attendance',PEAK_ATTENDANCE:'Peak attendance',GUESTS_IN_HOUSE:'Guests in house'};
export const eventFactInputId=(key:string,field:string)=>`event-fact-${key}-${field}`;

/** Field guidance mirrors existing requirements; the server remains authoritative. */
export function eventResultsSaveIssues(results:EventResultsSnapshot,baseline?:EventResultsSnapshot):EventResultsSaveIssue[]{
 const issues:EventResultsSaveIssue[]=[];
 if(!results||typeof results!=='object')return issues;
 const facts=results.performance?.facts;
 for(const [key,fact] of Object.entries(facts&&typeof facts==='object'?facts:{})){
  if(key==='humanAttribution')continue;
  const label=eventFactLabels[key as EventPerformanceFactKey];
  if(!label){issues.push({field:'Occurrence facts',message:'An unsupported fact is present. Review the saved occurrence before retrying.'});continue;}
  const add=(field:string,message:string)=>issues.push({field:label,message,inputId:eventFactInputId(key,field)});
  if(!fact||!eventActualVerifications.includes(fact.verification)){add('verification','Choose Unknown / unverified, Verified source or Verified manual.');continue;}
  if(fact.value!==undefined&&!Number.isFinite(fact.value))add('value','Enter a finite numeric value or leave it unknown.');
  if(fact.verification==='UNKNOWN')continue;
  if(fact.value===undefined)add('value','A verified fact requires a value.');
  if(typeof fact.source!=='string'||!fact.source.trim())add('source','A verified fact requires a named source or observation method.');
  if(!fact.recordedAt)add('verification','Select the verification again to record its current verification time.');
  if(fact.verification==='VERIFIED_MANUAL'&&(typeof fact.actor!=='string'||!fact.actor.trim()))add('verification','Select Verified manual again to record the authenticated operator.');
  if(key==='FULL_NIGHT_BAR_REVENUE'&&fact.revenueSalesBasis!=='NET_FINISHED_ORDER_SALES'&&!sameEventResults(fact,baseline?.performance?.facts?.FULL_NIGHT_BAR_REVENUE))add('basis','Confirm Net finished-order sales. Gross sales and tips must not be substituted.');
 }
 for(const measure of Array.isArray(results.successMeasures)?results.successMeasures:[]){
  if(!measure||typeof measure!=='object')continue;
  const add=(message:string)=>issues.push({field:measure.name,message});
  if(measure.actual!==undefined&&!Number.isFinite(measure.actual))add('Enter a finite Actual or leave it unknown.');
  if(measure.actualVerification&&!eventActualVerifications.includes(measure.actualVerification))add('Choose a valid Actual verification.');
  if(measure.actualVerification&&measure.actualVerification!=='UNKNOWN'){
   if(measure.actual===undefined||typeof measure.actualSource!=='string'||!measure.actualSource.trim()||!measure.actualRecordedAt)add('A verified manual Actual requires a value, source and timestamp.');
   if(measure.actualVerification==='VERIFIED_MANUAL'&&(typeof measure.actualActor!=='string'||!measure.actualActor.trim()))add('A manually verified Actual requires an actor.');
  }
 }
 return issues;
}

export function eventResultsScopeSnapshot(plan:EventResultsSnapshot,scope:EventResultsSaveScope){
 return scope==='debrief'?{debrief:plan.debrief}:scope==='results'?{performance:plan.performance,successMeasures:plan.successMeasures}:{performance:plan.performance,successMeasures:plan.successMeasures,debrief:plan.debrief};
}
