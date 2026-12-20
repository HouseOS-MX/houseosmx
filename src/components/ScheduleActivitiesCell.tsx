"use client";
import {mexicoCityClock} from '@/domain/activity-recurrence';
import {useRef,useState} from 'react';
import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {SchedulePersonSelect} from './SchedulePersonSelect';
import type {CalendarEvent,ScheduleAssignment,ToolsState} from '@/domain/tools';
import {activityTimeCorrectionAvailable,scheduleActivitiesForDate} from '@/domain/schedule-activities';
import {canonicalScheduleAssignment,scheduleTimeLabel,validateScheduleCandidate,weekStartForDate,scheduleDuration} from '@/domain/schedule-roster';
type Props={hiddenPosts?:ReadonlySet<string>;state:ToolsState;date:string;contextAvailable:boolean;canAssign:boolean;canCreate:boolean;canRemove:boolean;canCorrectTime?:boolean;revision?:number;writable:boolean;onCorrectTime?:(event:CalendarEvent,start:string,end:string,personId:string,expectedRevision:number,notStartedConfirmed?:boolean)=>Promise<boolean|undefined>;onAssign:(event:CalendarEvent|null,row:ScheduleAssignment|undefined,personId:string,hours?:Pick<ScheduleAssignment,'start'|'end'>)=>Promise<boolean|undefined>;onRemove:(row:ScheduleAssignment)=>Promise<boolean|undefined>};
export function ScheduleActivitiesCell({state,hiddenPosts,date,contextAvailable,canAssign,canCreate,canRemove,canCorrectTime,revision,writable,onCorrectTime,onAssign,onRemove}:Props){
 const recovery=useStaffDraft('schedule-activities:'+date);
 const [editing,setEditing]=useState<{key:string;rowId?:string}|null>(null),items=scheduleActivitiesForDate(hiddenPosts?.size?
   {...state,scheduleAssignments:state.scheduleAssignments.filter(row=>!row.templateSlotId||!hiddenPosts.has(row.templateSlotId))}:state,date);
 const [correction,setCorrection]=staffDraftField<{key:string;start:string;end:string;personId:string;expectedRevision:number}|null>(recovery,'time',null),[error,setError]=useState('');
 const [confirmedEvent,setConfirmedEvent]=useState('');
 const [staffDraft,setStaffDraft]=staffDraftField<{key:string;personId:string;start:string;end:string}|null>(recovery,'assignment',null),[staffBusy,setStaffBusy]=useState(false),staffSaving=useRef(false);
 return <td data-department="Activities" data-responsibility="Activities">{items.length?items.map(item=>{
  const row=item.assignments.find(r=>r.id===editing?.rowId),event=item.event,title=event?.title??`Saved responsibility · ${item.assignments[0].position}`;
  const sameDay=event?.date===mexicoCityClock().date;
  const times=event??item.assignments[0],validTimes=scheduleDuration(times)!==null;
  return <div key={item.key} className="schedule-activity-item"><b>{title}</b><small>{event?`Calendar · ${event.start}–${event.end}`:'Dated Calendar link unavailable · saved shift retained'}</small>
   {item.assignments.map(r=><button className="responsibility-person" key={r.id} aria-label={`Change ${r.person} ${title} ${date}`} disabled={!writable||!canAssign&&!canRemove} onClick={()=>setEditing({key:item.key,rowId:r.id})}><b>{r.person}</b><span>{scheduleTimeLabel(r)}</span></button>)}
   {event&&validTimes&&!item.assignments.length&&staffDraft?.key!==item.key&&<button className="responsibility-open" aria-label={`Assign ${title} ${date}`} disabled={!writable||!canCreate||!canAssign||staffBusy} onClick={()=>{setEditing(null);setCorrection(null);setError('');setStaffDraft({key:item.key,personId:'',start:event.start,end:event.end});}}>+ Add shift</button>}
   {event&&!item.assignments.length&&staffDraft?.key===item.key&&<form className="responsibility-cell-editor" aria-label={`${title} ${date} staff shift`} onSubmit={async e=>{
    e.preventDefault();if(staffSaving.current)return;setError('');
    if(!writable||!canCreate||!canAssign||!staffDraft.personId||scheduleDuration(staffDraft)===null){setError('Choose an eligible Person and valid, unequal staff start/end times.');return;}
    const person=state.people.find(person=>person.id===staffDraft.personId&&person.active);
    const candidate=person&&canonicalScheduleAssignment({id:'NEW',date,function:'Activities' as const,position:title,person:person.name,personId:person.id,start:staffDraft.start,end:staffDraft.end,location:'Apapacho',status:'DRAFT' as const});
    const invalid=candidate?validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(date),candidate):[];
    if(!person||invalid.length){setError(invalid[0]?.message||'Choose an active person.');return;}
    staffSaving.current=true;setStaffBusy(true);
    try{if(await onAssign(event,undefined,person.id,{start:staffDraft.start,end:staffDraft.end})===true)setStaffDraft(null);else setError('Shift save is not confirmed. Keep these fields and check saved schedule before trying another save.');}
    catch(failure){setError(failure instanceof Error?failure.message:'Shift save is not confirmed. Refresh before retrying.');}
    finally{staffSaving.current=false;setStaffBusy(false);}
   }}>
    <small>Staff hours · Calendar unchanged. An earlier end time ends the next day.</small>
    <label>Staff start<input type="time" required aria-label={`${title} ${date} staff start`} disabled={!writable||staffBusy} value={staffDraft.start} onChange={e=>setStaffDraft({...staffDraft,start:e.target.value})}/></label>
    <label>Staff end<input type="time" required aria-label={`${title} ${date} staff end`} disabled={!writable||staffBusy} value={staffDraft.end} onChange={e=>setStaffDraft({...staffDraft,end:e.target.value})}/></label>
    <SchedulePersonSelect people={state.people} label="Choose person" ariaLabel={`${title} ${date} staff person`} value={staffDraft.personId} disabled={!writable||!canAssign||staffBusy} onChange={personId=>setStaffDraft({...staffDraft,personId})} reasonFor={person=>scheduleDuration(staffDraft)===null?'Enter valid staff hours first':validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(date),canonicalScheduleAssignment({id:'NEW',date,function:'Activities',position:title,person:person.name,personId:person.id,start:staffDraft.start,end:staffDraft.end,location:'Apapacho',status:'DRAFT'}))[0]?.message}/>
    {(error||recovery.error)&&<p role="alert">{error||recovery.error}</p>}
    <button className="btn" type="submit" disabled={!writable||!canCreate||!canAssign||staffBusy||!staffDraft.personId||scheduleDuration(staffDraft)===null}>{staffBusy?'Saving…':'Save shift'}</button><button className="btn" type="button" disabled={staffBusy} onClick={()=>setStaffDraft(null)}>Cancel</button>
   </form>}
   {!validTimes&&<small>Exact Activity times are unavailable. {canCorrectTime?"Set the time and person together for this Calendar date.":"Ask a Calendar manager to confirm the times."}</small>}
   {event&&activityTimeCorrectionAvailable(event)&&canCorrectTime&&revision&&onCorrectTime&&item.assignments.length<=1&&(item.assignments.length>0||canCreate)&&correction?.key!==item.key&&<button className={!validTimes&&!item.assignments.length?"responsibility-open":"btn"} disabled={!writable} aria-label={`Edit Activity Time ${title} ${date}`} onClick={()=>{setEditing(null);setError('');setConfirmedEvent('');setCorrection({key:item.key,expectedRevision:revision,start:/^\d{2}:\d{2}$/.test(event.start)?event.start:'',end:!(event.end==='00:00'&&!validTimes)&&/^\d{2}:\d{2}$/.test(event.end)?event.end:'',personId:item.assignments[0]?.personId??''});}}>{!validTimes&&!item.assignments.length?"+ Add shift · set time & person":"Edit Activity Time"}</button>}
   {event&&correction?.key===item.key&&<form className="responsibility-cell-editor" aria-label={`${title} ${date} time and person`} onSubmit={async e=>{e.preventDefault();setError('');if(scheduleDuration(correction)===null||!correction.personId||sameDay&&confirmedEvent!==item.key){setError('Choose valid, unequal start/end times, an eligible Person and confirm unstarted status when required.');return;}try{if(await onCorrectTime?.(event,correction.start,correction.end,correction.personId,correction.expectedRevision,confirmedEvent===item.key))setCorrection(null);}catch(failure){setError(failure instanceof Error?failure.message:'Not saved. Refresh and review.');}}}>
    <small>Updates Calendar and Schedule. Only {date} changes. Other occurrences stay unchanged. An earlier end time ends the next day.</small>
    <label>Start<input type="time" required aria-label={`${title} ${date} start`} disabled={!writable} value={correction.start} onChange={e=>setCorrection({...correction,start:e.target.value})}/></label>
    <label>End<input type="time" required aria-label={`${title} ${date} end`} disabled={!writable} value={correction.end} onChange={e=>setCorrection({...correction,end:e.target.value})}/></label>
    <SchedulePersonSelect people={state.people} label="Responsible person" ariaLabel={`${title} ${date} responsible person`} value={correction.personId} disabled={!writable} onChange={personId=>setCorrection({...correction,personId})} reasonFor={person=>{const candidate=canonicalScheduleAssignment({...item.assignments[0],id:item.assignments[0]?.id??'NEW',date,function:'Activities' as const,position: title,person:person.name,personId:person.id,start:correction.start,end:correction.end,location:'Apapacho',status:item.assignments[0]?.status??'DRAFT' as const});return scheduleDuration(correction)===null?'Enter valid Activity times first':validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(date),candidate)[0]?.message;}}/>
    {sameDay&&<label><input type="checkbox" required aria-label={`${title} ${date} not started confirmation`} disabled={!writable} checked={confirmedEvent===item.key} onChange={e=>setConfirmedEvent(e.target.checked?item.key:'')}/>I confirm this Activity has not started. Saved execution or Results still block a correction.</label>}
    {(error||recovery.error)&&<p role="alert">{error||recovery.error}</p>}
    <button className="btn" type="submit" disabled={!writable||!correction.personId||scheduleDuration(correction)===null||sameDay&&confirmedEvent!==item.key}>Save Activity Time & Person</button><button className="btn" type="button" disabled={!writable} onClick={()=>setCorrection(null)}>Cancel</button>
   </form>}
   {editing?.key===item.key&&<div className="responsibility-cell-editor"><SchedulePersonSelect people={state.people} label={row?'Replace person':'Choose person'} ariaLabel={`${title} ${date} person`} value={row?.personId??''} currentName={row?.person} disabled={!writable||!canAssign} onChange={async personId=>{if(await onAssign(event,row,personId))setEditing(null);}} reasonFor={person=>{const candidate=canonicalScheduleAssignment({...row,id:row?.id??'NEW',date,function:'Activities' as const,position:row?.position??title,person:person.name,personId:person.id,start:row?.start??times.start,end:row?.end??times.end,location:'Apapacho',status:row?.status??'DRAFT' as const});return validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(date),candidate)[0]?.message;}}/>{row&&canRemove&&<button className="btn danger" disabled={!writable} onClick={async()=>{if(await onRemove(row))setEditing(null);}}>Remove person</button>}<button className="btn" onClick={()=>setEditing(null)}>Close</button></div>}
  </div>;
 }):<span className="responsibility-unscheduled">{contextAvailable?'No Activity scheduled':'Activity context unavailable'}{contextAvailable&&canCreate&&<a className="btn" href="/tools/calendar">House Calendar →</a>}</span>}</td>;
}
