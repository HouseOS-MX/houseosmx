import {partyTerminals} from './party-terminals';
import {currentOwnerLabel} from '@/domain/current-event-owner';
import {guestAccessFields} from './brief-guest-access';
import {mexicoCityClock,type RecurrenceClock} from './activity-clock';
export {mexicoCityClock,type RecurrenceClock} from './activity-clock';
import type {ActivityRecurrenceSeries,CalendarEvent,EventDepartmentWork,EventPlan,StandardTemplateDefinition,ToolsState} from "@/domain/tools";
import {occurrenceMeasures} from "@/domain/event-brief";
import {eventActionKey} from "@/domain/event-action-readiness";
import {weeklyCopyTime} from './weekly-action-dates';

export const ACTIVITY_RECURRENCE_HORIZON_DAYS=84;

const dateAtNoon=(date:string)=>new Date(`${date}T12:00:00Z`);
const addDays=(date:string,days:number)=>{const value=dateAtNoon(date);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(dateAtNoon(value).getTime());
const safeId=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const occurrenceId=(seriesId:string,date:string)=>`ACT-${safeId(seriesId)}-${date}`;

export type RecurrenceResult={state:ToolsState;created:number;updated:number;archived:number};

export function recurrenceError(series:ActivityRecurrenceSeries){
  if(!series.id.trim())return"Recurrence identity is required.";
  if(series.frequency!=="WEEKLY")return"Only weekly recurrence is supported.";
  if(!Number.isInteger(series.weekday)||series.weekday<0||series.weekday>6)return"Weekday must be Sunday (0) through Saturday (6).";
  if(!validDate(series.startDate)||series.endDate&&!validDate(series.endDate))return"Recurrence dates are invalid.";
  if(series.endDate&&series.endDate<series.startDate)return"End date cannot precede start date.";
  if(!series.activityStandardId||series.activityStandardVersion<1)return"A published Activity Standard version is required.";
  if(series.skippedDates.some(date=>!validDate(date)))return"Skipped dates must use YYYY-MM-DD.";
  return null;
}

export function weeklyDates(series:ActivityRecurrenceSeries,clock:RecurrenceClock,horizonDays=ACTIVITY_RECURRENCE_HORIZON_DAYS){
  const from=series.startDate>clock.date?series.startDate:clock.date;
  const through=series.endDate&&series.endDate<addDays(clock.date,horizonDays-1)?series.endDate:addDays(clock.date,horizonDays-1);
  if(!series.active||from>through)return{dates:[] as string[],through};
  let cursor=from;
  while(dateAtNoon(cursor).getUTCDay()!==series.weekday)cursor=addDays(cursor,1);
  const skipped=new Set(series.skippedDates);
  const dates:string[]=[];
  for(;cursor<=through;cursor=addDays(cursor,7))if(!skipped.has(cursor))dates.push(cursor);
  return{dates,through};
}

/** Reject an overlapping continuation even beyond the materialized horizon.
 * Existing series, individual edits and plans are never deleted to make room. */
function assertNoDateOverlap(state:ToolsState,series:ActivityRecurrenceSeries,clock:RecurrenceClock){
 if(!series.active)return;
 for(const other of state.activityRecurrenceSeries||[]){
  if(other.id===series.id||!other.active||other.activityKey!==series.activityKey||other.weekday!==series.weekday)continue;
  const from=[series.startDate,other.startDate,clock.date].sort().at(-1)!;
  const through=[series.endDate,other.endDate].filter((date):date is string=>Boolean(date)).sort()[0];
  let date=addDays(from,(series.weekday-dateAtNoon(from).getUTCDay()+7)%7);
  const skips=new Set([...series.skippedDates,...other.skippedDates]);
  // The first non-skipped shared weekday suffices, including open-ended series.
  for(let attempt=0;attempt<=skips.size&&(!through||date<=through);attempt++,date=addDays(date,7))if(!skips.has(date))throw Error(`This Activity already has a recurring date on ${date}. Review the existing series; nothing was saved.`);
 }
 const skips=new Set(series.skippedDates);
 const conflict=state.calendarEvents.find(event=>event.type==='ACTIVITY'&&event.recurrenceSeriesId!==series.id&&event.status!=='ARCHIVED'&&event.date>=clock.date&&event.date>=series.startDate&&(!series.endDate||event.date<=series.endDate)&&!skips.has(event.date)&&dateAtNoon(event.date).getUTCDay()===series.weekday&&state.standards.some(standard=>standard.id===event.activityStandardId&&standard.activityDefinition?.activityKey===series.activityKey));
 if(conflict)throw Error(`This Activity already has an occurrence on ${conflict.date}. Review the existing occurrence; nothing was saved.`);
}

function exactStandard(state:ToolsState,series:ActivityRecurrenceSeries){
  return state.standards.find(row=>row.id===series.activityStandardId&&row.version===series.activityStandardVersion&&row.status==="PUBLISHED"&&row.activityDefinition);
}

function eventStarted(event:CalendarEvent,clock:RecurrenceClock){
  return event.date<clock.date||event.date===clock.date&&(event.start||"00:00")<=clock.time;
}

type OccurrenceDates={occurrenceDate:string;referenceDate:string;weeklyTimes?:Array<string|undefined>};
export class RecurringActionTimingError extends Error{}
/** An explicitly phased DURING action identifies the legacy Standard's event
 * day, unlike an unrelated old occurrence. Agree on one day; never assume the
 * earliest action is event day, since it may be preparation days beforehand. */
function duringDates(standard:StandardTemplateDefinition){
 const definition=standard.activityDefinition!,during=definition.departmentWork.filter(row=>row.phase==='DURING'&&row.stage!=='after'&&row.executionRequired!==false&&row.scheduledAt);
 if(!during.length)return new Set<string>();
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 const overnight=time.test(definition.start)&&time.test(definition.end)&&definition.end<=definition.start;
 return new Set(during.map(row=>{
  const value=row.scheduledAt!,date=value.slice(0,10),at=value.slice(11);
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)||!validDate(date)||dateAtNoon(date).toISOString().slice(0,10)!==date||!time.test(at))throw new RecurringActionTimingError('Recurring action dates require valid DURING timing in the pinned Standard. Nothing was saved.');
  return overnight&&at<=definition.end?addDays(date,-1):date;
 }));
}
/** Explicit source authority wins. Legacy phased execution provides its own
 * reference day; unphased legacy definitions retain the existing fallback. */
export function recurringPlanDates(series:ActivityRecurrenceSeries,standard:StandardTemplateDefinition,date:string,state?:Pick<ToolsState,'calendarEvents'>):OccurrenceDates{
 if(!validDate(series.startDate)||!Number.isInteger(series.weekday)||series.weekday<0||series.weekday>6)throw Error('Recurring action dates require a valid series start and weekday.');
 const definition=standard.activityDefinition!;
 if(definition.sourceEvent?.date)return {occurrenceDate:date,referenceDate:definition.sourceEvent.date};
 const anchors=[...duringDates(standard)].sort();
 if(anchors.length){
  // Some Standards were assembled from more than one weekly copy. Require
  // one weekday and an unambiguous offset for every dated execution row.
  const referenceDate=anchors[0],weekday=dateAtNoon(referenceDate).getUTCDay();
  const conflict=()=>new RecurringActionTimingError('Recurring action dates have conflicting DURING days. Review the pinned Standard timing; nothing was saved.');
  if(anchors.some(day=>dateAtNoon(day).getUTCDay()!==weekday))throw conflict();
  const weeklyTimes=definition.departmentWork.map(row=>{
   if(!row.scheduledAt||row.executionRequired===false)return;
   if(anchors.length===1&&row.phase!=='AFTER'&&row.stage!=='after')return;
   const projected=weeklyCopyTime(row,anchors,date,definition.start,definition.end);
   if(!projected&&anchors.length>1)throw new RecurringActionTimingError(
    'Review “'+(row.task||row.department).slice(0,80)+'” ('+row.scheduledAt+'). Its date conflicts with the recurring service days. Nothing was saved.');
   return projected;
  });
  return {occurrenceDate:date,referenceDate,weeklyTimes};
 }
 const first=state?.calendarEvents.filter(event=>event.type==='ACTIVITY'&&event.activityStandardId===standard.id&&event.activityStandardVersion===standard.version&&!event.recurrenceOverride).map(event=>event.date).sort()[0];
 const firstScheduled=addDays(series.startDate,(series.weekday-dateAtNoon(series.startDate).getUTCDay()+7)%7);
 return {occurrenceDate:date,referenceDate:first||firstScheduled};
}
function occurrenceDeadline(value:string|undefined,dates?:OccurrenceDates){
 if(!value||!dates||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return value;
 if(!validDate(dates.referenceDate)||!validDate(dates.occurrenceDate))throw Error('Recurring action dates require a valid occurrence and reference date.');
 const offset=Math.round((dateAtNoon(value.slice(0,10)).getTime()-dateAtNoon(dates.referenceDate).getTime())/86400000);
 return `${addDays(dates.occurrenceDate,offset)}${value.slice(10)}`;
}
// A rescheduled single night may use a legacy checklist assembled from multiple
// weekly copies. Only collapse clearly dated event days and next-day follow-up.
// Keep the stricter series generator unchanged for ambiguous recurring edits.
export function standaloneActivityTiming(standard:StandardTemplateDefinition, date:string){
 const definition=standard.activityDefinition!;
 if(!validDate(date)||dateAtNoon(date).toISOString().slice(0,10)!==date)throw Error('Choose a valid activity date.');
 const source=definition.sourceEvent?.date;
 const anchors=source?[source]:[...duringDates(standard)].sort();
 if(anchors.length<2){
  if(!anchors.length && definition.departmentWork.some(row=>row.scheduledAt))
   throw new RecurringActionTimingError('Check the activity date in the Standard before publishing. No dated event action was found.');
  return {definition,dates:{occurrenceDate:date,referenceDate:anchors[0]||date}};
 }
 const ambiguous=()=>new RecurringActionTimingError('Check the conflicting action dates in the Activity Standard before publishing.');
 if(anchors.some(day=>dateAtNoon(day).getUTCDay()!==dateAtNoon(anchors[0]).getUTCDay()))throw ambiguous();
 const departmentWork=definition.departmentWork.map(row=>{
  if(!row.scheduledAt)return row;
  const day=row.scheduledAt.slice(0,10);
  const referenceDate=anchors.find(anchor=>day===anchor ||
   (day===addDays(anchor,1) && (row.stage==='after'||row.phase==='AFTER'||(row.phase==='DURING'&&definition.end<=definition.start&&row.scheduledAt!.slice(11)<=definition.end))));
  if(!referenceDate)throw ambiguous();
  return {...row,scheduledAt:occurrenceDeadline(row.scheduledAt,{occurrenceDate:date,referenceDate})};
 });
 return {definition:{...definition,departmentWork},dates:undefined};
}

export function recurringPlanFromStandard(eventId:string,standard:StandardTemplateDefinition,existing?:EventPlan,dates?:OccurrenceDates,event?:CalendarEvent,clock?:RecurrenceClock):EventPlan{
  const definition=standard.activityDefinition!;
  const oldWork=existing?.departmentWork||[];
  const departmentWork:EventDepartmentWork[]=definition.departmentWork.map((row,index)=>{const sourceActionId=eventActionKey(row),prior=oldWork.find(item=>eventActionKey(item)===sourceActionId)||oldWork.find(item=>!item.sourceActionId&&item.department===row.department&&item.task===row.task);const {observation:_observation,observedAt:_observedAt,observedBy:_observedBy,blockedReason:_blockedReason,...planning}=row;return{...planning,...(row.scheduledAt?{scheduledAt:dates?.weeklyTimes?.[index]??occurrenceDeadline(row.scheduledAt,dates)}:{}),id:prior?.id||`work-${eventId}-${index}-${safeId(row.task)}`,sourceActionId,status:prior?.status||"OPEN",...(prior?{observation:prior.observation,observedAt:prior.observedAt,observedBy:prior.observedBy,blockedReason:prior.blockedReason}:{})};});
  const actionIds=new Map(definition.departmentWork.flatMap((row,index)=>[[row.id,departmentWork[index].id],[eventActionKey(row),departmentWork[index].id]]));
  for(const row of departmentWork)if(row.dependencyIds)row.dependencyIds=row.dependencyIds.map(id=>actionIds.get(id)||id);
  // A blank manual editor row is not an approved target. Leave published source
  // and every existing plan untouched; do not manufacture a name or a zero.
  const measures=occurrenceMeasures(existing?definition:{...definition,successMeasures:definition.successMeasures?.filter(measure=>!((measure.metric||'manual')==='manual'&&!measure.name.trim()&&!measure.unit.trim()&&Object.entries(measure).every(([key,value])=>['id','metric','measurementScope'].includes(key)||value===undefined||value==='')))},existing);
  const plan:EventPlan={...(existing?.recreatedFrom?{recreatedFrom:existing.recreatedFrom}:{}),...(existing?.recreationReview?{recreationReview:existing.recreationReview}:{}),id:existing?.id||`plan-${eventId}`,eventId,status:"PUBLISHED",intention:definition.intention,guestPromise:definition.guestPromise,...guestAccessFields(definition),propertyExpression:definition.propertyExpression||"",experienceStandards:[...(definition.experienceStandards||[])],antiStandards:[...(definition.antiStandards||[])],decisionRules:[...(definition.decisionRules||[])],successMeasures:measures,dependencies:[...definition.dependencies],contingencies:[...definition.contingencies],contentCapture:[...definition.contentCapture],closeConditions:[...definition.closeConditions],notes:definition.notes,departmentWork,performance:{capacity:definition.capacity,ticketPrice:definition.ticketPrice,...(existing?.performance||{})},debrief:existing?.debrief,activityStandardId:standard.id,activityStandardVersion:standard.version};
  return event&&!eventStarted(event,clock||mexicoCityClock())?partyTerminals(event,plan,existing):plan;
}

/** Manual Apply and missing-row restore must use the same occurrence clock as generation. */
export function appliedActivityPlan(state:Pick<ToolsState,'calendarEvents'|'activityRecurrenceSeries'>,event:CalendarEvent,standard:StandardTemplateDefinition,existing?:EventPlan){
 const definition=standard.activityDefinition!;
 let dates:OccurrenceDates|undefined;
 if(event.recurrenceSeriesId){
  const series=state.activityRecurrenceSeries?.filter(row=>row.id===event.recurrenceSeriesId);
  if(series?.length!==1||series[0].activityKey!==definition.activityKey)
   throw new RecurringActionTimingError('The recurring Activity series could not be confirmed. Review the selected date before saving.');
  dates=recurringPlanDates(series[0],standard,event.date,state);
 }
 return recurringPlanFromStandard(event.id,standard,existing,dates,{...event,title:definition.title,start:definition.start});
}

export function recurringEventFromStandard(series:ActivityRecurrenceSeries,date:string,standard:StandardTemplateDefinition,existing?:CalendarEvent,people?:ToolsState["people"]):CalendarEvent{
  const definition=standard.activityDefinition!;
  return{...(existing||{}),id:existing?.id||occurrenceId(series.id,date),title:series.titleCorrected?series.title:definition.title,type:"ACTIVITY",date,start:definition.start,end:definition.end,location:definition.location,owner:currentOwnerLabel(definition.owner,people),status:"PUBLISHED",guestFacing:true,expectedAttendance:definition.expectedAttendance,promise:definition.guestPromise,activityStandardId:standard.id,activityStandardVersion:standard.version,recurrenceSeriesId:series.id,recurrenceDate:date,recurrenceOverride:false};
}

export function generateRecurringActivities(state:ToolsState,seriesId:string,clock=mexicoCityClock()):RecurrenceResult{
  const series=(state.activityRecurrenceSeries||[]).find(row=>row.id===seriesId);
  if(!series)throw new Error("Recurring Activity series was not found.");
  const invalid=recurrenceError(series);if(invalid)throw new Error(invalid);
  const standard=exactStandard(state,series);if(!standard)throw new Error("The pinned Activity Standard version is not published or no longer available.");
  assertNoDateOverlap(state,series,clock);
  const {dates,through}=weeklyDates(series,clock);
  const desired=new Set(dates),events=[...state.calendarEvents],plans=[...state.eventPlans];
  let created=0,updated=0,archived=0;
  for(let index=0;index<events.length;index++){
    const event=events[index];
    if(event.recurrenceSeriesId!==series.id||eventStarted(event,clock)||event.recurrenceOverride)continue;
    if(!desired.has(event.recurrenceDate||event.date)&&event.status!=="ARCHIVED"){events[index]={...event,status:"ARCHIVED",recurrenceArchived:true};archived++;}
  }
  for(const date of dates){
    const found=events.find(row=>row.recurrenceSeriesId===series.id&&(row.recurrenceDate||row.date)===date);
    if(found){if(found.status==="ARCHIVED"&&found.recurrenceArchived&&!found.recurrenceOverride&&!eventStarted(found,clock)){events[events.indexOf(found)]={...found,owner:currentOwnerLabel(found.owner,state.people),...(series.titleCorrected?{title:series.title}:{}),status:"PUBLISHED",recurrenceArchived:false};updated++;}continue;}
    const event=recurringEventFromStandard(series,date,standard,undefined,state.people);
    if(events.some(row=>row.id===event.id))throw new Error("Recurring occurrence identity conflicts with an existing calendar object. Nothing was saved.");
    events.push(event);plans.push(recurringPlanFromStandard(event.id,standard,undefined,recurringPlanDates(series,standard,event.date,state),event,clock));created++;
  }
  // Recover missing backing plans from each occurrence's own pinned version, including history.
  for(const event of events){
    if(event.recurrenceSeriesId!==series.id||event.status==="ARCHIVED"||event.recurrenceOverride||plans.some(row=>row.eventId===event.id))continue;
    const pinned=state.standards.find(row=>row.id===event.activityStandardId&&row.version===event.activityStandardVersion&&row.status==="PUBLISHED"&&row.activityDefinition?.activityKey===series.activityKey);
    if(!pinned)throw new Error("The occurrence's pinned Activity Standard is unavailable; its Event Plan cannot be recovered.");
    plans.push(recurringPlanFromStandard(event.id,pinned,undefined,recurringPlanDates(series,pinned,event.date,state),event,clock));updated++;
  }
  const nextSeries={...series,generatedThrough:through,updatedAt:clock.iso};
  return{state:{...state,calendarEvents:events,eventPlans:plans,activityRecurrenceSeries:(state.activityRecurrenceSeries||[]).map(row=>row.id===series.id?nextSeries:row)},created,updated,archived};
}

export function saveRecurringSeries(state:ToolsState,input:ActivityRecurrenceSeries,clock=mexicoCityClock()):RecurrenceResult{
  const invalid=recurrenceError(input);if(invalid)throw new Error(invalid);
  const exists=(state.activityRecurrenceSeries||[]).some(row=>row.id===input.id);
  const base={...state,activityRecurrenceSeries:exists?(state.activityRecurrenceSeries||[]).map(row=>row.id===input.id?{...input,updatedAt:clock.iso}:row):[...(state.activityRecurrenceSeries||[]),input]};
  return generateRecurringActivities(base,input.id,clock);
}

export function upgradeRecurringSeriesStandard(state:ToolsState,seriesId:string,targetStandardId:string,actor:string,clock=mexicoCityClock()):RecurrenceResult{
  const current=(state.activityRecurrenceSeries||[]).find(row=>row.id===seriesId);if(!current)throw new Error("Recurring Activity series was not found.");
  const target=state.standards.find(row=>row.id===targetStandardId&&row.status==="PUBLISHED"&&row.activityDefinition?.activityKey===current.activityKey);
  if(!target)throw new Error("The target must be a published version of the same Activity Standard.");
  if(target.version<=current.activityStandardVersion)throw new Error("Choose a newer published Activity Standard version.");
  const nextSeries:ActivityRecurrenceSeries={...current,activityStandardId:target.id,activityStandardVersion:target.version,previousActivityStandardId:current.activityStandardId,previousActivityStandardVersion:current.activityStandardVersion,lastStandardUpgradeAt:clock.iso,lastStandardUpgradeBy:actor,updatedAt:clock.iso,updatedBy:actor};
  let updated=0;
  const plans=[...state.eventPlans];
  const events=state.calendarEvents.map(event=>{
    if(event.recurrenceSeriesId!==seriesId||eventStarted(event,clock)||event.status==="ARCHIVED"||event.recurrenceOverride)return event;
    const next=recurringEventFromStandard(nextSeries,event.recurrenceDate||event.date,target,event,state.people);const planIndex=plans.findIndex(row=>row.eventId===event.id);const plan=recurringPlanFromStandard(event.id,target,planIndex>=0?plans[planIndex]:undefined,recurringPlanDates(nextSeries,target,event.date,state),next,clock);if(planIndex>=0)plans[planIndex]=plan;else plans.push(plan);updated++;return next;
  });
  const base={...state,calendarEvents:events,eventPlans:plans,activityRecurrenceSeries:(state.activityRecurrenceSeries||[]).map(row=>row.id===seriesId?nextSeries:row)};
  const generated=generateRecurringActivities(base,seriesId,clock);
  return{...generated,updated:generated.updated+updated};
}
