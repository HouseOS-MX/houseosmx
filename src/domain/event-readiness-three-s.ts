import {createHash} from 'node:crypto';
import {eventExecutionReadiness,pinnedActivityStandard,type EventExecutionReadinessState} from './event-action-readiness';
import type {CalendarEvent,EventDepartmentWork,EventPlan,StandardTemplateDefinition,ToolsState} from './tools';

export const EVENT_READINESS_ENFORCEMENT_HOURS=24;
export const EVENT_READINESS_READY_BY_HOURS=4;
export type EventReadinessLifecycle='NOT_YET_ENFORCEABLE'|'ENFORCEABLE'|'READY_BY_DUE'|'STARTED'|'INELIGIBLE';
export type EventReadinessAudit='PRE_ENFORCEMENT'|'COMPLIANT'|'NON_COMPLIANT'|'INCOMPLETE';
export type EventReadinessRequirementProjection='NONE'|'CREATE_OR_UPDATE'|'RESOLVE_READY'|'CANCEL_STARTED'|'CANCEL_INELIGIBLE';

export interface EventReadinessEvaluation{
 occurrenceId:string;title:string;eventType:CalendarEvent['type'];eventStatus:CalendarEvent['status'];startAt:string|null;
 enforcementAt:string|null;readyBy:string|null;hoursUntilStart:number|null;lifecycle:EventReadinessLifecycle;enforceable:boolean;
 authorityType:'PINNED_ACTIVITY_STANDARD'|'APPROVED_EXECUTION_BRIEF'|'UNRESOLVED';authorityId:string|null;standardVersion:number|null;
 requiredActions:number;liveActions:number;missingActionIds:string[];unassignedActionIds:string[];blockedActionIds:string[];
 unresolvedBlockingDependencies:Array<{actionId:string;dependencyIds:string[]}>;incompleteReasons:string[];sourceComplete:boolean;
 readiness:EventExecutionReadinessState;auditResult:EventReadinessAudit;requirementProjection:EventReadinessRequirementProjection;
 ownerName:string|null;eventLeadPersonId:string|null;priority:'NORMAL'|'HIGH'|null;calculatedAt:string;fingerprint:string;
}

const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function eventStartAt(event:Pick<CalendarEvent,'date'|'start'>){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(event.date)||!/^\d{2}:\d{2}$/.test(event.start))return null;
 const value=new Date(`${event.date}T${event.start}:00-06:00`);
 return Number.isNaN(value.getTime())?null:value;
}
const isoMinusHours=(date:Date,hours:number)=>new Date(date.getTime()-hours*3_600_000).toISOString();
const approvedAuthority=(event:CalendarEvent,plan:EventPlan|null,state:Pick<ToolsState,'standards'>):{type:EventReadinessEvaluation['authorityType'];id:string|null;version:number|null;actions:EventDepartmentWork[]|null;reasons:string[]}=>{
 if(!plan)return{type:'UNRESOLVED',id:null,version:null,actions:null,reasons:['Canonical Event Plan is unavailable.']};
 if(plan.status!=='PUBLISHED')return{type:'UNRESOLVED',id:plan.id,version:null,actions:null,reasons:['Approved execution brief is not published.']};
 if(event.type==='ACTIVITY'){
  const standard=pinnedActivityStandard(state,plan);
  if(!plan.activityStandardId||!plan.activityStandardVersion||!standard)return{type:'UNRESOLVED',id:plan.activityStandardId||event.activityStandardId||null,version:plan.activityStandardVersion||event.activityStandardVersion||null,actions:null,reasons:['Pinned published Activity Standard/version cannot be resolved.']};
  return{type:'PINNED_ACTIVITY_STANDARD',id:standard.id,version:standard.version,actions:standard.activityDefinition?.departmentWork||[],reasons:[]};
 }
 if(event.type==='EVENT'){
  if(!Array.isArray(plan.departmentWork))return{type:'UNRESOLVED',id:plan.id,version:null,actions:null,reasons:['Approved execution brief does not establish the required action population.']};
  return{type:'APPROVED_EXECUTION_BRIEF',id:plan.id,version:null,actions:plan.departmentWork,reasons:[]};
 }
 return{type:'UNRESOLVED',id:null,version:null,actions:null,reasons:['Calendar entry is not an Event or Activity occurrence.']};
};

export function evaluateEventReadiness(input:{event:CalendarEvent;plan:EventPlan|null;standards:StandardTemplateDefinition[];now?:Date}):EventReadinessEvaluation{
 const {event,plan}=input,now=input.now||new Date(),calculatedAt=now.toISOString(),start=eventStartAt(event),authority=approvedAuthority(event,plan,{standards:input.standards});
 const baseEligible=(event.type==='EVENT'||event.type==='ACTIVITY')&&event.status==='PUBLISHED'&&!event.briefArchive;
 const hoursUntilStart=start?(start.getTime()-now.getTime())/3_600_000:null;
 let lifecycle:EventReadinessLifecycle=!baseEligible?'INELIGIBLE':!start?'INELIGIBLE':hoursUntilStart!<=0?'STARTED':hoursUntilStart!>EVENT_READINESS_ENFORCEMENT_HOURS?'NOT_YET_ENFORCEABLE':hoursUntilStart!>EVENT_READINESS_READY_BY_HOURS?'ENFORCEABLE':'READY_BY_DUE';
 const incompleteReasons=[...authority.reasons];
 if(!start)incompleteReasons.push('Canonical Mexico City occurrence start is unavailable.');
 const live=plan?.departmentWork;
 if(!Array.isArray(live)&&baseEligible)incompleteReasons.push('Canonical live execution action population is unavailable.');
 const readinessModel=authority.actions&&Array.isArray(live)?eventExecutionReadiness(authority.actions,live):null;
 if(readinessModel)incompleteReasons.push(...readinessModel.incompleteReasons);
 const readiness:EventExecutionReadinessState=incompleteReasons.length?'INCOMPLETE':readinessModel?.state||'INCOMPLETE';
 const enforceable=lifecycle==='ENFORCEABLE'||lifecycle==='READY_BY_DUE';
 const auditResult:EventReadinessAudit=lifecycle==='NOT_YET_ENFORCEABLE'?'PRE_ENFORCEMENT':readiness==='READY'?'COMPLIANT':readiness==='NOT_READY'?'NON_COMPLIANT':'INCOMPLETE';
 let requirementProjection:EventReadinessRequirementProjection='NONE';
 if(enforceable&&readiness!=='READY')requirementProjection='CREATE_OR_UPDATE';
 else if(enforceable&&readiness==='READY')requirementProjection='RESOLVE_READY';
 else if(lifecycle==='STARTED')requirementProjection='CANCEL_STARTED';
 else if(lifecycle==='INELIGIBLE')requirementProjection='CANCEL_INELIGIBLE';
 const priority:EventReadinessEvaluation['priority']=enforceable&&readiness!=='READY'?(hoursUntilStart!==null&&hoursUntilStart<=EVENT_READINESS_READY_BY_HOURS?'HIGH':'NORMAL'):null;
 const core:Omit<EventReadinessEvaluation,'fingerprint'>={occurrenceId:event.id,title:event.title,eventType:event.type,eventStatus:event.status,startAt:start?.toISOString()||null,enforcementAt:start?isoMinusHours(start,EVENT_READINESS_ENFORCEMENT_HOURS):null,readyBy:start?isoMinusHours(start,EVENT_READINESS_READY_BY_HOURS):null,hoursUntilStart:hoursUntilStart===null?null:Math.round(hoursUntilStart*100)/100,lifecycle,enforceable,authorityType:authority.type,authorityId:authority.id,standardVersion:authority.version,requiredActions:readinessModel?.requiredActions??0,liveActions:readinessModel?.liveActions??0,missingActionIds:readinessModel?.missing.map(row=>row.source.id)||[],unassignedActionIds:readinessModel?.unassigned.map(row=>row.id)||[],blockedActionIds:readinessModel?.blocked.map(row=>row.id)||[],unresolvedBlockingDependencies:readinessModel?.unresolvedDependencies.map(row=>({actionId:row.action.id,dependencyIds:row.dependencyIds}))||[],incompleteReasons:[...new Set(incompleteReasons)],sourceComplete:incompleteReasons.length===0,readiness,auditResult,requirementProjection,ownerName:event.owner?.trim()||null,eventLeadPersonId:event.eventLeadPersonId||null,priority,calculatedAt};
 const fingerprint=hash({...core,calculatedAt:undefined,hoursUntilStart:undefined});
 return{...core,fingerprint};
}

export function eventReadinessPopulation(state:Pick<ToolsState,'calendarEvents'|'eventPlans'|'standards'>,now=new Date()){
 const plans=new Map(state.eventPlans.map(plan=>[plan.eventId,plan]));
 return state.calendarEvents.filter(event=>(event.type==='EVENT'||event.type==='ACTIVITY')&&event.status==='PUBLISHED'&&!event.briefArchive).map(event=>evaluateEventReadiness({event,plan:plans.get(event.id)||null,standards:state.standards,now})).filter(row=>row.lifecycle!=='STARTED'&&row.lifecycle!=='INELIGIBLE').sort((a,b)=>(a.startAt||'').localeCompare(b.startAt||'')||a.occurrenceId.localeCompare(b.occurrenceId));
}
