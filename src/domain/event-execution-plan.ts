import type {EventPlan,EventDepartmentWork,EventSuccessMeasure,EventPerformance} from './tools';
export const eventDepartments=['Front Desk','Marketing','Operations','Bar','Security','Maintenance','Cleaning','Management','Activities','Night','Owners','All'] as const;
export const eventPhases=['BEFORE','DURING','AFTER'] as const;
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
 if(ids.size!==rows.length||rows.some(r=>!r.id||!r.task.trim()))return 'Each action needs a unique ID and a required outcome.';
 for(const row of rows){
  if(!eventDepartments.includes(row.department)||!['OPEN','BLOCKED','DONE'].includes(row.status))return 'Invalid action department or status.';
  if(row.phase&&!eventPhases.includes(row.phase))return 'Invalid event phase.';
  if(row.supportingDepartments?.some(d=>!eventDepartments.includes(d)))return 'Invalid supporting department.';
  if(row.scheduledAt&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(row.scheduledAt))return 'Use a Mexico City calendar date and time for the action.';
  if(row.dependencyIds?.some(id=>id===row.id||!ids.has(id)))return 'Dependencies must reference another action in this event.';
  const priorRow=previous?.departmentWork?.find(item=>item.id===row.id);
  if(row.status==='BLOCKED'&&!row.blockedReason?.trim()&&(!priorRow||JSON.stringify(priorRow)!==JSON.stringify(row)))return 'Blocked actions require a reason.';
 }
 const visiting=new Set<string>(),done=new Set<string>();
 const cycle=(id:string):boolean=>{if(visiting.has(id))return true;if(done.has(id))return false;visiting.add(id);for(const dep of rows.find(r=>r.id===id)?.dependencyIds||[])if(cycle(dep))return true;visiting.delete(id);done.add(id);return false;};
 if(rows.some(r=>cycle(r.id)))return 'Dependencies cannot form a cycle.';
 const measures=plan.successMeasures||[];
 if(new Set(measures.map(m=>m.id)).size!==measures.length||measures.some(m=>!m.id))return 'Success measures need unique IDs.';
 if(measures.some(m=>m.metric&&!['manual','participants','eventRevenue','participationRate','averageGuestSpend'].includes(m.metric)))return 'Invalid success measure source.';
 if(measures.some(m=>!m.name.trim()||[m.target,m.actual].some(n=>n!==undefined&&!Number.isFinite(n))))return 'Success measures need a name and finite values, or leave unknown values blank.';
 return null;
}
export function unresolvedDependencies(row:EventDepartmentWork,rows:EventDepartmentWork[]){return (row.dependencyIds||[]).filter(id=>rows.find(r=>r.id===id)?.status!=='DONE');}
export function measureVariance(target:number|undefined,actual:number|undefined){return target===undefined||actual===undefined?null:actual-target;}

export function measureActual(measure:EventSuccessMeasure,performance:EventPerformance={}){
 if(measure.metric==='participants'||measure.metric==='eventRevenue')return performance[measure.metric];
 if(measure.metric==='participationRate')return performance.participants!==undefined&&performance.guestsInHouse!==undefined&&performance.guestsInHouse>0?100*performance.participants/performance.guestsInHouse:undefined;
 if(measure.metric==='averageGuestSpend')return performance.eventRevenue!==undefined&&performance.participants!==undefined&&performance.participants>0?performance.eventRevenue/performance.participants:undefined;
 return measure.actual;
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
const percentUnits=new Set(['%','percent','percentage']);
export function formatMeasureValue(value:number|undefined,unit:string,{signed=false}:{signed?:boolean}={}){
 if(value===undefined)return 'Unknown';
 const normalized=unit.trim().toLowerCase(),sign=signed&&value>0?'+':'';
 if(currencyUnits.has(normalized))return `${sign}${new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',maximumFractionDigits:2}).format(value)}`;
 if(percentUnits.has(normalized))return `${sign}${new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(value)}%`;
 const formatted=new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(value);
 return `${sign}${formatted}${unit.trim()?` ${unit.trim()}`:''}`;
}

export function measureSourceDescription(measure:EventSuccessMeasure){
 switch(measure.metric){
  case 'participants':return 'Derived from the participant count recorded for this occurrence.';
  case 'eventRevenue':return 'Derived from revenue explicitly recorded for this occurrence. No date or Bar revenue is attributed automatically.';
  case 'participationRate':return 'Derived from occurrence participants divided by guests in house.';
  case 'averageGuestSpend':return 'Derived from explicitly recorded occurrence revenue divided by occurrence participants.';
  default:return 'Recorded manually for this occurrence.';
 }
}

export type EventPlanningMeasurePatch=Pick<EventSuccessMeasure,'name'|'unit'|'metric'|'target'|'successThreshold'|'planningAssumptions'>;
export function updatePlanningMeasure(measure:EventSuccessMeasure,patch:Partial<EventPlanningMeasurePatch>):EventSuccessMeasure{return{...measure,...patch};}
export function updateResultMeasure(measure:EventSuccessMeasure,patch:Pick<Partial<EventSuccessMeasure>,'actual'|'explanation'>):EventSuccessMeasure{return{...measure,...patch};}
