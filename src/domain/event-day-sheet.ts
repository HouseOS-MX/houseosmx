import {occurrenceWork} from '@/domain/weekly-action-dates';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from './tools';

export const EVENT_TIME_ZONE='America/Mexico_City';
export type DaySheetState='COMPLETED'|'BLOCKED'|'OVERDUE'|'NOW'|'UPCOMING'|'UNSCHEDULED';
export interface DaySheetRow{
 action:EventDepartmentWork;
 scheduledAt?:string;
 dependencies:EventDepartmentWork[];
 unresolvedDependencies:EventDepartmentWork[];
 presentationState:DaySheetState;
}
export interface DaySheetModel{
 nowLocal:string;
 rows:DaySheetRow[];
 unscheduled:DaySheetRow[];
 now:DaySheetRow[];
 next:DaySheetRow[];
}

const scheduledPattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const parts=(date:Date)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:EVENT_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
export function mexicoCityMinute(date=new Date()){
 const value=parts(date);
 return `${value.year}-${value.month}-${value.day}T${value.hour}:${value.minute}`;
}
const nextDate=(date:string)=>{const parsed=new Date(`${date}T12:00:00Z`);if(Number.isNaN(parsed.getTime()))return date;parsed.setUTCDate(parsed.getUTCDate()+1);return parsed.toISOString().slice(0,10)};
export function eventLocalBounds(event:Pick<CalendarEvent,'date'|'start'|'end'|'endDate'>){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(event.date)||!/^\d{2}:\d{2}$/.test(event.start)||!/^\d{2}:\d{2}$/.test(event.end))return null;
 const start=`${event.date}T${event.start}`,endDate=event.endDate&&event.endDate>event.date?event.endDate:event.end<=event.start?nextDate(event.date):event.date;
 return{start,end:`${endDate}T${event.end}`};
}
// Event Command uses local wall time. Keep the approved brief, original
// timestamps and action IDs intact, including older spelling variants.
type DaySheetEvent=Pick<CalendarEvent,'date'|'start'|'end'|'endDate'|'recurrenceSeriesId'|'recurrenceDate'>;
function commandTime(row:EventDepartmentWork,event:DaySheetEvent){
 const {date}=event;
 if(date<'2026-12-20'||!row.scheduledAt?.endsWith('T23:00')||!scheduledPattern.test(row.scheduledAt))return row;
 // A recurring brief can carry its template's calendar date in an open action.
 if(row.scheduledAt!==date+'T23:00'&&
  (row.status!=='OPEN'||!event.recurrenceSeriesId||event.recurrenceDate!==date))return row;
 const announcement=row.department==='Activities'&&row.phase==='AFTER'&&
  /\b(?:last round|last d?rink call)\b/i.test(row.task)&&/after[- ]party/i.test(row.task);
 const barCall=row.department==='Bar'&&['DURING','AFTER'].includes(row.phase||'')&&
  /^last call (?:is )?announced\b/i.test(row.task)&&/service stopped at agreed time/i.test(row.task);
 return announcement||barCall?{...row,scheduledAt:date+'T23:40'}:row;
}
export function buildEventDaySheet(event:DaySheetEvent,plan:Pick<EventPlan,'departmentWork'>,clock=new Date()):DaySheetModel{
 const actions=occurrenceWork(event,plan.departmentWork||[]).filter(row=>row.executionRequired!==false).map(row=>commandTime(row,event)),byId=new Map(actions.map(row=>[row.id,row])),nowLocal=mexicoCityMinute(clock),bounds=eventLocalBounds(event);
 const scheduled=actions.filter(row=>Boolean(row.scheduledAt&&scheduledPattern.test(row.scheduledAt))).sort((a,b)=>a.scheduledAt!.localeCompare(b.scheduledAt!)||a.id.localeCompare(b.id));
 const unfinishedDue=scheduled.filter(row=>row.status==='OPEN'&&!(row.dependencyIds||[]).some(id=>byId.get(id)?.status!=='DONE')&&row.scheduledAt!<=nowLocal);
 const activeTime=unfinishedDue.length&&(!bounds||nowLocal<=bounds.end||unfinishedDue.at(-1)?.scheduledAt===nowLocal)?unfinishedDue[unfinishedDue.length-1].scheduledAt:undefined;
 const toRow=(action:EventDepartmentWork):DaySheetRow=>{
  const dependencies=(action.dependencyIds||[]).map(id=>byId.get(id)).filter((row):row is EventDepartmentWork=>Boolean(row));
  const unresolvedDependencies=(action.dependencyIds||[]).map(id=>byId.get(id)).filter((row):row is EventDepartmentWork=>Boolean(row&&row.status!=='DONE'));
  let presentationState:DaySheetState;
  if(action.status==='DONE')presentationState='COMPLETED';
  else if(action.status==='BLOCKED'||unresolvedDependencies.length) presentationState='BLOCKED';
  else if(!action.scheduledAt||!scheduledPattern.test(action.scheduledAt))presentationState='UNSCHEDULED';
  else if(action.scheduledAt>nowLocal)presentationState='UPCOMING';
  else if(activeTime===action.scheduledAt)presentationState='NOW';
  else presentationState='OVERDUE';
  return{action,scheduledAt:scheduledPattern.test(action.scheduledAt||'')?action.scheduledAt:undefined,dependencies,unresolvedDependencies,presentationState};
 };
 const rows=scheduled.map(toRow),unscheduled=actions.filter(row=>!row.scheduledAt||!scheduledPattern.test(row.scheduledAt)).map(toRow);
 const nextTime=rows.find(row=>row.scheduledAt!>nowLocal&&row.presentationState!=='COMPLETED')?.scheduledAt;
 return{nowLocal,rows,unscheduled,now:rows.filter(row=>row.presentationState==='NOW'),next:nextTime?rows.filter(row=>row.scheduledAt===nextTime&&row.presentationState!=='COMPLETED'):[]};
}
