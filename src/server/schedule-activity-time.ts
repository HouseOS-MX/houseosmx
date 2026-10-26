import {randomUUID} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {mexicoCityClock} from '@/domain/activity-recurrence';
import {activityTimeCorrectionAvailable,type ActivityTimeCorrection} from '@/domain/schedule-activities';
import {canonicalScheduleAssignment,scheduleEditedState,scheduleDuration,scheduleEndDate,validateScheduleCandidate,weekStartForDate} from '@/domain/schedule-roster';
import {schedulePropertyId,templateEqual} from '@/domain/schedule-templates';
import type {EventPlan,ToolsState} from '@/domain/tools';
import type {HumanActorAttribution} from '@/domain/human-attribution';
import type {SharedDocument,StoredUser} from './house-store';
import type {OperationalEvent} from './binding-store';
import {toolsActorScope} from './scoped-tools-access';
import {sharedToolsDenial} from './shared-tools-authorization';

export class ActivityTimeError extends Error{
 constructor(message:string,public status=400,public outcome?:'UNCONFIRMED'|'COMMITTED'){super(message);}
}
const text=(value:unknown)=>typeof value==='string'&&Boolean(value.trim());
const recorded=(value:unknown)=>value!==undefined&&value!==null&&value!=='';
/** Only explicit BEFORE preparation is exempt. Phase-less legacy work is live/unknown, never inferred as preparation. */
function recordedExecutionOrResults(plan:EventPlan){
 const performance=plan.performance;
 return Boolean(text(plan.closeoutCompletedAt)||
  plan.debrief&&(Object.values(plan.debrief).some(text)||plan.debrief.standardRevisionNeeded===true)||
  plan.departmentWork?.some(row=>row.phase!=='BEFORE'&&(row.status==='DONE'||row.status==='BLOCKED'||[row.observation,row.observedAt,row.observedBy,row.blockedReason].some(text)))||
  plan.successMeasures?.some(row=>recorded(row.actual)||[row.explanation,row.actualRecordedAt,row.actualSource,row.actualActor].some(text)||row.actualVerification&&row.actualVerification!=='UNKNOWN')||
  performance&&([performance.spotsSold,performance.participants,performance.eventRevenue,performance.guestsInHouse,performance.commissionAmount].some(recorded)||[performance.recordedAt,performance.notes].some(text)||
   Object.entries(performance.facts||{}).some(([key,fact])=>key!=='humanAttribution'&&fact&&(recorded(fact.value)||fact.verification&&fact.verification!=='UNKNOWN'||[fact.recordedAt,fact.source,fact.actor].some(text)))));
}
export function parseActivityTimeCorrection(value:unknown):ActivityTimeCorrection{
 const body=value as ActivityTimeCorrection;
 const keys=['eventId','expectedRevision','start','end','personId'];
 if(!body||typeof body!=='object'||Array.isArray(body)||keys.some(key=>!(key in body))||Object.keys(body).some(key=>![...keys,'notStartedConfirmed'].includes(key))||'notStartedConfirmed' in body&&typeof body.notStartedConfirmed!=='boolean'||
  typeof body.eventId!=='string'||!body.eventId||body.eventId.length>200||typeof body.personId!=='string'||!body.personId||body.personId.length>200||
  !Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1||body.expectedRevision>=Number.MAX_SAFE_INTEGER||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.end)||scheduleDuration(body)===null)
  throw new ActivityTimeError('Choose valid, unequal Activity start/end times and a responsible Person. An earlier end time ends the next day.');
 return body;
}
/** One unstarted occurrence only. All values and permissions are resolved from canonical state. */
export function prepareActivityTimeCorrection(document:SharedDocument|null,input:ActivityTimeCorrection,profile:AccessProfile,user:StoredUser,actor:HumanActorAttribution,now=new Date()){
 const state=document?.state as ToolsState|undefined;
 if(document?.scope!=='tools'||!state||!Array.isArray(state.calendarEvents)||!Array.isArray(state.eventPlans)||!Array.isArray(state.scheduleAssignments))throw new ActivityTimeError('Canonical Activity and Schedule are unavailable.',503);
 if(document.revision!==input.expectedRevision)throw new ActivityTimeError('Schedule or Activity changed elsewhere. Refresh and review; nothing was overwritten.',409);
 if(!hasPropertyAccess(profile,schedulePropertyId)||('propertyId' in state&&state.propertyId!==schedulePropertyId))throw new ActivityTimeError('Apapacho property access is required.',403);
 const scope=toolsActorScope(state,profile,user);
 if(!scope.propertySchedule&&!(scope.departmentSchedule&&scope.departments.has('Activities')))throw new ActivityTimeError('Activities scheduling scope is required.',403);
 if(!hasPermission(profile,'EVENT_EDIT')||!hasPermission(profile,'EVENT_PUBLISH')||!hasPermission(profile,'SHIFT_EDIT')||!hasPermission(profile,'SHIFT_ASSIGN'))throw new ActivityTimeError('Event edit/publish and Schedule edit/assign authority are required.',403);
 if(!actor?.actorUserId||actor.actorUserId!==user.id||!actor.actorName||!actor.actorRole||!actor.actorUserCode)throw new ActivityTimeError('Authenticated human attribution is unavailable.',503);
 const events=state.calendarEvents.filter(row=>row.id===input.eventId),event=events[0],plans=state.eventPlans.filter(row=>row.eventId===input.eventId),plan=plans[0];
 if(events.length!==1||plans.length!==1||state.eventPlans.filter(row=>row.id===plan.id).length!==1)throw new ActivityTimeError('A unique canonical Activity and linked EventPlan are required.',409);
 if(!activityTimeCorrectionAvailable(event,now)||plan.status!=='PUBLISHED')throw new ActivityTimeError('Only an unstarted published Activity with invalid times and its published EventPlan can be corrected here. Historical and archived work is protected.',409);
 if(recordedExecutionOrResults(plan))throw new ActivityTimeError('Recorded execution, Results or debrief is protected. No occurrence hours or staffing were changed.',409);
 const clock=mexicoCityClock(now),sameDay=event.date===clock.date;
 if(sameDay&&input.notStartedConfirmed!==true)throw new ActivityTimeError('Confirm that this Activity has not started before saving a same-day correction.',409);
 if(sameDay&&input.start<=clock.time)throw new ActivityTimeError('The proposed start must be later than the current server-side Mexico City time. Nothing was saved.',409);
 if([event,plan].some(row=>'propertyId' in row&&row.propertyId!==schedulePropertyId))throw new ActivityTimeError('Activity belongs to another property.',403);
 if(event.activityStandardId){const standards=state.standards.filter(row=>row.id===event.activityStandardId&&row.version===event.activityStandardVersion&&row.status==='PUBLISHED');if(standards.length!==1||plan.activityStandardId!==event.activityStandardId||plan.activityStandardVersion!==event.activityStandardVersion)throw new ActivityTimeError('The existing published Activity Standard and EventPlan links must match.',409);}
 const sameTitle=state.calendarEvents.filter(row=>row.type==='ACTIVITY'&&row.date===event.date&&row.title===event.title&&row.status!=='ARCHIVED'&&!row.briefArchive);
 const linked=state.scheduleAssignments.filter(row=>row.activityId===event.id||!row.activityId&&row.function==='Activities'&&row.date===event.date&&row.position===event.title);
 if(linked.length>1||linked.some(row=>!row.activityId&&sameTitle.length!==1))throw new ActivityTimeError('Activity staffing is ambiguous. No existing assignments were replaced.',409);
 const prior=linked[0];
 if(prior&&(prior.status==='ARCHIVED'||prior.date!==event.date||prior.function!=='Activities'||prior.date<clock.date))throw new ActivityTimeError('Historical, archived or incompatible staffing is protected.',409);
 if(!prior&&!hasPermission(profile,'SHIFT_CREATE'))throw new ActivityTimeError('Permission required: SHIFT_CREATE.',403);
 const people=state.people.filter(person=>person.id===input.personId),person=people[0];
 if(people.length!==1||!person.active||!person.functions.includes('Activities'))throw new ActivityTimeError('Select an active canonical eligible Activities Person.');
 if(person&&'propertyId' in person&&person.propertyId!==schedulePropertyId)throw new ActivityTimeError('Person belongs to another property.',403);
 const corrected={...event,start:input.start,end:input.end,endDate:scheduleEndDate({date:event.date,start:input.start,end:input.end}),...(event.recurrenceSeriesId?{recurrenceOverride:true}:{}),humanAttribution:{...event.humanAttribution,updated:actor}};
 const assignment=canonicalScheduleAssignment({...prior,id:prior?.id??`schedule-activity-${randomUUID()}`,date:event.date,function:'Activities' as const,position:event.title,person:person.name,personId:person.id,start:input.start,end:input.end,location:prior?.location||'Apapacho',activityId:event.id,status:prior?.status??'DRAFT' as const,humanAttribution:{...prior?.humanAttribution,[prior?'updated':'created']:actor}});
 if(!scope.schedule(assignment as unknown as Record<string,unknown>)||prior&&!scope.schedule(prior as unknown as Record<string,unknown>))throw new ActivityTimeError('Activity assignment is outside authorized scheduling scope.',403);
 const errors=validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(event.date),assignment);if(errors.length)throw new ActivityTimeError(errors.map(error=>error.message).join('\n'));
 const next=scheduleEditedState({...state,calendarEvents:state.calendarEvents.map(row=>row.id===event.id?corrected:row)},prior?state.scheduleAssignments.map(row=>row.id===prior.id?assignment:row):[...state.scheduleAssignments,assignment],new Set([weekStartForDate(event.date)]));
 const denial=sharedToolsDenial(state,next,profile,user);if(denial)throw new ActivityTimeError(denial,403);
 if(!templateEqual(state.eventPlans,next.eventPlans))throw new ActivityTimeError('EventPlan preservation failed.',409);
 const audit:OperationalEvent={id:randomUUID(),occurredAt:now.toISOString(),propertyId:schedulePropertyId,eventType:'SCHEDULE_ACTIVITY_TIME_CORRECTED',source:'HOUSE_OS',sourceRef:`schedule-activity:${event.id}`,entityType:'ACTIVITY',entityId:event.id,actor:actor.actorName,payload:{...actor,eventId:event.id,eventPlanId:plan.id,assignmentId:assignment.id,beforeRevision:document.revision,afterRevision:document.revision+1,before:{start:event.start,end:event.end,endDate:event.endDate,personId:prior?.personId??null},after:{start:corrected.start,end:corrected.end,endDate:corrected.endDate,personId:person.id},recurrenceOverride:corrected.recurrenceOverride??false,activityStandardId:event.activityStandardId,activityStandardVersion:event.activityStandardVersion,...(sameDay?{sameDayConfirmation:{notStartedConfirmed:true,assertionType:'MANAGER_AFFIRMATION',independentExecutionVerification:false,serverDate:clock.date,serverTime:clock.time,serverCheckedAt:now.toISOString()}}:{})}};
 audit.correlationId=audit.id;
 return{state:next,event:corrected,plan,assignment:next.scheduleAssignments.find(row=>row.id===assignment.id)!,audit};
}

export async function saveActivityTimeCorrection(value:unknown){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
 try{
  const input=parseActivityTimeCorrection(value),{authorizeDataAccess}=await import('./data-access'),access=await authorizeDataAccess(['SCHEDULE_PROPERTY_VIEW','SCHEDULE_DEPARTMENT_VIEW','TOOLS_SCHEDULE','TOOLS']);
  if('response' in access)return access.response;
  if((process.env.CLOUDBEDS_PROPERTY_ID||schedulePropertyId)!==schedulePropertyId)throw new ActivityTimeError('Apapacho property access is required.',403);
  const {currentHumanAttribution}=await import('./human-attribution-context'),actor=await currentHumanAttribution();if(!actor)throw new ActivityTimeError('Authenticated human attribution is unavailable.',503);
  const {readScheduleActivityDocument,commitScheduleActivityTime}=await import('./house-store');
  const next=prepareActivityTimeCorrection(await readScheduleActivityDocument(),input,access.profile,access.user,actor);
  let saved:{ok:boolean};try{saved=await commitScheduleActivityTime(next.state,input.expectedRevision,next.audit);}catch{throw new ActivityTimeError('Save outcome is unconfirmed. Reload Schedule before retrying; do not repeat this action blindly.',503,'UNCONFIRMED');}
  if(!saved.ok)throw new ActivityTimeError('Schedule or Activity changed while saving. Nothing from this correction was saved. Refresh and review.',409);
  try{
   const fresh=await readScheduleActivityDocument(),state=fresh?.state as ToolsState|undefined;
   const {listOperationalEvents}=await import('./binding-store'),audits=await listOperationalEvents({entityId:input.eventId,entityType:'ACTIVITY',limit:10});
   if(!fresh||fresh.revision<input.expectedRevision+1||!templateEqual(state?.calendarEvents.find(row=>row.id===input.eventId),next.event)||!templateEqual(state?.scheduleAssignments.find(row=>row.id===next.assignment.id),next.assignment)||!templateEqual(state?.eventPlans.find(row=>row.id===next.plan.id),next.plan)||!audits.some(row=>row.id===next.audit.id&&templateEqual(row.payload,next.audit.payload)))throw Error('Readback differs');
   return reply({ok:true,confirmed:true,revision:fresh.revision,eventId:next.event.id,assignmentId:next.assignment.id,auditId:next.audit.id});
  }catch{throw new ActivityTimeError('Activity time, staffing and audit committed, but fresh confirmation is unavailable. Refresh and review; do not repeat the correction blindly.',503,'COMMITTED');}
 }catch(error){return reply({ok:false,error:error instanceof ActivityTimeError?error.message:'Activity correction is unavailable. Nothing is confirmed saved.',...(error instanceof ActivityTimeError&&error.outcome?{outcome:error.outcome}:{})},error instanceof ActivityTimeError?error.status:503);}
}
