import {isParty,partyTerminals} from './party-terminals';
import {mexicoCityClock} from './activity-clock';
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
 return recurringPlanFromStandard(event.id,{...standard,activityDefinition:definition},undefined,dates,event);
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
 // An existing brief may also be published or renamed from House Calendar.
 // Never modify an unrelated or already started occurrence on a background save.
 if(Array.isArray(plans)&&Array.isArray(before.eventPlans)){
  const current=new Map(next.calendarEvents.map(e=>[e.id,e]));
  const previous=new Map(before.eventPlans.map(p=>[p.eventId,p]));
  const clock=mexicoCityClock();
  for(const [index,plan] of plans.entries()){
   if(plan?.status!=='PUBLISHED')continue;
   const event=current.get(plan.eventId),old=prior.get(plan.eventId),oldPlan=previous.get(plan.eventId);
   if(!event||event.briefArchive||event.status!=='PUBLISHED'||!['EVENT','ACTIVITY'].includes(event.type)||!isParty(event.title))continue;
   if(old?.status==='PUBLISHED'&&old.title===event.title&&old.date===event.date&&old.start===event.start&&oldPlan?.status==='PUBLISHED')continue;
   if(event.date+'T'+event.start<=clock.date+'T'+clock.time)continue;
   const covered=partyTerminals(event,plan,oldPlan);
   if(covered===plan)continue;
   if(plans===next.eventPlans)plans=[...plans];
   plans[index]=covered;
  }
 }
 return plans===next.eventPlans?next:{...next,eventPlans:plans};
}
