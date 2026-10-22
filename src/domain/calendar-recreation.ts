import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';
import {activityDraftFromDefinition,planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {mexicoCityClock} from '@/domain/activity-recurrence';

export type RecreationInput={sourceId:string;targetType:'EVENT'|'ACTIVITY';date:string;title:string;start:string;end:string;location:string;owner:string;targetId?:string;standardId?:string;createdId:string};
export const recreationDirections=(type:CalendarEvent['type']):RecreationInput['targetType'][]=>type==='EVENT'?['ACTIVITY']:type==='ACTIVITY'?['EVENT']:type==='SPECIAL_DATE'?['EVENT','ACTIVITY']:[];
const validDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;
const equal=(a:unknown,b:unknown):boolean=>{
 const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
 return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
};
export function recreationTargetError(state:ToolsState,event:CalendarEvent){
 if(event.status!=='DRAFT'||event.briefArchive||event.recurrenceSeriesId)return 'Only an unused DRAFT target is eligible. Published, historical and recurring objects require a separately approved adoption.';
 if(state.eventPlans.some(p=>p.eventId===event.id)||state.marketingItems.some(m=>m.eventId===event.id)||state.scheduleAssignments.some(a=>a.activityId===event.id))return 'This target already has a brief or operational links. Nothing will be overwritten.';
 const clock=mexicoCityClock();if(event.date<clock.date||event.date===clock.date&&event.start!=='TBD'&&event.start<=clock.time)return 'Started or historical targets cannot receive recreated planning.';
 return null;
}
/** One canonical Tools commit; never mutate the source or convert its type. */
export function recreateCalendarBrief(state:ToolsState,input:RecreationInput,today=mexicoCityClock().date):{state:ToolsState;eventId:string}{
 const source=state.calendarEvents.find(e=>e.id===input.sourceId);
 if(!source||!recreationDirections(source.type).includes(input.targetType))throw Error('This recreation direction is not supported.');
 const definition=planningDefinitionFromBrief(state,source.id);
 if(!validDate(input.date)||input.date<today)throw Error('Choose a valid current or future occurrence date. Historical dates cannot receive recreated execution.');
 for(const value of [input.title,input.location,input.owner])if(!value?.trim()||value.length>2000)throw Error('Title, location and owner are required.');
 if([input.start,input.end].some(time=>time!=='TBD'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))throw Error('Review the occurrence times.');
 let event:CalendarEvent;
 if(input.targetId){
  const target=state.calendarEvents.find(e=>e.id===input.targetId);
  if(!target||target.id===source.id||target.type!==input.targetType||target.date!==input.date)throw Error('Choose an existing target of the selected type and date, separate from the source.');
  const denied=recreationTargetError(state,target);if(denied)throw Error(denied);
  event={...target,title:input.title.trim(),start:input.start,end:input.end,location:input.location.trim(),owner:input.owner.trim()};
 }else{
  if(!input.createdId||state.calendarEvents.some(e=>e.id===input.createdId))throw Error('The new calendar identity is already in use.');
  if(state.calendarEvents.some(e=>['EVENT','ACTIVITY'].includes(e.type)&&e.date===input.date&&e.status!=='ARCHIVED'&&!e.briefArchive))throw Error('This date already has an Event or Activity. Select an eligible existing draft; do not duplicate a published party.');
  event={id:input.createdId,title:input.title.trim(),type:input.targetType,date:input.date,start:input.start,end:input.end,location:input.location.trim(),owner:input.owner.trim(),status:'DRAFT',guestFacing:source.guestFacing,expectedAttendance:source.expectedAttendance,promise:definition.guestPromise};
 }
 let copy=definition;
 if(input.targetType==='ACTIVITY'){
  const standard=state.standards.find(s=>s.id===input.standardId&&s.area==='Activities'&&s.status==='PUBLISHED'&&s.activityDefinition?.sourceEvent?.eventId===source.id&&s.activityDefinition.sourceEvent.eventPlanId===definition.sourceEvent!.eventPlanId);
  if(!standard?.activityDefinition)throw Error('First save, review and publish a source-backed Activity Standard. A draft Standard cannot govern an Activity.');
  // Re-sanitize even legacy definitions: no actuals or prior human attribution enter a new occurrence.
  const projected=activityDraftFromDefinition(standard.activityDefinition);
  copy=planningDefinitionFromBrief({calendarEvents:[{...source,title:standard.activityDefinition.title}],eventPlans:[{...projected,id:definition.sourceEvent!.eventPlanId,eventId:source.id}]},source.id);
  event={...event,title:standard.activityDefinition.title,start:standard.activityDefinition.start,end:standard.activityDefinition.end,location:standard.activityDefinition.location,owner:standard.activityDefinition.owner,promise:copy.guestPromise,expectedAttendance:standard.activityDefinition.expectedAttendance,activityStandardId:standard.id,activityStandardVersion:standard.version};
 }
 const planId='plan-'+event.id;
 if(state.eventPlans.some(p=>p.id===planId))throw Error('The target plan identity is already in use.');
 const actionIds=new Map(copy.departmentWork.map((r,i)=>[r.id,'work-'+event.id+'-'+i]));
 const plan:EventPlan={...activityDraftFromDefinition(copy),id:planId,eventId:event.id,status:'DRAFT',recreatedFrom:definition.sourceEvent,
  departmentWork:copy.departmentWork.map(r=>({...r,id:actionIds.get(r.id)!,dependencyIds:r.dependencyIds?.map(id=>actionIds.get(id)||id)})),
  successMeasures:copy.successMeasures?.map(({humanAttribution:_old,...r})=>r),
  ...(event.type==='ACTIVITY'?{activityStandardId:event.activityStandardId,activityStandardVersion:event.activityStandardVersion}:{})};
 return{eventId:event.id,state:{...state,calendarEvents:input.targetId?state.calendarEvents.map(e=>e.id===event.id?event:e):[...state.calendarEvents,event],eventPlans:[...state.eventPlans,plan]}};
}

/** Validate new source links against canonical planning, not client-claimed provenance. */
export function recreationDenial(before:ToolsState,after:ToolsState):string|null{
 const previousPlans=new Map(before.eventPlans.map(plan=>[plan.id,plan]));
 for(const plan of after.eventPlans){
  const previous=previousPlans.get(plan.id);
  if(previous){if(!equal(previous.recreatedFrom,plan.recreatedFrom))return 'Recreation source linkage is immutable.';continue;}
  if(!plan.recreatedFrom)continue;
  try{
   const source=before.calendarEvents.find(e=>e.id===plan.recreatedFrom!.eventId),sourcePlan=before.eventPlans.find(p=>p.id===plan.recreatedFrom!.eventPlanId),event=after.calendarEvents.find(e=>e.id===plan.eventId);
   if(!source||!sourcePlan||!event||!equal(source,after.calendarEvents.find(e=>e.id===source.id))||!equal(sourcePlan,after.eventPlans.find(p=>p.id===sourcePlan.id)))return 'Recreation must preserve its exact source object and brief unchanged.';
   const result=recreateCalendarBrief(before,{sourceId:source.id,targetType:event.type as RecreationInput['targetType'],date:event.date,title:event.title,start:event.start,end:event.end,location:event.location,owner:event.owner,targetId:before.calendarEvents.some(e=>e.id===event.id)?event.id:undefined,standardId:event.activityStandardId,createdId:event.id});
   const expected=result.state.eventPlans.find(p=>p.id===plan.id);
   const clean=(row:unknown)=>{const {humanAttribution:_actor,...rest}=row as Record<string,unknown>;return rest;};
   if(!expected||!equal(clean(plan),clean(expected))||!equal(clean(event),clean(result.state.calendarEvents.find(e=>e.id===event.id))))return 'Recreated drafts must contain canonical planning only, with independent execution and results.';
  }catch(error){return error instanceof Error?error.message:'Invalid recreation.';}
 }
 return null;
}
