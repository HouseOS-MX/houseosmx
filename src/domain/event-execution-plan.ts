import type {EventPlan,EventDepartmentWork,EventSuccessMeasure,EventPerformance} from './tools';
export const eventDepartments=['Front Desk','Marketing','Operations','Bar','Security','Maintenance','Cleaning','Management','Activities','Night','Owners','All'] as const;
export const eventPhases=['BEFORE','DURING','AFTER'] as const;
export function executionPlanError(plan:EventPlan):string|null{
 const rows=plan.departmentWork||[],ids=new Set(rows.map(r=>r.id));
 if(ids.size!==rows.length||rows.some(r=>!r.id||!r.task.trim()))return 'Each action needs a unique ID and a required outcome.';
 for(const row of rows){
  if(!eventDepartments.includes(row.department)||!['OPEN','BLOCKED','DONE'].includes(row.status))return 'Invalid action department or status.';
  if(row.phase&&!eventPhases.includes(row.phase))return 'Invalid event phase.';
  if(row.supportingDepartments?.some(d=>!eventDepartments.includes(d)))return 'Invalid supporting department.';
  if(row.scheduledAt&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(row.scheduledAt))return 'Use a Mexico City calendar date and time for the action.';
  if(row.dependencyIds?.some(id=>id===row.id||!ids.has(id)))return 'Dependencies must reference another action in this event.';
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

export type EventPlanningMeasurePatch=Pick<EventSuccessMeasure,'name'|'unit'|'metric'|'target'|'successThreshold'|'planningAssumptions'>;
export function updatePlanningMeasure(measure:EventSuccessMeasure,patch:Partial<EventPlanningMeasurePatch>):EventSuccessMeasure{return{...measure,...patch};}
export function updateResultMeasure(measure:EventSuccessMeasure,patch:Pick<Partial<EventSuccessMeasure>,'actual'|'explanation'>):EventSuccessMeasure{return{...measure,...patch};}
