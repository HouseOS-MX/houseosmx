import type {CalendarEvent, StandardTemplateDefinition, ToolsState} from './tools';
import {recurringPlanFromStandard, standaloneActivityTiming} from './activity-recurrence';

export function checklistForActivity(event:CalendarEvent, standards:StandardTemplateDefinition[]){
 const matches=standards.filter(s=>s.id===event.activityStandardId && s.version===event.activityStandardVersion);
 const standard=matches[0];
 if(matches.length!==1 || standard.area!=='Activities' || standard.status!=='PUBLISHED' || !standard.activityDefinition)
  throw Error('The saved Activity Standard version is unavailable. Check the original Standard before publishing.');
 if(!standard.activityDefinition.departmentWork?.length)
  throw Error('The selected Activity Standard has no checklist. Add the actions before publishing.');
 const {definition,dates}=standaloneActivityTiming(standard,event.date);
 return recurringPlanFromStandard(event.id,{...standard,activityDefinition:definition},undefined,dates);
}

// Called after the scoped merge, before authorization and the single revision-checked save.
// Older Calendar clients send only a status change. Unrelated saves never repair past dates.
export function linkPublishedActivities(before:ToolsState, next:ToolsState):ToolsState{
 if(!Array.isArray(next?.calendarEvents)||!Array.isArray(before?.calendarEvents))return next;
 const prior=new Map(before.calendarEvents.map(e=>[e.id,e]));
 let plans=next.eventPlans;
 for(const event of next.calendarEvents){
  if(event?.type!=='ACTIVITY'||event.status!=='PUBLISHED'||event.recurrenceSeriesId||event.briefArchive)continue;
  const old=prior.get(event.id);
  if(old?.status==='PUBLISHED' && old.date===event.date)continue;
  if(!event.activityStandardId && !event.activityStandardVersion && !old?.activityStandardId)continue;
  if(old?.activityStandardId && (old.activityStandardId!==event.activityStandardId||old.activityStandardVersion!==event.activityStandardVersion)
    && !plans.some(plan=>plan.eventId===event.id))throw Error('The Activity Standard changed. Reload the calendar and try again.');
  if(plans.some(plan=>plan.eventId===event.id))continue;
  if(before.eventPlans.some(plan=>plan.eventId===event.id)||plans.some(plan=>plan.id==='plan-'+event.id))
   throw Error('An existing brief conflicts with this activity. Review its history before publishing.');
  plans=[...plans,checklistForActivity(event,before.standards)];
 }
 return plans===next.eventPlans?next:{...next,eventPlans:plans};
}
