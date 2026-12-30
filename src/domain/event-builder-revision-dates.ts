import type {ActivityStandardDefinition,CalendarEvent,EventPlan,StandardTemplateDefinition} from './tools';
import {eventActionKey} from './event-action-readiness';
import {shiftDay,validDay} from './event-board';
import {isWeeklyOccurrence,serviceDates,sameWeekday,weeklyCopyTime} from './weekly-action-dates';
import {datedRevision,type RevisionHistory} from './weekly-revision-history';

// Freeze each action's offset against the saved revision, never an edited phase.
// Display the selected night, but keep draft, recovery and writes in template time.
export function revisionDates(event?:CalendarEvent,definition?:ActivityStandardDefinition,history?:RevisionHistory,standard?:StandardTemplateDefinition){
 if(!event||!isWeeklyOccurrence(event)||!definition)return;
 const source=definition.sourceEvent?.date,rows=definition.departmentWork||[];
 const anchors=source?undefined:serviceDates(event,rows);
 if(anchors&&!sameWeekday(anchors)&&!datedRevision(anchors,rows,event.recurrenceSeriesId,history,standard))return;
 // New and previously untimed actions use the same reference as recurringPlanDates.
 const reference=source||anchors?.[0];
 if(!reference||!validDay(reference)||new Set(rows.map(r=>r.id)).size!==rows.length)return;
 const delta=(to:string,from:string)=>(Date.parse(to)-Date.parse(from))/86400000;
 const fallback=delta(event.date,reference);
 const offsets=new Map<string,number>();
 const rollovers=new Map<string,{original:string;shown:string;editDays:number}>();
 for(const row of rows){
  if(offsets.has(eventActionKey(row)))return;
  const at=row.scheduledAt;
  const view=anchors&&weeklyCopyTime(row,anchors,event.date,event.start,event.end);
  const key=eventActionKey(row);
  // With just one service date, generation preserves the exact day offset
  // even for an outlying preparation row. Edits must use its inverse too.
  offsets.set(key,at&&view?delta(view.slice(0,10),at.slice(0,10)):at&&anchors&&anchors.length>1?0:fallback);
  // Legacy midnight rows are stored on the service date but shown tomorrow.
  // An edited timestamp must use the service week's offset, without that extra day.
  if(at&&view&&row.phase==='AFTER'&&anchors){
   const day=at.slice(0,10);
   const anchor=anchors.includes(day)?day:anchors.find(a=>a===shiftDay(day,1));
   if(anchor&&(anchor!==day||view.slice(0,10)!==event.date))
    rollovers.set(key,{original:at,shown:view,editDays:delta(event.date,anchor)});
  }
 }
 const move=(plan:EventPlan,direction:number):EventPlan=>({...plan,departmentWork:plan.departmentWork?.map(row=>{
  const key=eventActionKey(row),at=row.scheduledAt,rollover=rollovers.get(key);
  const changed=rollover&&at!==(direction===1?rollover.original:rollover.shown);
  const days=changed?rollover.editDays:offsets.get(key)??fallback;
  if(!days||!at||!validDay(at.slice(0,10)))return row;
  return {...row,scheduledAt:shiftDay(at.slice(0,10),direction*days)+at.slice(10)};
 })});
 return {display:(plan:EventPlan)=>move(plan,1),restore:(plan:EventPlan)=>move(plan,-1)};
}
