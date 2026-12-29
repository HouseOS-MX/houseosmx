import type {EventActualFact,EventActualVerification,EventMeasurementScope,EventPlan,EventDepartmentWork,EventSuccessMeasure,EventPerformance,EventPerformanceFactKey,EventPopulationBasis,EventRevenueBasis} from './tools';
import {AVERAGE_GUEST_SPEND_DEFINITION,averageGuestSpendActual,averageGuestSpendDefinitionError,hasAverageGuestSpendBasis} from './event-average-guest-spend';
export const eventDepartments=['Front Desk','Marketing','Operations','Bar','Security','Maintenance','Cleaning','Management','Activities','Night','Owners','All'] as const;
export const eventPhases=['BEFORE','DURING','AFTER'] as const;
export const eventActualVerifications=['VERIFIED_SOURCE','VERIFIED_MANUAL','UNKNOWN'] as const satisfies readonly EventActualVerification[];
export const eventMeasurementScopes=['OCCURRENCE','FULL_NIGHT_BAR','EVENT_ATTRIBUTED_BAR'] as const satisfies readonly EventMeasurementScope[];
export const eventRevenueBases=['FULL_NIGHT_BAR_REVENUE','EVENT_ATTRIBUTED_BAR_REVENUE'] as const satisfies readonly EventRevenueBasis[];
export const eventPopulationBases=['UNIQUE_EVENT_PARTICIPANTS','AVERAGE_ATTENDANCE','PEAK_ATTENDANCE','GUESTS_IN_HOUSE'] as const satisfies readonly EventPopulationBasis[];
const eventFactKeys=new Set<EventPerformanceFactKey>([...eventRevenueBases,...eventPopulationBases]);
export type EventPlanDraftState={draft:EventPlan;baseline:EventPlan;conflict:boolean};
const samePlan=(left:EventPlan,right:EventPlan)=>JSON.stringify(left)===JSON.stringify(right);
/** Keep local edits across passive refreshes while retaining the original CAS baseline. */
export function reconcileEventPlanDraft(current:EventPlanDraftState,incoming:EventPlan):EventPlanDraftState{
 if(current.baseline.eventId!==incoming.eventId)return {draft:incoming,baseline:incoming,conflict:false};
 if(samePlan(current.baseline,incoming))return current;
 if(samePlan(current.draft,current.baseline))return {draft:incoming,baseline:incoming,conflict:false};
 return {...current,conflict:true};
}
export function executionPlanError(plan:EventPlan,previous?:EventPlan):string|null{
 const rows=plan.departmentWork||[],ids=new Set(rows.map(r=>r.id));
 if(ids.size!==rows.length||rows.some(r=>!r.id))return 'Each action needs a unique ID and a required outcome.';
 for(const row of rows){
  const priorRow=previous?.departmentWork?.find(item=>item.id===row.id);
  if(!row.task.trim()&&(!priorRow||JSON.stringify(priorRow)!==JSON.stringify(row)))return 'Each action needs a unique ID and a required outcome.';
  if(!eventDepartments.includes(row.department)||!['OPEN','BLOCKED','DONE'].includes(row.status))return 'Invalid action department or status.';
  if(row.phase&&!eventPhases.includes(row.phase))return 'Invalid event phase.';
  if(row.supportingDepartments?.some(d=>!eventDepartments.includes(d)))return 'Invalid supporting department.';
  if(row.scheduledAt&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(row.scheduledAt))return 'Use a Mexico City calendar date and time for the action.';
  if(row.dependencyIds?.some(id=>id===row.id||!ids.has(id)))return 'Dependencies must reference another action in this event.';
  // Retain an unchanged legacy exclusion; any new or edited exclusion still needs a reason.
  if(row.executionRequired===false&&!row.executionExclusionReason?.trim()&&(!priorRow||JSON.stringify(priorRow)!==JSON.stringify(row)))return 'Non-execution actions require an explicit exclusion reason.';
  if(row.executionRequired!==false&&row.executionExclusionReason?.trim())return 'Only excluded actions may have an execution exclusion reason.';
  if(row.status==='BLOCKED'&&!row.blockedReason?.trim()&&(!priorRow||JSON.stringify(priorRow)!==JSON.stringify(row)))return 'Blocked actions require a reason.';
 }
 const visiting=new Set<string>(),done=new Set<string>();
 const cycle=(id:string):boolean=>{if(visiting.has(id))return true;if(done.has(id))return false;visiting.add(id);for(const dep of rows.find(r=>r.id===id)?.dependencyIds||[])if(cycle(dep))return true;visiting.delete(id);done.add(id);return false;};
 if(rows.some(r=>cycle(r.id)))return 'Dependencies cannot form a cycle.';
 const measures=plan.successMeasures||[];
 if(new Set(measures.map(m=>m.id)).size!==measures.length||measures.some(m=>!m.id))return 'Success measures need unique IDs.';
 if(measures.some(m=>m.metric&&!['manual','participants','eventRevenue','participationRate','averageGuestSpend'].includes(m.metric)))return 'Invalid success measure source.';
 if(measures.some(m=>!m.name.trim()||[m.target,m.actual].some(n=>n!==undefined&&!Number.isFinite(n))))return 'Success measures need a name and finite values, or leave unknown values blank.';
 if(measures.some(m=>m.measurementScope&&!eventMeasurementScopes.includes(m.measurementScope)))return 'Invalid success measure scope.';
 if(measures.some(m=>m.numerator&&!eventRevenueBases.includes(m.numerator)))return 'Invalid success measure revenue basis.';
 if(measures.some(m=>m.denominator&&!eventPopulationBases.includes(m.denominator)))return 'Invalid success measure population.';
 if(measures.some(m=>m.actualVerification&&!eventActualVerifications.includes(m.actualVerification)))return 'Invalid manual actual verification state.';
 const participationError=participationPlanningError(measures,previous?.successMeasures,plan.status==='PUBLISHED'&&previous?.status!=='PUBLISHED');
 if(participationError)return participationError;
 const planningDefinition=(m:EventSuccessMeasure)=>JSON.stringify([m.metric||'manual',m.unit,m.measurementScope,m.numerator,m.denominator,m.intendedActualSource]);
 const completeDefinition=(m:EventSuccessMeasure)=>!m.metric||m.metric==='manual'?true:m.metric==='participants'?Boolean(m.denominator):m.metric==='eventRevenue'?Boolean(m.numerator):m.metric==='participationRate'?Boolean(m.denominator):Boolean(m.numerator&&m.denominator);
 for(const measure of measures)if(!completeDefinition(measure)){
  const prior=previous?.successMeasures?.find(row=>row.id===measure.id);
  if(!prior||planningDefinition(prior)!==planningDefinition(measure))return 'Define the target scope, revenue basis and population before saving this target.';
 }
 for(const measure of measures){const invalid=averageGuestSpendDefinitionError(measure),prior=previous?.successMeasures?.find(row=>row.id===measure.id);if(invalid&&(!prior||planningDefinition(prior)!==planningDefinition(measure)))return invalid;}
 return eventResultsError(plan);
}
/** Results validation is independent of unrelated action and planning validation. */
export function eventResultsError(plan:Pick<EventPlan,'performance'|'successMeasures'>):string|null{
 const measures=plan.successMeasures||[];
 if(measures.some(m=>m.actual!==undefined&&!Number.isFinite(m.actual)))return 'Success measures need a name and finite values, or leave unknown values blank.';
 if(measures.some(m=>m.actualVerification&&!eventActualVerifications.includes(m.actualVerification)))return 'Invalid manual actual verification state.';
 // The canonical dictionary can carry server-owned attribution alongside its facts.
 const facts=Object.entries(plan.performance?.facts||{}).filter(([key])=>key!=='humanAttribution') as [EventPerformanceFactKey,EventActualFact][];
 if(facts.some(([key,fact])=>!eventFactKeys.has(key)||!eventActualVerifications.includes(fact.verification)))return 'Invalid occurrence fact.';
 if(facts.some(([,fact])=>fact.value!==undefined&&!Number.isFinite(fact.value)))return 'Occurrence facts need finite values, or leave unknown values blank.';
 if(facts.some(([,fact])=>fact.verification!=='UNKNOWN'&&(fact.value===undefined||!fact.source?.trim()||!fact.recordedAt)))return 'Verified occurrence facts require a value, source and timestamp.';
 if(facts.some(([,fact])=>fact.verification==='VERIFIED_MANUAL'&&!fact.actor?.trim()))return 'Manually verified occurrence facts require an actor.';
 if(measures.some(m=>m.actualVerification&&m.actualVerification!=='UNKNOWN'&&(m.actual===undefined||!m.actualSource?.trim()||!m.actualRecordedAt)))return 'Verified manual actuals require a value, source and timestamp.';
 if(measures.some(m=>m.actualVerification==='VERIFIED_MANUAL'&&!m.actualActor?.trim()))return 'Manually verified actuals require an actor.';
 return null;
}
export function unresolvedDependencies(row:EventDepartmentWork,rows:EventDepartmentWork[]){return (row.dependencyIds||[]).filter(id=>rows.find(r=>r.id===id)?.status!=='DONE');}
export function measureVariance(target:number|undefined,actual:number|undefined){return target===undefined||actual===undefined?null:actual-target;}

export function verifiedFact(performance:EventPerformance,key:EventPerformanceFactKey){const fact=performance.facts?.[key];return fact&&fact.verification!=='UNKNOWN'?fact:undefined;}
// Results use today's reporting rules. Keep the approved planning record intact
// and never score a result against a target defined on a different population.
export const participationBasis={measurementScope:'OCCURRENCE',denominator:'GUESTS_IN_HOUSE',numerator:undefined,unit:'%'} as const;
export function hasParticipationBasis(measure:EventSuccessMeasure){
 return measure.metric==='participationRate'&&measure.denominator===participationBasis.denominator&&
  (measure.measurementScope??'OCCURRENCE')===participationBasis.measurementScope&&!measure.numerator&&
  ['%','percentage','percent'].includes(measure.unit?.trim().toLowerCase());
}

// Keep historical targets intact when someone records results, confirms a task or edits other fields.
// Only an explicit planning edit or a publication requires the current attendance definition.
export function participationPlanningError(measures:EventSuccessMeasure[]=[],previous:EventSuccessMeasure[]=[],publishing=false){
 const definition=(m:EventSuccessMeasure)=>JSON.stringify([m.name,m.target,m.successThreshold,m.planningAssumptions,measureDefinition(m)]);
 for(const m of measures){
  if(m.metric!=='participationRate'||hasParticipationBasis(m))continue;
  const prior=previous.find(row=>row.id===m.id);
  if(!publishing&&prior&&definition(prior)===definition(m))continue;
  return 'Participation rate requires unique event participants divided by guests in house. Choose “Use guests in house” under Targets.';
 }
 return null;
}
export function eventResultBasis(saved:EventSuccessMeasure):EventSuccessMeasure{
 if(saved.metric==='averageGuestSpend'&&!hasAverageGuestSpendBasis(saved))
  return {...saved,...AVERAGE_GUEST_SPEND_DEFINITION,intendedActualSource:undefined};
 if(saved.metric==='participationRate' && (saved.denominator!=='GUESTS_IN_HOUSE'||!['%','percentage','percent'].includes(saved.unit?.trim().toLowerCase())))
  return {...saved,...participationBasis,intendedActualSource:undefined};
 return saved;
}

export function revenueBasis(measure:EventSuccessMeasure):EventRevenueBasis{
 return measure.numerator||(measure.measurementScope==='FULL_NIGHT_BAR'?'FULL_NIGHT_BAR_REVENUE':'EVENT_ATTRIBUTED_BAR_REVENUE');
}

export function measureActual(measure:EventSuccessMeasure,performance:EventPerformance={}){
 if(measure.metric==='manual')return measure.actualVerification&&measure.actualVerification!=='UNKNOWN'?measure.actual:undefined;
 if(measure.metric==='participants')return verifiedFact(performance,measure.denominator||'UNIQUE_EVENT_PARTICIPANTS')?.value;
 if(measure.metric==='eventRevenue')return verifiedFact(performance,revenueBasis(measure))?.value;
 if(measure.metric==='participationRate'){
  const numerator=verifiedFact(performance,'UNIQUE_EVENT_PARTICIPANTS')?.value,denominator=verifiedFact(performance,'GUESTS_IN_HOUSE')?.value;
  return numerator!==undefined&&denominator!==undefined&&denominator>0?100*numerator/denominator:undefined;
 }
 if(measure.metric==='averageGuestSpend'){
  return averageGuestSpendActual(measure,performance);
 }
 return measure.actualVerification&&measure.actualVerification!=='UNKNOWN'?measure.actual:undefined;
}

export type EventMeasureResultState='UNKNOWN'|'NOT_COMPARABLE'|'MISSED'|'MET'|'EXCEEDED';

export function measureResultState(target:number|undefined,actual:number|undefined):EventMeasureResultState{
 if(actual===undefined)return 'UNKNOWN';
 if(target===undefined)return 'NOT_COMPARABLE';
 if(actual>target)return 'EXCEEDED';
 if(actual===target)return 'MET';
 return 'MISSED';
}

const currencyUnits=new Set(['mxn','mx$','$','currency','pesos']);
/** Use the saved occurrence's whole-night comparator. Different targets for
 * the same night require review, never addition or picking one by row order. */
export function plannedNightBarTarget(measures:EventSuccessMeasure[]=[]){
 const values=new Set<number>();
 for(const m of measures){
  if(m.metric!=='eventRevenue'||revenueBasis(m)!=='FULL_NIGHT_BAR_REVENUE'||m.target===undefined)continue;
  if(!Number.isFinite(m.target)||m.target<0||!currencyUnits.has(m.unit?.trim().toLowerCase()))return {source:'review'} as const;
  values.add(m.target);
 }
 if(values.size>1)return {source:'review'} as const;
 return values.size?{source:'brief',target:[...values][0]} as const:{source:'daily'} as const;
}

const percentUnits=new Set(['%','percent','percentage']);
export function formatMeasureValue(value:number|undefined,unit:string,{signed=false}:{signed?:boolean}={}){
 if(value===undefined)return 'Unknown';
 const normalized=unit.trim().toLowerCase(),sign=signed&&value>0?'+':'';
 if(normalized==='mxn per participant')return `${sign}${new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',maximumFractionDigits:2}).format(value)} MXN per participant`;
 if(currencyUnits.has(normalized))return `${sign}${new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',maximumFractionDigits:2}).format(value)}`;
 if(percentUnits.has(normalized))return `${sign}${new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(value)}%`;
 const formatted=new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(value);
 return `${sign}${formatted}${unit.trim()?` ${unit.trim()}`:''}`;
}

export function measureSourceDescription(measure:EventSuccessMeasure){
 const intended=measure.intendedActualSource?.trim()?` Intended source: ${measure.intendedActualSource.trim()}.`:'';
 switch(measure.metric){
  case 'participants':return `Derived from the verified ${labelBasis(measure.denominator||'UNIQUE_EVENT_PARTICIPANTS')} population.${intended}`;
  case 'eventRevenue':return `Derived from verified ${labelBasis(revenueBasis(measure))}. No date or Bar revenue is attributed automatically.${intended}`;
  case 'participationRate':return `Derived from verified unique event participants divided by verified guests in house.${intended}`;
  case 'averageGuestSpend':return hasAverageGuestSpendBasis(measure)?`Average Guest Spend = verified event-attributed Bar revenue / verified unique event participants. Full-night Bar revenue and attendance observations are excluded.${intended}`:`Unknown: the saved target does not contain the approved Average Guest Spend definition. Its original definition is preserved; revise through Event Builder and Activity Standard governance.${intended}`;
  default:return `Recorded manually with verification provenance for this occurrence.${intended}`;
 }
}
export function labelBasis(value:string){return value.toLowerCase().replaceAll('_',' ');}
export function measureDefinition(measure:EventSuccessMeasure){return {metric:measure.metric||'manual',unit:measure.unit,scope:measure.measurementScope||'OCCURRENCE',numerator:measure.numerator,denominator:measure.denominator,intendedActualSource:measure.intendedActualSource};}
export function measureActualFact(measure:EventSuccessMeasure,performance:EventPerformance):EventActualFact|undefined{
 if(measure.metric==='manual'||!measure.metric)return measure.actualVerification?{value:measure.actual,verification:measure.actualVerification,source:measure.actualSource,actor:measure.actualActor,recordedAt:measure.actualRecordedAt}:undefined;
 if(measure.metric==='participants')return performance.facts?.[measure.denominator||'UNIQUE_EVENT_PARTICIPANTS'];
 if(measure.metric==='eventRevenue')return performance.facts?.[revenueBasis(measure)];
 if(measure.metric==='averageGuestSpend'&&averageGuestSpendActual(measure,performance)===undefined)return undefined;
 const inputs=measure.metric==='participationRate'?[verifiedFact(performance,'UNIQUE_EVENT_PARTICIPANTS'),verifiedFact(performance,'GUESTS_IN_HOUSE')]:measure.metric==='averageGuestSpend'&&measure.numerator&&measure.denominator?[verifiedFact(performance,measure.numerator),verifiedFact(performance,measure.denominator)]:[];
 if(inputs.length===2&&inputs.every(Boolean)){
  const facts=inputs as EventActualFact[],actual=measureActual(measure,performance),timestamps=facts.map(fact=>fact.recordedAt||'').filter(Boolean).sort();
  return {value:actual,verification:facts.every(fact=>fact.verification==='VERIFIED_SOURCE')?'VERIFIED_SOURCE':'VERIFIED_MANUAL',source:facts.map(fact=>fact.source).filter(Boolean).join(' + '),actor:facts.map(fact=>fact.actor).filter(Boolean).join(' + ')||undefined,recordedAt:timestamps.at(-1)};
 }
 return undefined;
}

export type EventPlanningMeasurePatch=Pick<EventSuccessMeasure,'name'|'unit'|'metric'|'target'|'successThreshold'|'planningAssumptions'|'measurementScope'|'numerator'|'denominator'|'intendedActualSource'>;
export function updatePlanningMeasure(measure:EventSuccessMeasure,patch:Partial<EventPlanningMeasurePatch>):EventSuccessMeasure{
 const next={...measure,...patch};
 if(patch.metric==='averageGuestSpend')return {...next,...AVERAGE_GUEST_SPEND_DEFINITION};
 if(next.metric==='participationRate'&&(patch.metric==='participationRate'||hasParticipationBasis(measure)))return {...next,...participationBasis};
 return next;
}
export function updateResultMeasure(measure:EventSuccessMeasure,patch:Pick<Partial<EventSuccessMeasure>,'actual'|'explanation'|'actualVerification'|'actualSource'|'actualActor'|'actualRecordedAt'>):EventSuccessMeasure{return{...measure,...patch};}
