"use client";
import {useState} from 'react';
import type {CalendarEvent,ScheduleAssignment,ToolsState} from '@/domain/tools';
import {scheduleActivitiesForDate} from '@/domain/schedule-activities';
import {canonicalScheduleAssignment,scheduleTimeLabel,validateScheduleCandidate,weekStartForDate,scheduleDuration} from '@/domain/schedule-roster';
type Props={state:ToolsState;date:string;contextAvailable:boolean;canAssign:boolean;canCreate:boolean;canRemove:boolean;writable:boolean;onAssign:(event:CalendarEvent|null,row:ScheduleAssignment|undefined,personId:string)=>Promise<boolean|undefined>;onRemove:(row:ScheduleAssignment)=>Promise<boolean|undefined>};
export function ScheduleActivitiesCell({state,date,contextAvailable,canAssign,canCreate,canRemove,writable,onAssign,onRemove}:Props){
 const [editing,setEditing]=useState<{key:string;rowId?:string}|null>(null),items=scheduleActivitiesForDate(state,date);
 return <td data-department="Activities" data-responsibility="Activities">{items.length?items.map(item=>{
  const row=item.assignments.find(r=>r.id===editing?.rowId),event=item.event,title=event?.title??`Saved responsibility · ${item.assignments[0].position}`;
  const times=event??item.assignments[0],validTimes=scheduleDuration(times)!==null;
  return <div key={item.key} className="schedule-activity-item"><b>{title}</b><small>{event?`Calendar · ${event.start}–${event.end}`:'Dated Calendar link unavailable · saved shift retained'}</small>
   {item.assignments.map(r=><button className="responsibility-person" key={r.id} aria-label={`Change ${r.person} ${title} ${date}`} disabled={!writable||!canAssign&&!canRemove} onClick={()=>setEditing({key:item.key,rowId:r.id})}><b>{r.person}</b><span>{scheduleTimeLabel(r)}</span></button>)}
   {event&&!item.assignments.length&&<button className="responsibility-open" aria-label={`Assign ${title} ${date}`} disabled={!writable||!canCreate||!validTimes} onClick={()=>setEditing({key:item.key})}>OPEN</button>}
   {!validTimes&&<small>Exact Activity times are unavailable; assignment requires valid Calendar times.</small>}
   {editing?.key===item.key&&<div className="responsibility-cell-editor"><label>{row?'Replace person':'Choose person'}<select aria-label={`${title} ${date} person`} value={row?.personId??''} disabled={!writable||!canAssign} onChange={async e=>{if(await onAssign(event,row,e.target.value))setEditing(null);}}><option value="" disabled>Choose real person</option>{state.people.map(person=>{const candidate=canonicalScheduleAssignment({...row,id:row?.id??'NEW',date,function:'Activities' as const,position:row?.position??title,person:person.name,personId:person.id,start:row?.start??times.start,end:row?.end??times.end,location:'Apapacho',status:row?.status??'DRAFT' as const});const reason=!person.active?'Inactive':!person.functions.includes('Activities')?'Requires Activities function':validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(date),candidate)[0]?.message;return <option key={person.id} value={person.id} disabled={!!reason}>{person.name}{reason?' · '+reason:''}</option>})}</select></label>{row&&canRemove&&<button className="btn danger" disabled={!writable} onClick={async()=>{if(await onRemove(row))setEditing(null);}}>Remove person</button>}<button className="btn" onClick={()=>setEditing(null)}>Close</button></div>}
  </div>;
 }):<span className="responsibility-unscheduled">{contextAvailable?'No Activity scheduled':'Activity context unavailable'}</span>}</td>;
}
