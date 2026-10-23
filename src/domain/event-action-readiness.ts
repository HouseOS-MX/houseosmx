import type {CalendarEvent,EventDepartmentWork,EventPlan,StandardTemplateDefinition,ToolsState} from './tools';
import {eventLocalBounds,mexicoCityMinute} from './event-day-sheet';

export type EventActionClassification='PRESENT'|'MISSING'|'EXCLUDED_WITH_REASON';
export type EventExecutionReadinessState='READY'|'NOT_READY'|'INCOMPLETE';
export interface EventActionAssessment{source:EventDepartmentWork;live?:EventDepartmentWork;classification:EventActionClassification;reason?:string}
export interface EventExecutionReadiness{
 state:EventExecutionReadinessState;
 level:'CLEAR'|'WARNING'|'BLOCKING';
 requiredActions:number;
 liveActions:number;
 missing:EventActionAssessment[];
 unassigned:EventDepartmentWork[];
 blocked:EventDepartmentWork[];
 unresolvedDependencies:Array<{action:EventDepartmentWork;dependencyIds:string[]}>;
 incompleteReasons:string[];
 excluded:EventActionAssessment[];
 assessments:EventActionAssessment[];
}

export function eventActionKey(row:Pick<EventDepartmentWork,'id'|'sourceActionId'>){return row.sourceActionId?.trim()||row.id}
export function legacyEventActionKey(row:Pick<EventDepartmentWork,'department'|'task'>){return `${row.department}\u0000${row.task}`}
export function approvedEventActions(state:Pick<ToolsState,'standards'>,plan:EventPlan){
 if(plan.activityStandardId&&plan.activityStandardVersion){
  const standard=state.standards.find(row=>row.id===plan.activityStandardId&&row.version===plan.activityStandardVersion&&row.status==='PUBLISHED'&&row.activityDefinition);
  if(standard?.activityDefinition)return standard.activityDefinition.departmentWork||[];
 }
 return plan.departmentWork||[];
}
export function eventExecutionReadiness(approved:EventDepartmentWork[],live:EventDepartmentWork[]):EventExecutionReadiness{
 const liveRequired=live.filter(row=>row.executionRequired!==false),available=new Set(liveRequired);
 const assessments:EventActionAssessment[]=approved.map(source=>{
  if(source.executionRequired===false)return{source,classification:'EXCLUDED_WITH_REASON' as const,reason:source.executionExclusionReason?.trim()||'No exclusion reason recorded'};
  const sourceActionId=eventActionKey(source);
  const present=liveRequired.find(row=>available.has(row)&&row.sourceActionId?.trim()===sourceActionId)
   ||liveRequired.find(row=>available.has(row)&&!row.sourceActionId?.trim()&&legacyEventActionKey(row)===legacyEventActionKey(source));
  if(present)available.delete(present);
  return present?{source,live:present,classification:'PRESENT' as const}:{source,classification:'MISSING' as const};
 });
 const requiredActions=assessments.filter(row=>row.classification!=='EXCLUDED_WITH_REASON').length;
 const missing=assessments.filter(row=>row.classification==='MISSING');
 const excluded=assessments.filter(row=>row.classification==='EXCLUDED_WITH_REASON');
 const unassigned=liveRequired.filter(row=>!row.owner?.trim());
 const blocked=liveRequired.filter(row=>row.status==='BLOCKED');
 const byId=new Map(live.map(row=>[row.id,row]));
 const unresolvedDependencies:Array<{action:EventDepartmentWork;dependencyIds:string[]}>=[];
 const incompleteReasons:string[]=[];
 if(!approved.length&&!live.length)incompleteReasons.push('No operating actions are defined. Execution readiness cannot be established from an empty brief.');
 for(const action of approved)if(!action.task.trim())incompleteReasons.push(`Approved action ${action.id} has no required outcome in the pinned definition.`);
 for(const action of live)if(!action.task.trim())incompleteReasons.push(`Live action ${action.id} has no required outcome.`);
 for(const action of liveRequired){
  const dependencyIds=action.dependencyIds||[];
  const absent=dependencyIds.filter(id=>!byId.has(id));
  if(absent.length)incompleteReasons.push(`Action ${action.id} references unavailable dependencies: ${absent.join(', ')}.`);
  const unresolved=dependencyIds.filter(id=>byId.get(id)?.status!=='DONE');
  if(unresolved.length)unresolvedDependencies.push({action,dependencyIds:unresolved});
 }
 const state=incompleteReasons.length?'INCOMPLETE':missing.length||unassigned.length||blocked.length||unresolvedDependencies.length?'NOT_READY':'READY';
 return{state,level:state==='READY'?(excluded.length?'WARNING':'CLEAR'):'BLOCKING',requiredActions,liveActions:liveRequired.length,missing,unassigned,blocked,unresolvedDependencies,incompleteReasons,excluded,assessments};
}
export function occurrenceActionFromApproved(eventId:string,source:EventDepartmentWork):EventDepartmentWork{
 const sourceActionId=eventActionKey(source),safe=sourceActionId.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'action';
 const {observation:_observation,observedAt:_observedAt,observedBy:_observedBy,blockedReason:_blockedReason,...planning}=source;
 return{...planning,id:`work-${eventId}-${safe}`,sourceActionId,status:'OPEN'};
}
export function eventReadinessRepairAllowed(event:Pick<CalendarEvent,'date'|'start'|'end'>,now=new Date()){
 const bounds=eventLocalBounds(event);return Boolean(bounds&&mexicoCityMinute(now)<bounds.start);
}
export function pinnedActivityStandard(state:Pick<ToolsState,'standards'>,plan:EventPlan):StandardTemplateDefinition|undefined{
 return state.standards.find(row=>row.id===plan.activityStandardId&&row.version===plan.activityStandardVersion&&row.status==='PUBLISHED'&&row.activityDefinition);
}
