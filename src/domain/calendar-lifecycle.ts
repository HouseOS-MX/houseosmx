import {eventLocalBounds} from './event-day-sheet';
import type {CalendarEvent,ToolStatus} from "@/domain/tools";

export type CalendarTimelineStatus="DRAFT"|"IN_REVIEW"|"PUBLISHED"|"ACTIVE"|"COMPLETED"|"CANCELLED";

const validTime=(value:string)=>/^\d{2}:\d{2}$/.test(value);
const mexicoParts=(now:Date)=>{
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(part=>part.type===type)?.value||"";
  return{date:`${get("year")}-${get("month")}-${get("day")}`,time:`${get("hour")}:${get("minute")}`};
};

export function calendarTimelineStatus(event:Pick<CalendarEvent,"status"|"date"|"endDate"|"start"|"end">,now=new Date()):CalendarTimelineStatus{
  if(event.status==="ARCHIVED")return"CANCELLED";
  if(event.status!=="PUBLISHED")return event.status as Exclude<ToolStatus,"ARCHIVED">;
  const current=mexicoParts(now),startDate=event.date,endDate=eventLocalBounds(event)?.end.slice(0,10)||event.endDate||event.date;
  if(current.date<startDate)return"PUBLISHED";
  if(current.date>endDate)return"COMPLETED";
  if(startDate!==endDate){
    if(current.date>startDate&&current.date<endDate)return"ACTIVE";
    if(current.date===startDate&&validTime(event.start)&&current.time<event.start)return"PUBLISHED";
    if(current.date===endDate&&validTime(event.end)&&current.time>=event.end)return"COMPLETED";
    return"ACTIVE";
  }
  if(current.date!==startDate)return current.date<startDate?"PUBLISHED":"COMPLETED";
  if(validTime(event.start)&&current.time<event.start)return"PUBLISHED";
  if(validTime(event.end)&&current.time>=event.end)return"COMPLETED";
  if(validTime(event.start)||validTime(event.end))return"ACTIVE";
  return"PUBLISHED";
}

export const calendarTimelineClass=(status:CalendarTimelineStatus)=>status==="ACTIVE"?"published":status==="COMPLETED"||status==="CANCELLED"?"archived":status.toLowerCase();
export const calendarCanCancel=(status:CalendarTimelineStatus)=>status==="DRAFT"||status==="IN_REVIEW"||status==="PUBLISHED"||status==="ACTIVE";
