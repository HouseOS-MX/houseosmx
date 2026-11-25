import type {CalendarEvent,ScheduleAssignment,ToolsState} from './tools';
import {mexicoCityClock} from './activity-recurrence';
import {scheduleDuration} from './schedule-roster';
export type ActivityTimeCorrection={eventId:string;expectedRevision:number;start:string;end:string;personId:string;notStartedConfirmed?:boolean};
export const activityTimeCorrectionAvailable=(event:CalendarEvent,now=new Date())=>event.type==='ACTIVITY'&&event.status==='PUBLISHED'&&!event.briefArchive&&event.date>=mexicoCityClock(now).date&&scheduleDuration(event)===null;
/** Exact dated context only. Unlinked saved responsibilities stay visible without inventing an Activity. */
export function scheduleActivitiesForDate(state:Pick<ToolsState,'calendarEvents'|'scheduleAssignments'>,date:string){
 const events=state.calendarEvents.filter(e=>e.type==='ACTIVITY'&&e.date===date&&e.status!=='ARCHIVED'&&!e.briefArchive),rows=state.scheduleAssignments.filter(r=>r.function==='Activities'&&r.date===date);
 const linked=new Set<string>();
 const items=events.map(event=>{const assignments=rows.filter(row=>row.activityId===event.id||!row.activityId&&row.position===event.title&&events.filter(e=>e.title===row.position).length===1);assignments.forEach(row=>linked.add(row.id));return {key:event.id,event,assignments};});
 return [...items,...rows.filter(row=>!linked.has(row.id)).map(row=>({key:row.id,event:null as CalendarEvent|null,assignments:[row]}))];
}
export function activityScheduleAssignment(event:CalendarEvent,personId:string,state:Pick<ToolsState,'people'>,hours:Pick<ScheduleAssignment,'start'|'end'>=event):Omit<ScheduleAssignment,'id'>{
 const person=state.people.find(p=>p.id===personId&&p.active&&p.functions.includes('Activities'));if(!person)throw Error('Select an active eligible Activities Person.');
 if(scheduleDuration(event)===null||scheduleDuration(hours)===null)throw Error('Valid Calendar context and staff hours are required.');
 return {date:event.date,function:'Activities',position:event.title,person:person.name,personId:person.id,start:hours.start,end:hours.end,location:'Apapacho',activityId:event.id,status:'DRAFT'};
}
