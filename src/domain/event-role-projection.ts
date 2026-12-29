import {eventOwnerRole,type EventRole,type EventRoleMatch,type EventRoleSchedule} from '@/domain/event-role-schedule';
import {addScheduleDays,scheduleInterval,weekStartForDate} from '@/domain/schedule-roster';
import {buildEventDaySheet} from '@/domain/event-day-sheet';
import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';

type Source=Pick<ToolsState,'calendarEvents'|'people'|'scheduleAssignments'|'schedulePublications'>;
type Span={start:number;end:number};
const overlaps=(a:Span,b:Span)=>a.start<b.end&&a.end>b.start;

// Both the schedule and Day Sheet use Mexico City wall-clock minutes. The
// UTC suffix is only a calendar arithmetic convention shared by scheduleInterval.
function minute(at:string):Span|undefined{
 if(!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(at))return;
 const value=new Date(at+':00Z');
 if(!Number.isFinite(value.getTime())||value.toISOString().slice(0,16)!==at)return;
 const start=value.getTime()/60000;
 return {start,end:start+1};
}

/** Project the already-authorized Tools snapshot so the roster, plan and
 * schedule all have the same revision. Only names for relevant work leave
 * the server. No schedule identity confers Event Lead access. */
export function readEventRoleSchedule(event:CalendarEvent,plan:EventPlan|undefined,state:Source):EventRoleSchedule{
 const sheet=plan?.eventId===event.id?buildEventDaySheet(event,plan):undefined;
 const actions=sheet?[...sheet.rows,...sheet.unscheduled]:[];
 // Only these dates and shifts crossing midnight into them are relevant.
 const dates=new Set([event.date,...actions.flatMap(a=>a.scheduledAt?[a.scheduledAt.slice(0,10)]:[])]);
 for(const day of [...dates])if(minute(day+'T00:00'))dates.add(addScheduleDays(day,-1));
 const available=Array.isArray(state.scheduleAssignments)&&Array.isArray(state.people);
 const shifts=available?state.scheduleAssignments.flatMap(row=>{
  if(row.status!=='PUBLISHED'||!dates.has(row.date))return [];
  const week=weekStartForDate(row.date),publication=state.schedulePublications?.[week];
  // Legacy weeks may only carry published flags on individual shifts.
  if(publication&&(publication.weekStart!==week||publication.status!=='PUBLISHED'))return [];
  const range=scheduleInterval(row);
  return range?[{row,range}]:[];
 }):[];
 function names(role:EventRole,ids:(string|undefined)[]):EventRoleMatch{
  if(!Array.isArray(state.people))return {role,state:'unavailable'};
  const candidates:string[]=[];
  for(const id of new Set(ids)){
   const people=state.people.filter(p=>p.id===id);
   if(!id||people.length!==1||!people[0].active||!people[0].name?.trim())return {role,state:'unavailable'};
   candidates.push(people[0].name.trim());
  }
  if(!candidates.length)return {role,state:'unfilled'};
  if(candidates.length>1)return {role,state:'ambiguous',candidates:candidates.sort()};
  return {role,state:'assigned',name:candidates[0]};
 }
 const start=minute(event.date+'T'+event.start);
 function lead():EventRoleMatch{
  const role='Event Lead';
  if(event.eventLeadPersonId)return names(role,[event.eventLeadPersonId]);
  if(!available)return {role,state:'unavailable'};
  if(!start)return {role,state:'unfilled'};
  const rows=shifts.filter(({row})=>row.function==='Activities');
  // A dated host may deliberately arrive after doors open. Prefer an exact
  // occurrence link, then the Schedule's unique legacy title association.
  const interval=scheduleInterval({date:event.date,start:event.start,end:event.end})??start;
  const linked=rows.filter(({row})=>row.activityId===event.id&&row.date===event.date);
  const titled=rows.filter(({row})=>!row.activityId&&row.date===event.date&&row.position===event.title);
  if(!linked.length&&titled.length&&state.calendarEvents.filter(e=>e.date===event.date&&e.title===event.title&&
    ['ACTIVITY','EVENT'].includes(e.type)&&e.status!=='ARCHIVED'&&!e.briefArchive&&!e.recurrenceArchived).length!==1)return {role,state:'unavailable'};
  const specific=linked.length?linked:titled;
  if(specific.length)return names(role,specific.filter(s=>overlaps(s.range,interval)).map(s=>s.row.personId));
  const generic=rows.filter(({row,range})=>!row.activityId&&overlaps(range,start)&&
   /^(?:(?:activity|activities|event) (?:lead|host|staffing|shift)|activities|host|shift)$/i.test(row.position?.trim()));
  return names(role,generic.map(s=>s.row.personId));
 }
 const matches:EventRoleSchedule['matches']=[lead()];
 function add(owner:string|undefined,when:Span|undefined,actionId?:string){
  const role=eventOwnerRole(owner);
  if(!role||role==='Event Lead'||matches.some(m=>m.role===role&&m.actionId===actionId))return;
  const assigned:EventRoleMatch=available&&when?names(role,shifts.filter(s=>s.row.function===role&&overlaps(s.range,when)).map(s=>s.row.personId)):
   {role,state:available?'unfilled':'unavailable'};
  matches.push({...assigned,actionId});
 }
 add(event.owner,start);
 for(const {action,scheduledAt} of actions){
  const missingTime=!!action.scheduledAt||Number(action.daysBefore)>0;
  const at=scheduledAt?minute(scheduledAt):missingTime?undefined:start;
  add(action.owner,at,action.id);
  add(action.workstreamOwner,at,action.id);
 }
 return {matches};
}
