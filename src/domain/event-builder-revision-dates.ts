import type {ActivityStandardDefinition,CalendarEvent,EventPlan} from './tools';
import {eventActionKey} from './event-action-readiness';
import {shiftDay,validDay} from './event-board';
import {isWeeklyOccurrence,weeklyAnchors,weeklyCopyTime} from './weekly-action-dates';

// Freeze each action's offset against the saved revision, never an edited phase.
// Display the selected night, but keep draft, recovery and writes in template time.
export function revisionDates(event?:CalendarEvent,definition?:ActivityStandardDefinition){
 if(!event||!isWeeklyOccurrence(event)||!definition)return;
 const source=definition.sourceEvent?.date,rows=definition.departmentWork||[];
 const anchors=source?undefined:weeklyAnchors(event,rows.filter(row=>row.executionRequired!==false));
 // New and previously untimed actions use the same reference as recurringPlanDates.
 const reference=source||anchors?.[0];
 if(!reference||!validDay(reference)||new Set(rows.map(r=>r.id)).size!==rows.length)return;
 const delta=(to:string,from:string)=>(Date.parse(to)-Date.parse(from))/86400000;
 const fallback=delta(event.date,reference);
 const offsets=new Map<string,number>();
 for(const row of rows){
  if(offsets.has(eventActionKey(row)))return;
  const at=row.scheduledAt;
  const view=anchors&&weeklyCopyTime(row,anchors,event.date,event.start,event.end);
  offsets.set(eventActionKey(row),source||!at?fallback:view?delta(view.slice(0,10),at.slice(0,10)):0);
 }
 const move=(plan:EventPlan,direction:number):EventPlan=>({...plan,departmentWork:plan.departmentWork?.map(row=>{
  const days=offsets.get(eventActionKey(row))??fallback,at=row.scheduledAt;
  if(!days||!at||!validDay(at.slice(0,10)))return row;
  return {...row,scheduledAt:shiftDay(at.slice(0,10),direction*days)+at.slice(10)};
 })});
 return {display:(plan:EventPlan)=>move(plan,1),restore:(plan:EventPlan)=>move(plan,-1)};
}
