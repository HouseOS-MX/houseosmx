import {randomUUID} from 'node:crypto';
import type {SharedDocument} from '@/server/house-store';
import type {OperationalEvent} from '@/server/binding-store';
import type {HumanActorAttribution} from '@/domain/human-attribution';
import type {CalendarEvent,ToolsState} from '@/domain/tools';

export const CALENDAR_OWNER_PROPERTY='8335835769864192';
export const CALENDAR_OWNER_AUDIT='CALENDAR_OWNER_CORRECTED';
export type CalendarOwnerRequest={eventId:string;propertyId:string;expectedRevision:number;expectedOwner:string;replacementOwner:string;reason:string};
export class CalendarOwnerError extends Error{
 constructor(message:string,public status=409,public outcome?:'UNCONFIRMED'|'COMMITTED'){super(message);}
}
export function parseCalendarOwnerRequest(value:unknown,eventId:string):CalendarOwnerRequest{
 const body=value as CalendarOwnerRequest;
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!==['eventId','propertyId','expectedRevision','expectedOwner','replacementOwner','reason'].sort().join(','))throw new CalendarOwnerError('Only the exact Event, property, revision, prior owner, replacement owner and reason are accepted.',400);
 if(body.eventId!==eventId||!eventId||eventId.length>200)throw new CalendarOwnerError('The correction must identify the selected Event exactly.',400);
 if(body.propertyId!==CALENDAR_OWNER_PROPERTY)throw new CalendarOwnerError('Apapacho property access required.',403);
 if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1||body.expectedRevision>=Number.MAX_SAFE_INTEGER)throw new CalendarOwnerError('A current canonical revision is required.',400);
 if(typeof body.expectedOwner!=='string'||body.expectedOwner.length>300||typeof body.replacementOwner!=='string'||!body.replacementOwner.trim()||body.replacementOwner.trim().length>160||typeof body.reason!=='string'||!body.reason.trim()||body.reason.trim().length>1000)throw new CalendarOwnerError('A valid prior owner, replacement owner and correction reason are required.',400);
 return{...body,replacementOwner:body.replacementOwner.trim(),reason:body.reason.trim()};
}
export function calendarOwnerTarget(document:SharedDocument|null,eventId:string){
 const state=document?.state as ToolsState|undefined;
 if(document?.scope!=='tools'||!state||!Array.isArray(state.calendarEvents)||!Array.isArray(state.eventPlans))throw new CalendarOwnerError('Canonical Calendar state is unavailable.',503);
 if('propertyId' in state&&state.propertyId!==CALENDAR_OWNER_PROPERTY)throw new CalendarOwnerError('The canonical Calendar belongs to another property.',403);
 const events=state.calendarEvents.filter(row=>row.id===eventId),plans=state.eventPlans.filter(row=>row.eventId===eventId);
 if(events.length!==1||plans.length!==1||state.eventPlans.filter(row=>row.id===plans[0].id).length!==1)throw new CalendarOwnerError('A unique canonical Event and EventPlan are required.');
 const event=events[0],plan=plans[0];
 if(event.type!=='EVENT'||event.status!=='PUBLISHED'||plan.status!=='PUBLISHED'||typeof plan.id!=='string'||!plan.id.trim()||event.briefArchive||typeof event.owner!=='string')throw new CalendarOwnerError('Only an existing published Event with its identified published EventPlan can receive this correction.');
 for(const row of [event,plan])if('propertyId' in row&&row.propertyId!==CALENDAR_OWNER_PROPERTY)throw new CalendarOwnerError('The canonical record belongs to another property.',403);
 return{document:document!,state,event,plan};
}
export function prepareCalendarOwnerCorrection(document:SharedDocument|null,eventId:string,input:CalendarOwnerRequest,actor:HumanActorAttribution){
 const {state,event,plan}=calendarOwnerTarget(document,eventId);
 if(document!.revision!==input.expectedRevision)throw new CalendarOwnerError('Calendar state changed elsewhere. Reload and review before correcting the owner.');
 if(event.owner!==input.expectedOwner)throw new CalendarOwnerError('The saved Calendar Owner no longer matches the reviewed prior owner.');
 if(event.owner===input.replacementOwner)throw new CalendarOwnerError('The requested owner is already saved. No correction was made.',400);
 if(!actor.actorUserId||!actor.actorName||!actor.actorRole||!actor.actorUserCode)throw new CalendarOwnerError('Authenticated correction attribution is unavailable.',503);
 const corrected:CalendarEvent={...event,owner:input.replacementOwner,humanAttribution:{...event.humanAttribution,updated:actor}};
 const next={...state,calendarEvents:state.calendarEvents.map(row=>row.id===eventId?corrected:row)};
 const audit:OperationalEvent={id:randomUUID(),occurredAt:new Date().toISOString(),propertyId:CALENDAR_OWNER_PROPERTY,eventType:CALENDAR_OWNER_AUDIT,source:'HOUSE_OS',sourceRef:`calendar-owner:${eventId}`,entityType:'EVENT',entityId:eventId,actor:actor.actorName,payload:{...actor,reason:input.reason,oldOwner:event.owner,newOwner:corrected.owner,beforeRevision:document!.revision,afterRevision:document!.revision+1,eventPlanId:plan.id,changedBusinessFields:['owner'],attributionFields:['calendarEvents[target].humanAttribution.updated']}};
 audit.correlationId=audit.id;
 return{state:next,event:corrected,plan,audit};
}
export function calendarOwnerView(document:SharedDocument|null,eventId:string,audit:OperationalEvent|null){
 const {event,plan}=calendarOwnerTarget(document,eventId);
 return{eventId:event.id,title:event.title,date:event.date,owner:event.owner,status:event.status,planId:plan.id,planStatus:plan.status,revision:document!.revision,correction:audit?{id:audit.id,occurredAt:audit.occurredAt,actor:audit.actor,reason:audit.payload.reason,oldOwner:audit.payload.oldOwner,newOwner:audit.payload.newOwner,beforeRevision:audit.payload.beforeRevision,afterRevision:audit.payload.afterRevision}:null};
}
