"use client";

import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {useRef,useState} from "react";
import {useAccessSession} from "./AccessGate";
import {useToolsRuntime} from "./ToolsRuntime";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {scheduleInterval,scheduleWeekDates,type ScheduleDepartment} from "@/domain/schedule-roster";
import {assignmentsForTemplateSlot,nextTemplateSeat,personEligibleForSlot,slotOnDate,templateSlotAssignment,type ScheduleTemplateSlot,type ScheduleTemplateWeek} from "@/domain/schedule-templates";
import type {ScheduleAssignment} from "@/domain/tools";

type CellEdit={key:string;rowId?:string;seat:number};
type TimeEdit={key:string;start:string;end:string};
const cellKey=(date:string,slotId:string)=>`${date}:${slotId}`;
const dayLabel=(date:string)=>new Intl.DateTimeFormat("en",{weekday:"long",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(`${date}T12:00:00Z`));

/** One responsive projection of the existing canonical shifts; no separate roster storage. */
export function ScheduleInlineRoster({snapshot,department="ALL"}:{snapshot:ScheduleTemplateWeek;department?:ScheduleDepartment}){
 const runtime=useToolsRuntime(),{state}=runtime,{profile}=useAccessSession();
 const allowed=(permission:Parameters<typeof hasPermission>[1])=>!!profile&&hasPropertyAccess(profile,snapshot.propertyId)&&hasPermission(profile,permission);
 const canReplace=allowed("SHIFT_EDIT")&&allowed("SHIFT_ASSIGN"),canAdd=canReplace&&allowed("SHIFT_CREATE"),canRemove=allowed("SHIFT_EDIT")&&allowed("SHIFT_DELETE"),canTime=allowed("SHIFT_EDIT");
 const recovery=useStaffDraft('schedule-roster:'+snapshot.propertyId+':'+snapshot.id+':'+department);
 const [personEdit,setPersonEdit]=useState<CellEdit|null>(null),[timeEdit,setTimeEdit]=staffDraftField<TimeEdit|null>(recovery,'time',null);
 const submitting=useRef(false);
 const [pending,setPending]=useState(""),[failure,setFailure]=useState<{key:string;message:string}|null>(null),[feedback,setFeedback]=useState("");
 const slots=snapshot.slots.filter(slot=>!slot.archived&&(department==="ALL"||slot.department===department)).sort((a,b)=>a.order-b.order);
 const run=async(key:string,action:()=>Promise<void>,success:string)=>{if(submitting.current)return;submitting.current=true;setPending(key);setFeedback("");try{await action();setFailure(null);setFeedback(success);setPersonEdit(null);setTimeEdit(null);}catch(reason){setFailure({key,message:reason instanceof Error?reason.message:"Nothing saved. Please retry."});}finally{submitting.current=false;setPending("");}};
 const assign=(slot:ScheduleTemplateSlot,date:string,seat:number,personId:string,row?:ScheduleAssignment)=>run(cellKey(date,slot.id),async()=>{
  if(!personId){if(row)await runtime.removeScheduleAssignment(row.id);return;}
  const canonical=templateSlotAssignment(state,snapshot.id,slot.id,date,seat,personId);
  if(row)await runtime.updateScheduleAssignment(row.id,{...canonical,start:row.start,end:row.end,endDate:row.endDate,location:row.location});
  else await runtime.addScheduleAssignment(canonical);
 },personId?"Person assigned. Canonical shift saved; week is DRAFT.":"Assignment removed; week is DRAFT.");
 return <div className="inline-roster" aria-label="Inline weekly roster">
  {feedback&&<p className="schedule-notice" role="status">{feedback}</p>}
  <div className="inline-roster-scroll"><table className="inline-roster-table">
   <caption>Click a person to replace or remove. Edit this week changes only that day’s occurrence.</caption>
   <thead><tr><th scope="col">Day</th>{slots.map(slot=><th scope="col" key={slot.id}><b>{slot.name}</b><span>{slot.start}–{slot.end}{slot.end<slot.start?" +1 day":""}</span><small>{slot.department}{slot.eligibleStaffType?` · ${slot.eligibleStaffType.toLowerCase()}`:""} · {slot.required?slot.severity:"INFORM"} · {slot.headcount} required</small></th>)}</tr></thead>
   <tbody>{scheduleWeekDates(snapshot.weekStart).map(date=><tr key={date}><th scope="row">{dayLabel(date)}</th>{slots.map(slot=>{
    const key=cellKey(date,slot.id),active=slot.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()),rows=assignmentsForTemplateSlot(state.scheduleAssignments,snapshot,slot,date),eligible=state.people.filter(person=>personEligibleForSlot(person,slot)),time=slotOnDate(snapshot,slot,date);
    const target=scheduleInterval({date,start:time.start,end:time.end});
    const covered=new Set(rows.filter(row=>{const interval=scheduleInterval(row);return eligible.some(person=>person.id===row.personId)&&interval&&target&&interval.start<=target.start&&interval.end>=target.end;}).map(row=>row.personId)).size;
    const severity=covered>=slot.headcount?"complete":slot.required?slot.severity:"INFORM";
    const changing=personEdit?.key===key,editingTime=timeEdit?.key===key;
    const candidateRow=changing?rows.find(row=>row.id===personEdit.rowId):undefined;
    const shownTime=snapshot.published&&rows.length&&rows.every(row=>row.start===rows[0].start&&row.end===rows[0].end)?rows[0]:time;
    return <td key={slot.id} data-slot={slot.name} className={active?`inline-cell severity-${severity}`:"inline-cell inactive"}>{active?<>
     <span className="inline-coverage" aria-label={`${slot.name} ${date} coverage`}>{covered} / {slot.headcount}{covered<slot.headcount?` · ${slot.required?slot.severity:"INFORM"}`:" · covered"}</span>
     {editingTime&&recovery.error&&<p role="alert">{recovery.error}</p>}
     {editingTime?<form className="inline-time-editor" onSubmit={event=>{event.preventDefault();void run(key,()=>runtime.overrideTemplateSlot(snapshot.id,slot.id,date,timeEdit.start,timeEdit.end),"This week’s times saved. Reusable template unchanged.");}}>
      <strong>Edit this week · {date}</strong>
      <label>Start<input aria-label={`${slot.name} ${date} start`} type="time" value={timeEdit.start} disabled={!!pending} onChange={event=>setTimeEdit({...timeEdit,start:event.target.value})}/></label>
      <label>End<input aria-label={`${slot.name} ${date} end`} type="time" value={timeEdit.end} disabled={!!pending} onChange={event=>setTimeEdit({...timeEdit,end:event.target.value})}/></label>
      <small>{timeEdit.end<timeEdit.start?"Ends next day":"This occurrence only"}</small>
      <button className="btn" type="submit" disabled={!!pending}>Save week times</button><button className="btn" type="button" disabled={!!pending} onClick={()=>setTimeEdit(null)}>Cancel</button>
     </form>:<button className="inline-slot-time" aria-label={`Edit this week ${slot.name} ${date}`} disabled={!canTime||!!pending} onClick={()=>{setTimeEdit({key,start:shownTime.start,end:shownTime.end});setPersonEdit(null);}}>{shownTime.start}–{shownTime.end}{shownTime.end<shownTime.start?" +1 day":""}<small>Edit this week{time.start!==slot.start||time.end!==slot.end?" · override":""}</small></button>}
     {rows.map((row,index)=><div className="inline-assignee" key={row.id}><button className="inline-person" aria-label={`Change ${row.person} ${slot.name} ${date}`} disabled={(!canReplace&&!canRemove)||!!pending} onClick={()=>{setPersonEdit({key,rowId:row.id,seat:row.templateSeat??nextTemplateSeat(rows)});setTimeEdit(null);}}>{row.person||"Unresolved person"}</button>{(row.start!==shownTime.start||row.end!==shownTime.end)&&<small>{row.start}–{row.end}{row.end<row.start?" +1 day":""}</small>}</div>)}
     {changing?<div className="inline-person-editor"><label>{candidateRow?"Replace person":"Select person"}<select autoFocus aria-label={`${slot.name} ${date} person`} value={candidateRow?.personId??""} disabled={!canReplace||!!pending} onChange={event=>void assign(slot,date,personEdit.seat,event.target.value,candidateRow)}><option value="" disabled>Select eligible person</option>{candidateRow&&!eligible.some(person=>person.id===candidateRow.personId)&&<option value={candidateRow.personId}>{candidateRow.person} · ineligible</option>}{eligible.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label>{!eligible.length&&<small>No eligible active people for this responsibility.</small>}{candidateRow&&canRemove&&<button className="btn danger" disabled={!!pending} onClick={()=>void run(key,()=>runtime.removeScheduleAssignment(candidateRow.id),"Assignment removed; week is DRAFT.")}>Remove person</button>}<button className="btn" disabled={!!pending} onClick={()=>setPersonEdit(null)}>Cancel</button></div>:canAdd&&<button className="inline-add-person" aria-label={`Add person ${slot.name} ${date}`} disabled={!!pending} onClick={()=>{setPersonEdit({key,seat:nextTemplateSeat(rows)});setTimeEdit(null);}}>{rows.length?"+ Add person":"Select person"}</button>}
     {failure?.key===key&&<p className="inline-cell-error" role="alert">Not saved · {failure.message}</p>}
    </>:<span>Not active</span>}</td>;
   })}</tr>)}</tbody>
  </table></div>
  {!slots.length&&<p>No active responsibility slots in this department.</p>}
 </div>;
}
