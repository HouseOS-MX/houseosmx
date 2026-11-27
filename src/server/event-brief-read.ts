import {createHash} from 'node:crypto';
import {getSharedDocument,type StoredUser} from './house-store';
import {getRequirementQueue} from './requirement-engine';
import {getEventNightBarRevenue} from './event-night-bar-revenue';
import {listOperationalEvents} from './binding-store';
import {approvedEventActions} from '@/domain/event-action-readiness';
import {canEditEventDebrief,isAssignedEventLead} from '@/domain/event-debrief-access';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import type {ToolsState} from '@/domain/tools';
import type {EventBriefCore,EventBriefContext,EventBriefHistory} from '@/domain/event-brief-read';
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const stable=(value:unknown):unknown=>Array.isArray(value)?value.map(stable):object(value)?Object.fromEntries(Object.entries(value).filter(([,item])=>item!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,stable(item)])):value;
export class EventBriefReadUnavailable extends Error{}
/** One immutable Tools snapshot backs both access and the displayed record. */
export async function readEventBrief(eventId:string){
 const document=await getSharedDocument('tools'),state=document?.state as Partial<ToolsState>|undefined;
 if(!document||document.scope!=='tools'||!Number.isSafeInteger(document.revision)||document.revision<1||!Array.isArray(state?.calendarEvents)||!Array.isArray(state.eventPlans)||state.people!==undefined&&!Array.isArray(state.people)||state.standards!==undefined&&!Array.isArray(state.standards))throw new EventBriefReadUnavailable('Canonical brief snapshot unavailable.');
 const events=state.calendarEvents.filter(event=>event?.id===eventId);if(!events.length)return null;
 if(events.length!==1)throw new EventBriefReadUnavailable('Canonical brief identity is not unique.');
 const event=events[0],plans=state.eventPlans.filter(plan=>plan?.eventId===eventId);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(event.date)||!Number.isFinite(Date.parse(event.date+'T12:00:00Z'))||new Date(event.date+'T12:00:00Z').toISOString().slice(0,10)!==event.date||plans.length>1||plans.some(plan=>!plan.id||state.eventPlans!.some(row=>row?.id===plan.id&&row.eventId!==eventId)))throw new EventBriefReadUnavailable('Canonical dated brief unavailable.');
 const plan=plans[0]??null,people=state.people??[];
 return{revision:document.revision,event,plan,people,approvedActions:plan?approvedEventActions({standards:state.standards??[]},plan):[],marketing:Array.isArray(state.marketingItems)?state.marketingItems.filter(row=>row?.eventId===eventId):null};
}
export type EventBriefSource=NonNullable<Awaited<ReturnType<typeof readEventBrief>>>;
export function eventBriefCore(source:EventBriefSource,user:StoredUser,profile:AccessProfile,propertyId:string):EventBriefCore{
 const {revision,event,plan,people,approvedActions}=source;
 const debriefPeople=people.map(({id,name,primaryFunction,active})=>({id,name,primaryFunction,active,functions:[],phone:''}));
 const canExecuteAssignedActions=hasPermission(profile,'EVENT_CHECKLIST_EXECUTE')&&isAssignedEventLead(user,event,people),canEditDebrief=Boolean(plan&&canEditEventDebrief(profile,user,event,plan,people,propertyId));
 // A correlation/version proof, never an access credential or a client grant.
 const contextVersion=createHash('sha256').update(JSON.stringify(stable({propertyId,actor:user.id,role:user.role,permissions:profile.permissions,properties:profile.properties,event,plan,approvedActions,debriefPeople,bindings:people.filter(person=>person.authUserId===user.id).map(({id,active,authUserId,userCode})=>({id,active,authUserId,userCode})),canExecuteAssignedActions,canEditDebrief}))).digest('hex');
 return{ok:true,revision,contextVersion,event,plan,approvedActions,canEditDebrief,canExecuteAssignedActions,debriefPeople};
}
/** Supporting sources cannot delay the independently authorized editable brief. */
export async function readEventBriefContext(source:EventBriefSource,core:EventBriefCore):Promise<EventBriefContext>{
 const [allRequirements,nightBarRevenue]=await Promise.all([getRequirementQueue().catch(()=>null),getEventNightBarRevenue(source.event).catch(()=>({serviceDate:source.event.date,state:'UNKNOWN' as const,basis:'NET_FINISHED_ORDER_SALES' as const,explanation:'Canonical Bar context is unavailable. No total is inferred.'}))]);
 const requirements=allRequirements?.filter(row=>row.eventId===source.event.id||row.subjectType==='EVENT'&&row.subjectId===source.event.id)??null;
 return{ok:true,revision:source.revision,contextVersion:core.contextVersion,eventId:source.event.id,planId:source.plan?.id??null,date:source.event.date,nightBarRevenue,requirements,requirementsState:requirements===null?'UNAVAILABLE':'AVAILABLE',requirementCounts:requirements===null?null:{open:requirements.length,critical:requirements.filter(row=>row.priority==='CRITICAL').length,high:requirements.filter(row=>row.priority==='HIGH').length,waitingVerification:requirements.filter(row=>row.status==='WAITING_VERIFICATION').length},marketing:source.marketing};
}
export async function readEventBriefHistory(source:EventBriefSource):Promise<EventBriefHistory>{return{ok:true,revision:source.revision,eventId:source.event.id,planId:source.plan?.id??null,date:source.event.date,history:await listOperationalEvents({entityType:'EVENT',entityId:source.event.id,limit:250})};}
