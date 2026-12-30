import {currentOwnerLabel} from '@/domain/current-event-owner';
import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';
import {activityDraftFromDefinition,planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {mexicoCityClock} from '@/domain/activity-clock';

export type RecreationInput={sourceId:string;targetType:'EVENT'|'ACTIVITY';date:string;title:string;start:string;end:string;location:string;owner:string;targetId?:string;standardId?:string;createdId:string;planningReviewed?:boolean;reviewedConflictIds?:string[]};
export const recreationDirections=(type:CalendarEvent['type']):RecreationInput['targetType'][]=>type==='EVENT'?['ACTIVITY']:type==='ACTIVITY'?['EVENT']:type==='SPECIAL_DATE'?['EVENT','ACTIVITY']:[];
const validDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;
const equal=(a:unknown,b:unknown):boolean=>{
 const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
 return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
};
export function recreationTargetError(state:ToolsState,event:CalendarEvent){
 if(event.briefArchive||!['DRAFT','PUBLISHED'].includes(event.status)||event.status==='PUBLISHED'&&event.type!=='EVENT')return 'Choose an unused DRAFT, or a published EVENT without a brief. Published Activities retain their Standard workflow.';
 if(state.eventPlans.some(p=>p.eventId===event.id))return 'This target already has an EventPlan. Open that brief; nothing will be overwritten.';
 if(event.status==='DRAFT'&&(event.recurrenceSeriesId||state.marketingItems.some(m=>m.eventId===event.id)||state.scheduleAssignments.some(a=>a.activityId===event.id)))return 'This draft already has operational links. Nothing will be overwritten.';
 const clock=mexicoCityClock();if(event.date<clock.date||event.date===clock.date&&event.start!=='TBD'&&event.start<=clock.time)return 'Started or historical targets cannot receive recreated planning.';
 return null;
}
const normalized=(text:string)=>text.normalize('NFKC').trim().toLocaleLowerCase('en').replace(/\s+/g,' ');
const active=(event:CalendarEvent)=>['EVENT','ACTIVITY'].includes(event.type)&&event.status!=='ARCHIVED'&&!event.briefArchive;
/** Preview and write use the same metadata. Published EVENT adoption never edits its calendar row. */
export function recreationDestination(state:ToolsState,input:RecreationInput):CalendarEvent{
 const target=state.calendarEvents.find(e=>e.id===input.targetId);
 if(target?.status==='PUBLISHED')return target;
 let event={...(target||{}),id:target?.id||input.createdId,type:input.targetType,date:input.date,title:input.title.trim(),start:input.start,end:input.end,location:input.location.trim(),owner:input.owner.trim(),status:'DRAFT'} as CalendarEvent;
 if(input.targetType==='ACTIVITY'){
  const standard=state.standards.find(s=>s.id===input.standardId),definition=standard?.activityDefinition;
  if(definition)event={...event,title:definition.title,start:definition.start,end:definition.end,location:definition.location,owner:currentOwnerLabel(definition.owner,state.people),activityStandardId:standard!.id,activityStandardVersion:standard!.version};
 }
 return event;
}
const sameSlot=(a:CalendarEvent,b:CalendarEvent)=>a.date===b.date&&a.start===b.start&&a.end===b.end&&normalized(a.location)===normalized(b.location);
const activityKey=(state:ToolsState,event:CalendarEvent)=>state.standards.find(s=>s.id===event.activityStandardId)?.activityDefinition?.activityKey;
/** Identity, lineage and concrete slot prevent repeats without imposing one event per date. */
export function recreationDuplicates(state:ToolsState,input:RecreationInput){
 const proposed=recreationDestination(state,input);
 return state.calendarEvents.filter(row=>active(row)&&row.id!==input.targetId&&sameSlot(row,proposed)&&(
  normalized(row.title)===normalized(proposed.title)||
  row.type===proposed.type&&state.eventPlans.some(p=>p.eventId===row.id&&p.recreatedFrom?.eventId===input.sourceId)||
  row.type==='ACTIVITY'&&proposed.type==='ACTIVITY'&&!!activityKey(state,proposed)&&activityKey(state,row)===activityKey(state,proposed)
 ));
}
const minutes=(time:string)=>/^\d{2}:\d{2}$/.test(time)?Number(time.slice(0,2))*60+Number(time.slice(3)):null;
function overlaps(a:CalendarEvent,b:CalendarEvent){
 const startA=minutes(a.start),endA=minutes(a.end),startB=minutes(b.start),endB=minutes(b.end);
 if(startA===null||endA===null||startB===null||endB===null)return true;
 return startA<(endB<=startB?endB+1440:endB)&&startB<(endA<=startA?endA+1440:endA);
}
export function recreationConflicts(state:ToolsState,input:RecreationInput){
 const proposed=recreationDestination(state,input);
 return state.calendarEvents.filter(row=>active(row)&&row.id!==input.targetId&&row.id!==input.sourceId&&row.date===proposed.date&&overlaps(row,proposed));
}
/** Find an exact Save attempt even if another authorized editor subsequently edited its draft. */
export function savedRecreation(state:ToolsState,input:RecreationInput):string|null{
 const plan=state.eventPlans.find(p=>p.recreationReview?.requestId===input.createdId&&p.recreatedFrom?.eventId===input.sourceId);
 const event=plan&&state.calendarEvents.find(e=>e.id===plan.eventId);
 return event&&event.type===input.targetType&&event.id===(input.targetId||input.createdId)?event.id:null;
}
/** One canonical Tools commit; never mutate the source or convert its type. */
export function recreateCalendarBrief(state:ToolsState,input:RecreationInput,today=mexicoCityClock().date):{state:ToolsState;eventId:string}{
 const source=state.calendarEvents.find(e=>e.id===input.sourceId);
 if(!source||!recreationDirections(source.type).includes(input.targetType))throw Error('This recreation direction is not supported.');
 const definition=planningDefinitionFromBrief(state,source.id);
 if(!validDate(input.date)||input.date<today)throw Error('Choose a valid current or future occurrence date. Historical dates cannot receive recreated execution.');
 if(!input.createdId||!/^[\w:-]{1,180}$/.test(input.createdId)||state.eventPlans.some(p=>p.recreationReview?.requestId===input.createdId))throw Error('This Save attempt already has a recorded result. Check the saved brief before retrying.');
 if(input.planningReviewed!==true)throw Error('Review responsibilities, deadlines, targets and guest experience for this occurrence before saving.');
 for(const value of [input.title,input.location,input.owner])if(!value?.trim()||value.length>2000)throw Error('Title, location and owner are required.');
 if([input.start,input.end].some(time=>time!=='TBD'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))throw Error('Review the occurrence times.');
 let event:CalendarEvent;
 if(input.targetId){
  const target=state.calendarEvents.find(e=>e.id===input.targetId);
  if(!target||target.id===source.id||target.type!==input.targetType||target.date!==input.date)throw Error('Choose an existing target of the selected type and date, separate from the source.');
  const denied=recreationTargetError(state,target);if(denied)throw Error(denied);
  event=target.status==='PUBLISHED'?target:{...target,title:input.title.trim(),start:input.start,end:input.end,location:input.location.trim(),owner:input.owner.trim()};
 }else{
  if(!input.createdId||state.calendarEvents.some(e=>e.id===input.createdId))throw Error('The new calendar identity is already in use.');
  if(recreationDuplicates(state,input).length)throw Error('This intended occurrence already exists. Open its existing brief instead of creating a duplicate.');
  event={id:input.createdId,title:input.title.trim(),type:input.targetType,date:input.date,start:input.start,end:input.end,location:input.location.trim(),owner:input.owner.trim(),status:'DRAFT',guestFacing:source.guestFacing,expectedAttendance:source.expectedAttendance,promise:definition.guestPromise};
 }
 const conflictIds=recreationConflicts(state,input).map(e=>e.id).sort();
 if(!equal([...new Set(input.reviewedConflictIds||[])].sort(),conflictIds))throw Error('Review the current overlapping calendar items before saving. They will not be overwritten.');
 let copy=definition;
 if(input.targetType==='ACTIVITY'){
  const standard=state.standards.find(s=>s.id===input.standardId&&s.area==='Activities'&&s.status==='PUBLISHED'&&s.activityDefinition?.sourceEvent?.eventId===source.id&&s.activityDefinition.sourceEvent.eventPlanId===definition.sourceEvent!.eventPlanId);
  if(!standard?.activityDefinition)throw Error('First save, review and publish a source-backed Activity Standard. A draft Standard cannot govern an Activity.');
  // Re-sanitize even legacy definitions: no actuals or prior human attribution enter a new occurrence.
  const projected=activityDraftFromDefinition(standard.activityDefinition);
  copy=planningDefinitionFromBrief({calendarEvents:[{...source,title:standard.activityDefinition.title}],eventPlans:[{...projected,id:definition.sourceEvent!.eventPlanId,eventId:source.id}]},source.id);
  event={...event,title:standard.activityDefinition.title,start:standard.activityDefinition.start,end:standard.activityDefinition.end,location:standard.activityDefinition.location,owner:currentOwnerLabel(standard.activityDefinition.owner,state.people),promise:copy.guestPromise,expectedAttendance:standard.activityDefinition.expectedAttendance,activityStandardId:standard.id,activityStandardVersion:standard.version};
 }
 const planId='plan-'+event.id;
 if(state.eventPlans.some(p=>p.id===planId))throw Error('The target plan identity is already in use.');
 const actionIds=new Map(copy.departmentWork.map((r,i)=>[r.id,'work-'+event.id+'-'+i]));
 const plan:EventPlan={...activityDraftFromDefinition(copy),id:planId,eventId:event.id,status:'DRAFT',recreatedFrom:definition.sourceEvent,
  recreationReview:{requestId:input.createdId,planningReviewed:true,conflictIds},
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
  if(previous){if(!equal(previous.recreatedFrom,plan.recreatedFrom)||!equal(previous.recreationReview,plan.recreationReview))return 'Recreation source linkage and review receipt are immutable.';continue;}
  if(!plan.recreatedFrom)continue;
  try{
   const source=before.calendarEvents.find(e=>e.id===plan.recreatedFrom!.eventId),sourcePlan=before.eventPlans.find(p=>p.id===plan.recreatedFrom!.eventPlanId),event=after.calendarEvents.find(e=>e.id===plan.eventId);
   if(!source||!sourcePlan||!event||!equal(source,after.calendarEvents.find(e=>e.id===source.id))||!equal(sourcePlan,after.eventPlans.find(p=>p.id===sourcePlan.id)))return 'Recreation must preserve its exact source object and brief unchanged.';
   const review=plan.recreationReview;
   if(!review||review.planningReviewed!==true||!Array.isArray(review.conflictIds)||review.conflictIds.some(id=>typeof id!=='string'))return 'Recreation requires explicit per-occurrence planning and conflict review.';
   const result=recreateCalendarBrief(before,{sourceId:source.id,targetType:event.type as RecreationInput['targetType'],date:event.date,title:event.title,start:event.start,end:event.end,location:event.location,owner:event.owner,targetId:before.calendarEvents.some(e=>e.id===event.id)?event.id:undefined,standardId:event.activityStandardId,createdId:review.requestId,planningReviewed:true,reviewedConflictIds:review.conflictIds});
   const expected=result.state.eventPlans.find(p=>p.id===plan.id);
   if(before.calendarEvents.some(e=>e.id===event.id&&e.status==='PUBLISHED')){
    if(Object.keys({...before,...after}).some(key=>key!=='eventPlans'&&!equal(before[key as keyof ToolsState],after[key as keyof ToolsState]))||after.eventPlans.length!==before.eventPlans.length+1||before.eventPlans.some(prior=>!equal(prior,after.eventPlans.find(row=>row.id===prior.id))))return 'Planning adoption may only attach one draft. Existing calendar, planning, recurrence, marketing, Schedule and operational data must stay unchanged.';
   }
   const clean=(row:unknown)=>{const {humanAttribution:_actor,...rest}=row as Record<string,unknown>;return rest;};
   if(!expected||!equal(clean(plan),clean(expected))||!equal(clean(event),clean(result.state.calendarEvents.find(e=>e.id===event.id))))return 'Recreated drafts must contain canonical planning only, with independent execution and results.';
  }catch(error){return error instanceof Error?error.message:'Invalid recreation.';}
 }
 return null;
}
