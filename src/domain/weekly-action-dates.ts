import type {CalendarEvent,EventDepartmentWork as Work} from './tools';

const day=86400000;
export const shiftServiceDate=(date:string,n:number)=>new Date(Date.parse(date)+n*day).toISOString().slice(0,10);
const minute=/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/;
function valid(date:string){
 return /^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&shiftServiceDate(date,0)===date;
}

// Legacy checklists can contain multiple weeks of the same service night.
// Keep the wall time and resolve only dates attributable to one of those nights.
export function weeklyCopyTime(row:Work,anchors:readonly string[],date:string,start:string,end:string){
 const value=row.scheduledAt;
 if(!value||!minute.test(value))return;
 const at=value.slice(11),d=value.slice(0,10);
 if(!valid(d))return;
 let offset=0;
 if(anchors.includes(d)){
  if(row.phase==='AFTER'&&start>='12:00'&&at<'07:00')offset=1;
 }else if(row.phase==='AFTER'&&row.stage==='live'&&!row.daysBefore&&start>='12:00'&&
    end>start&&at>=end&&anchors.includes(shiftServiceDate(d,1))){
  // Older editors subtracted the midnight rollover a second time when a
  // next-morning reset was changed to a live close on the service evening.
  offset=0;
 }else if(row.stage==='after'||row.phase==='AFTER'||(row.phase==='DURING'&&end<=start&&at<=end)){
  if(!anchors.includes(shiftServiceDate(d,-1)))return;
  offset=1;
 }else if(row.phase==='BEFORE'||row.stage==='prep'){
  const matches=anchors.map(a=>(Date.parse(d)-Date.parse(a))/day)
   .filter(n=>n<0&&(row.daysBefore?n===-row.daysBefore:n>-7));
  if(matches.length!==1)return;
  offset=matches[0];
 }else return;
 return shiftServiceDate(date,offset)+'T'+at;
}

type Occurrence=Pick<CalendarEvent,'date'|'start'|'end'>&Partial<Pick<CalendarEvent,
 'type'|'id'|'recurrenceSeriesId'|'recurrenceDate'|'recurrenceOverride'>>;

export function isWeeklyOccurrence(event:Occurrence){
 return event.type==='ACTIVITY'&&event.id&&event.recurrenceSeriesId&&!event.recurrenceOverride&&
    event.recurrenceDate===event.date&&valid(event.date);
}

// Keep the editor and server on the same service-day rule, including midnight.
export function serviceDates(event:Pick<Occurrence,'start'|'end'>,work:Work[]){
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 const overnight=time.test(event.start)&&time.test(event.end)&&event.end<=event.start;
 const dates=new Set<string>();
 for(const a of work){
  if(a.executionRequired===false||a.phase!=='DURING'||a.stage==='after'||!a.scheduledAt)continue;
  const d=a.scheduledAt.slice(0,10);
  if(!minute.test(a.scheduledAt)||!valid(d))return;
  dates.add(overnight&&a.scheduledAt.slice(11)<=event.end?shiftServiceDate(d,-1):d);
 }
 return [...dates].sort();
}

export const sameWeekday=(anchors:string[])=>anchors.every(a=>(Date.parse(a)-Date.parse(anchors[0]))%(7*day)===0);

export function weeklyAnchors(event:Occurrence,work:Work[]){
 const anchors=serviceDates(event,work);
 if(anchors?.length&&sameWeekday(anchors))return anchors;
}

// Display and deadline calculation only. Keep original records for execution
// comparisons, evidence, revisions and the original-checklist history view.
export function occurrenceWork(event:Occurrence,work:Work[]){
 if(!isWeeklyOccurrence(event))return work;
 const generated=(a:Work)=>a.sourceActionId&&a.id?.startsWith('work-'+event.id+'-')&&a.executionRequired!==false;
 const anchors=weeklyAnchors(event,work.filter(generated));
 // An already dated plan can have real week-ahead preparation. Never fold it
 // back onto the event just because its weekday matches a template.
 if(!anchors||anchors.length===1&&anchors[0]===event.date)return work;
 return work.map(row=>{
  if(!generated(row))return row;
  const scheduledAt=weeklyCopyTime(row,anchors,event.date,event.start,event.end);
  return scheduledAt&&scheduledAt!==row.scheduledAt?{...row,scheduledAt}:row;
 });
}
