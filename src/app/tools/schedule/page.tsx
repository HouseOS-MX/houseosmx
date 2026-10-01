"use client";

import {useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission,hasPropertyAccess,type Permission} from "@/config/access/permissions";
import {operatingScheduleCutover} from "@/config/operations/schedule-responsibilities";
import {assignmentResponsibilityName,operatingWeek,responsibilityAssignments,responsibilityEligibility} from "@/domain/schedule-responsibilities";
import {scheduleCoverageForWeek,slotOnDate,type ScheduleTemplateSlot} from "@/domain/schedule-templates";
import {addScheduleDays,assignmentsForDepartment,canonicalScheduleAssignment,copiedScheduleAssignments,monday,scheduleActiveAt,scheduleDepartmentViews,scheduleFunctions,scheduleTimeLabel,scheduleTouchesDate,scheduleWeekDates,validateScheduleCandidate,validateScheduleWeek,weekStartForDate,type ScheduleDepartment} from "@/domain/schedule-roster";
import type {ScheduleAssignment,ToolFunction} from "@/domain/tools";

const dayLabel=(date:string)=>new Intl.DateTimeFormat("en",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
const recordedDuty=(row:ScheduleAssignment)=>["Shift","Reception"].includes(row.position)?"Recorded duty":row.position;
const columnKey=(row:ScheduleAssignment)=>row.function+":"+recordedDuty(row);
const departmentLabel=(department:string)=>department==="Cleaning"?"Housekeeping":department;
const emptyException=(date:string):ScheduleAssignment=>({id:"NEW",date,function:"Front Desk",position:"",person:"",start:"",end:"",location:"Apapacho",status:"DRAFT"});

export default function SchedulePage(){
 const runtime=useToolsRuntime(),{state,sync}=runtime,{profile,user}=useAccessSession();
 const [weekStart,setWeekStart]=useState(()=>monday()),[department,setDepartment]=useState<ScheduleDepartment>("ALL");
 const [view,setView]=useState<"RESPONSIBILITY"|"PEOPLE">("RESPONSIBILITY"),[personEdit,setPersonEdit]=useState<{slotId:string;date:string;rowId?:string}|null>(null);
 const [timeEdit,setTimeEdit]=useState<{slotId:string;date:string;start:string;end:string}|null>(null);
 const [rowEdit,setRowEdit]=useState<ScheduleAssignment|null>(null),[exception,setException]=useState<ScheduleAssignment|null>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[failure,setFailure]=useState(""),[showCoverage,setShowCoverage]=useState(false);
 const dates=scheduleWeekDates(weekStart),historical=weekStart<monday()||weekStart<operatingScheduleCutover,snapshot=operatingWeek(state,weekStart);
 const publication=state.schedulePublications?.[weekStart],published=publication?.status==="PUBLISHED";
 const allowed=(permission:Permission)=>!historical&&!!profile&&hasPropertyAccess(profile,snapshot.propertyId)&&hasPermission(profile,permission);
 const canEdit=allowed("SHIFT_EDIT"),canAssign=canEdit&&allowed("SHIFT_ASSIGN"),canCreate=canAssign&&allowed("SHIFT_CREATE"),canRemove=canEdit&&allowed("SHIFT_DELETE");
 const writable=!busy&&sync.status==="SYNCED";
 const assignments=state.scheduleAssignments.filter(row=>dates.some(date=>scheduleTouchesDate(row,date))||dates.includes(row.date));
 const visible=assignmentsForDepartment(assignments,department);
 const slots=historical?[]:snapshot.slots.filter(slot=>!slot.archived&&(department==="ALL"||slot.department===department)).sort((a,b)=>a.order-b.order);
 const represented=new Set(slots.flatMap(slot=>dates.flatMap(date=>responsibilityAssignments(state,snapshot,slot,date))).map(row=>row.id));
 const remaining=visible.filter(row=>!represented.has(row.id));
 const recordedColumns=[...new Map(remaining.map(row=>[columnKey(row),{key:columnKey(row),name:recordedDuty(row),department:row.function,slot:undefined as ScheduleTemplateSlot|undefined}])).values()];
 const columns=[...slots.map(slot=>({key:slot.id,name:slot.name,department:slot.department,slot:slot as ScheduleTemplateSlot|undefined})),...recordedColumns];
 const groups=scheduleFunctions.map(department=>({department,columns:columns.filter(column=>column.department===department)})).filter(group=>group.columns.length);
 const boardColumns=groups.flatMap(group=>group.columns);
 const responsibilityName=(row:ScheduleAssignment)=>assignmentResponsibilityName(state,row);
 const validation=validateScheduleWeek(state.scheduleAssignments,state.people,weekStart,historical?[]:scheduleCoverageForWeek({scheduleTemplateWeeks:[snapshot]},weekStart));
 const clock=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
 const part=(key:string)=>clock.find(row=>row.type===key)?.value??"";
 const today=part("year")+"-"+part("month")+"-"+part("day"),minute=Number(part("hour"))*60+Number(part("minute"));
 const run=async(action:()=>Promise<void>,success:string,close=true)=>{
  if(busy)return;setBusy(true);setFailure("");setNotice("");
  try{await action();setNotice(success);if(close){setPersonEdit(null);setRowEdit(null);}}
  catch(error){setFailure(error instanceof Error?error.message:"Not saved. Please retry.");}
  finally{setBusy(false);}
 };
 const changeWeek=(next:string)=>{setWeekStart(next);setPersonEdit(null);setTimeEdit(null);setRowEdit(null);setException(null);setShowCoverage(false);setFailure("");setNotice("");};
 const assign=(slot:ScheduleTemplateSlot,date:string,personId:string,rowId?:string)=>run(()=>runtime.assignResponsibility(weekStart,slot.id,date,personId,rowId),"Assigned · saved to the shared schedule.");
 const remove=(row:ScheduleAssignment)=>run(()=>runtime.removeScheduleAssignment(row.id),"Assignment removed · shared schedule updated.");
 const saveRow=(row:ScheduleAssignment,patch:Partial<ScheduleAssignment>)=>run(async()=>{
  const next=canonicalScheduleAssignment({...row,...patch}),errors=validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(row.date),next);
  if(errors.length)throw new Error(errors.map(issue=>issue.message).join("\n"));
  const sourceWeek=weekStartForDate(row.date),sourceSnapshot=operatingWeek(state,sourceWeek);
  const slot=sourceSnapshot.slots.find(slot=>responsibilityAssignments(state,sourceSnapshot,slot,row.date).some(value=>value.id===row.id));
  if(slot&&(patch.start!==undefined||patch.end!==undefined)){await runtime.changeResponsibilityTimes(sourceWeek,slot.id,row.date,next.start,next.end);return;}
  if(slot&&patch.personId!==undefined){await runtime.assignResponsibility(sourceWeek,slot.id,row.date,patch.personId,row.id);return;}
  await runtime.updateScheduleAssignment(row.id,patch);
 },"Saved · shared schedule updated.",false);
 const openRow=(row:ScheduleAssignment)=>{setRowEdit(row);setPersonEdit(null);setTimeEdit(null);};
 const typeLabel=(row:ScheduleAssignment)=>state.people.find(person=>person.id===row.personId)?.staffType?.toLowerCase()??"type not classified";
 const rowButton=(row:ScheduleAssignment)=><button key={row.id} className="responsibility-person" onClick={()=>openRow(row)}><b>{row.person||"Person unavailable"}</b><span>{scheduleTimeLabel(row)}</span>{canEdit&&<small>{typeLabel(row)}</small>}</button>;
 const currentRow=rowEdit?state.scheduleAssignments.find(row=>row.id===rowEdit.id)??rowEdit:null;
 return <div className="page tools-page schedule-roster-page responsibility-schedule">
  <PageHeader eyebrow="Tools / Schedule" title="House schedule" right={<>WHO · WHAT · WHEN · WHERE</>}/><ToolsNav/>
  <section className="schedule-command card"><div className="schedule-week-nav">
   <button className="btn" disabled={busy} onClick={()=>changeWeek(addScheduleDays(weekStart,-7))}>← Previous</button>
   <button className="btn" disabled={busy} onClick={()=>changeWeek(monday())}>This week</button>
   <button className="btn" disabled={busy} onClick={()=>changeWeek(addScheduleDays(weekStart,7))}>Next →</button>
   <div><b>{dayLabel(weekStart)} – {dayLabel(addScheduleDays(weekStart,6))}</b>{canEdit&&<span>{sync.status==="SAVING"?"Saving…":sync.status==="SYNCED"?"Saved":sync.status.toLowerCase()}</span>}</div>
   {canEdit&&<span className="schedule-release-state">{published?"Shared with team":weekStart===monday()?"Current week":"Not yet shared"}</span>}
  </div><div className="schedule-actions">
   {canCreate&&<button className="btn" disabled={!writable} onClick={()=>setException(emptyException(weekStart))}>+ Exception responsibility</button>}
   {allowed("SCHEDULE_PUBLISH")&&!published&&<button className="btn primary" disabled={!writable} onClick={()=>{setShowCoverage(true);if(!validation.blockers.length)void run(()=>runtime.setScheduleWeekStatus(weekStart,"PUBLISHED",user.displayName),"Schedule shared with team.");}}>Share with team</button>}
  </div></section>
  <nav className="schedule-department-tabs" aria-label="Schedule departments">{[...scheduleDepartmentViews,"Activities" as const,"Management" as const].map(value=><button key={value} aria-pressed={department===value} className={department===value?"active":""} onClick={()=>{setDepartment(value);setPersonEdit(null);setTimeEdit(null);}}>{value==="ALL"?"All House":value==="Cleaning"?"Housekeeping":value}</button>)}</nav>
  <nav className="schedule-view-tabs" aria-label="Schedule layout"><button aria-pressed={view==="RESPONSIBILITY"} className={view==="RESPONSIBILITY"?"active":""} onClick={()=>setView("RESPONSIBILITY")}>By responsibility</button><button aria-pressed={view==="PEOPLE"} className={view==="PEOPLE"?"active":""} onClick={()=>setView("PEOPLE")}>By person</button></nav>
  {failure&&<div className="schedule-blockers" role="alert"><b>Not saved</b><p>{failure}</p><button className="btn" onClick={()=>setFailure("")}>Dismiss</button></div>}
  {notice&&<p className="schedule-notice" role="status">{notice}</p>}
  {sync.message&&<p role="status">{sync.message}</p>}
  <section className="card responsibility-board" aria-label={view==="RESPONSIBILITY"?"Responsibility schedule":"People schedule"}>
   <p className="responsibility-hint">Apapacho{historical?" · Historical schedule":canEdit?" · Click a cell to edit. Changes save automatically.":" · Your responsibilities, times and location"}</p>
   <div className="responsibility-scroll"><table className={"responsibility-table "+(view==="RESPONSIBILITY"?"by-responsibility":"by-person")}>
    {view==="RESPONSIBILITY"?<>
     <thead><tr className="responsibility-departments"><th scope="col" rowSpan={2}>Date</th>{groups.map(group=><th scope="colgroup" colSpan={group.columns.length} key={group.department}>{departmentLabel(group.department)}</th>)}</tr><tr className="responsibility-headings">{boardColumns.map(column=><th scope="col" key={column.key}><b>{column.name}</b><span>{column.slot?column.slot.start+"–"+column.slot.end:"Times recorded below"}</span></th>)}</tr></thead>
     <tbody>{dates.map(date=><tr key={date}><th scope="row">{dayLabel(date)}</th>{boardColumns.map(column=>{
      const slot=column.slot;
      if(!slot){const rows=remaining.filter(row=>columnKey(row)===column.key&&scheduleTouchesDate(row,date));return <td key={column.key} data-responsibility={column.name} data-department={departmentLabel(column.department)} className={rows.length?"recorded-duty":"recorded-duty empty-recorded-duty"}>{rows.map(rowButton)}{!rows.length&&<span className="responsibility-unscheduled">—</span>}</td>;}
      const rows=responsibilityAssignments(state,snapshot,slot,date),time=slotOnDate(snapshot,slot,date);
      const editing=personEdit?.slotId===slot.id&&personEdit.date===date,row=rows.find(value=>value.id===personEdit?.rowId);
      const editingTime=timeEdit?.slotId===slot.id&&timeEdit.date===date;
      const liveUncovered=published&&date===today&&scheduleActiveAt({date,start:time.start,end:time.end},today,minute)&&!rows.length;
      return <td key={slot.id} data-department={departmentLabel(slot.department)} data-responsibility={slot.name} className={liveUncovered?"live-uncovered":""}>
       {liveUncovered&&<small className="live-warning">Uncovered now</small>}
       {rows.map(value=><button key={value.id} className="responsibility-person" disabled={!canAssign&&!canRemove||!writable} aria-label={"Change "+value.person+" "+slot.name+" "+date} onClick={()=>{setPersonEdit({slotId:slot.id,date,rowId:value.id});setTimeEdit(null);setRowEdit(null);}}><b>{value.person}</b>{canEdit&&<small>{typeLabel(value)}</small>}{(value.start!==time.start||value.end!==time.end)&&<span>{scheduleTimeLabel(value)}</span>}</button>)}
       {!editing&&rows.length<slot.headcount&&<button className="responsibility-open" aria-label={"Assign "+slot.name+" "+date} disabled={!canCreate||!writable} onClick={()=>{setPersonEdit({slotId:slot.id,date});setTimeEdit(null);setRowEdit(null);}}>{rows.length&&slot.headcount>1?"+ Person":"OPEN"}</button>}
       {editing&&<div className="responsibility-cell-editor"><label>{row?"Replace person":"Choose person"}<select autoFocus aria-label={slot.name+" "+date+" person"} value={row?.personId??""} disabled={!canAssign||!writable} onChange={event=>void assign(slot,date,event.target.value,row?.id)}><option value="" disabled>Choose real person</option>{state.people.map(person=>{
        const reason=responsibilityEligibility(state,slot,date,time.start,time.end,person,row?.id);
        return <option key={person.id} value={person.id} disabled={!!reason}>{person.name}{reason?" · "+reason:person.staffType?" · "+person.staffType.toLowerCase():" · type not classified"}</option>;
       })}</select></label>{row&&canRemove&&<button className="btn danger" disabled={!writable} onClick={()=>void remove(row)}>Remove person</button>}<button className="btn" onClick={()=>setPersonEdit(null)}>Close</button></div>}
       {editingTime?<div className="responsibility-times"><label>Start<input type="time" aria-label={slot.name+" "+date+" start"} value={timeEdit.start} disabled={!writable} onChange={event=>setTimeEdit({...timeEdit,start:event.target.value})} onBlur={()=>{if(timeEdit.start!==time.start||timeEdit.end!==time.end)void run(()=>runtime.changeResponsibilityTimes(weekStart,slot.id,date,timeEdit.start,timeEdit.end),"Occurrence times saved.",false);}}/></label><label>End<input type="time" aria-label={slot.name+" "+date+" end"} value={timeEdit.end} disabled={!writable} onChange={event=>setTimeEdit({...timeEdit,end:event.target.value})} onBlur={()=>{if(timeEdit.start!==time.start||timeEdit.end!==time.end)void run(()=>runtime.changeResponsibilityTimes(weekStart,slot.id,date,timeEdit.start,timeEdit.end),"Occurrence times saved.",false);}}/></label><button className="btn" onClick={()=>setTimeEdit(null)}>Close</button><small>Saves when you leave a field · this date only</small></div>:<button className="responsibility-time" aria-label={"Adjust "+slot.name+" "+date+" times"} disabled={!canEdit||!writable} onClick={()=>{setTimeEdit({slotId:slot.id,date,start:time.start,end:time.end});setPersonEdit(null);}}>{time.start}–{time.end}{time.end<time.start?" +1 day":""}</button>}
      </td>;
     })}</tr>)}</tbody>
    </>:<>
     <thead><tr><th scope="col">Person</th>{dates.map(date=><th scope="col" key={date}>{dayLabel(date)}</th>)}</tr></thead>
     <tbody>{state.people.filter(person=>visible.some(row=>row.personId===person.id)).sort((a,b)=>a.name.localeCompare(b.name)).map(person=><tr key={person.id}><th scope="row">{person.name}</th>{dates.map(date=><td key={date} data-date={dayLabel(date)} className={visible.some(row=>row.personId===person.id&&scheduleTouchesDate(row,date))?"":"empty-person-day"}>{visible.filter(row=>row.personId===person.id&&scheduleTouchesDate(row,date)).map(row=><button key={row.id} className="responsibility-person" onClick={()=>openRow(row)}><b>{responsibilityName(row)}</b><span>{row.date!==date?"Continues · ":""}{scheduleTimeLabel(row)}</span><small>{departmentLabel(row.function)} · {row.location}</small></button>)}</td>)}</tr>)}</tbody>
    </>}
   </table></div>
   {!boardColumns.length&&<p>No responsibilities scheduled in this department.{canCreate?" Add an exception with its actual times.":""}</p>}
  </section>
  {currentRow&&<section className="card responsibility-assignment-editor" aria-label="Assignment details"><header><h2>{responsibilityName(currentRow)} · {dayLabel(currentRow.date)}</h2><button className="btn" onClick={()=>setRowEdit(null)}>Close</button></header><p>{currentRow.person} · {departmentLabel(currentRow.function)} · {currentRow.location} · {scheduleTimeLabel(currentRow)}</p>{canEdit&&<div className="responsibility-fields">
   <label>Person<select aria-label="Assignment person" value={currentRow.personId??""} disabled={!canAssign||!writable} onChange={event=>{const person=state.people.find(value=>value.id===event.target.value);if(person)void saveRow(currentRow,{personId:person.id,person:person.name});}}>{state.people.map(person=>{const reason=!person.active?"Inactive":!person.functions.includes(currentRow.function)?"Requires "+currentRow.function:validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(currentRow.date),canonicalScheduleAssignment({...currentRow,personId:person.id,person:person.name}))[0]?.message;return <option key={person.id} value={person.id} disabled={!!reason}>{person.name}{reason?" · "+reason:""}</option>})}</select></label>
   <label>Start<input key={currentRow.id+"-"+currentRow.start} type="time" aria-label="Assignment start" defaultValue={currentRow.start} disabled={!canEdit||!writable} onBlur={event=>{if(event.target.value!==currentRow.start)void saveRow(currentRow,{start:event.target.value,endDate:undefined});}}/></label>
   <label>End<input key={currentRow.id+"-"+currentRow.end} type="time" aria-label="Assignment end" defaultValue={currentRow.end} disabled={!canEdit||!writable} onBlur={event=>{if(event.target.value!==currentRow.end)void saveRow(currentRow,{end:event.target.value,endDate:undefined});}}/></label>
   {canRemove&&<button className="btn danger" disabled={!writable} onClick={()=>void remove(currentRow)}>Remove person</button>}
  </div>}{canEdit&&<small>Changes save automatically. Other weeks remain unchanged.</small>}</section>}
  {exception&&<section className="card responsibility-exception" aria-label="Exception responsibility"><h2>One-date responsibility</h2><p>Use the actual duty and times. No new recurring staffing policy is created.</p><form onSubmit={event=>{event.preventDefault();void run(async()=>{
   const row=canonicalScheduleAssignment(exception),errors=validateScheduleCandidate(state.scheduleAssignments,state.people,weekStart,row);
   if(errors.length)throw new Error(errors.map(issue=>issue.message).join("\n"));const {id:_,...input}=row;await runtime.addScheduleAssignment(input);setException(null);
  },"Responsibility assigned · shared schedule saved.");}}><div className="responsibility-fields">
   <label>Date<input type="date" min={weekStart} max={addScheduleDays(weekStart,6)} value={exception.date} onChange={event=>setException({...exception,date:event.target.value})}/></label>
   <label>Function<select value={exception.function} onChange={event=>setException({...exception,function:event.target.value as ToolFunction,person:"",personId:undefined})}>{scheduleFunctions.map(fn=><option key={fn}>{fn}</option>)}</select></label>
   <label>Responsibility<input required value={exception.position} placeholder="Actual duty" onChange={event=>setException({...exception,position:event.target.value})}/></label>
   <label>Start<input required type="time" value={exception.start} onChange={event=>setException({...exception,start:event.target.value})}/></label><label>End<input required type="time" value={exception.end} onChange={event=>setException({...exception,end:event.target.value})}/></label>
   <label>Person<select required value={exception.personId??""} onChange={event=>{const person=state.people.find(row=>row.id===event.target.value);setException({...exception,personId:person?.id,person:person?.name??""});}}><option value="">Choose real person</option>{state.people.map(person=><option key={person.id} value={person.id} disabled={!person.active||!person.functions.includes(exception.function)}>{person.name}{!person.active?" · Inactive":!person.functions.includes(exception.function)?" · Requires "+exception.function:""}</option>)}</select></label>
   <label>Location<input required value={exception.location} onChange={event=>setException({...exception,location:event.target.value})}/></label>
  </div><button className="btn primary" disabled={!writable}>Add responsibility</button><button type="button" className="btn" onClick={()=>setException(null)}>Cancel</button></form></section>}
  {canCreate&&<details className="responsibility-secondary"><summary>Copy previous week</summary><p>Copies assignments in this department. Overlaps reject the whole copy.</p><button className="btn" disabled={!writable} onClick={()=>void run(()=>runtime.addScheduleAssignments(copiedScheduleAssignments(assignmentsForDepartment(state.scheduleAssignments.filter(row=>row.date>=addScheduleDays(weekStart,-7)&&row.date<weekStart),department),7)),"Previous week copied · saved.")}>Copy previous week · {department==="ALL"?"All House":department}</button></details>}
  {allowed("SCHEDULE_PUBLISH")&&!published&&<details className="responsibility-publish-check" open={showCoverage} onToggle={event=>setShowCoverage(event.currentTarget.open)}><summary>Coverage before sharing · {validation.blockers.length?validation.blockers.length+" to review":"ready"}</summary><div aria-label="Publish validation">{validation.blockers.map((issue,index)=><p key={index}>{issue.message}</p>)}{validation.warnings.map((issue,index)=><p key={"warning-"+index}>{issue.message}</p>)}{!validation.blockers.length&&<p>Required coverage and assignment integrity pass.</p>}</div></details>}
 </div>;
}
