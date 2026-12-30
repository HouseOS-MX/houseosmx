"use client";
import {timedOpenings} from "@/domain/schedule-timed-openings";
import {useStaffDraft} from "@/lib/use-staff-draft";
import {StaffIdentity} from "@/components/StaffIdentity";

import {useEffect,useState,useRef} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {ScheduleResponsibilitySetup} from "@/components/ScheduleResponsibilitySetup";
import {scheduleColumns,columnSlot,type ScheduleColumn} from '@/domain/schedule-columns';
import {pendingBarResponsibilities} from "@/domain/schedule-responsibility-definitions";
import {ScheduleActivitiesCell} from '@/components/ScheduleActivitiesCell';
import {SchedulePersonSelect} from '@/components/SchedulePersonSelect';
import {activityScheduleAssignment} from '@/domain/schedule-activities';
import {clearWeekPreview,scheduleWeekSnapshot,propertyToday} from '@/domain/schedule-week-reset';
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission,hasPropertyAccess,type Permission} from "@/config/access/permissions";
import {operatingScheduleCutover} from "@/config/operations/schedule-responsibilities";
import {emptyDepartmentSlots,assignmentResponsibilityName,operatingWeek,responsibilityAppliesOnDate,responsibilityEligibility,responsibilityForAssignment} from "@/domain/schedule-responsibilities";
import {scheduleCoverageForWeek,slotOnDate,type ScheduleTemplateSlot} from "@/domain/schedule-templates";
import {addScheduleDays,assignmentsForDepartment,canonicalScheduleAssignment,copiedScheduleAssignments,monday,scheduleDuration,scheduleActiveAt,scheduleDepartmentViews,scheduleFunctions,scheduleTimeLabel,scheduleTouchesDate,scheduleWeekDates,validateScheduleCandidate,validateScheduleWeek,weekStartForDate,type ScheduleDepartment} from "@/domain/schedule-roster";
import type {CalendarEvent,ScheduleAssignment} from "@/domain/tools";
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';

import {ScheduleSaveError,scheduleFeedbackLabel} from '@/lib/schedule-save-recovery';
import {requiredOpenCoverage,type ScheduleOpenCoverage} from '@/domain/schedule-open-coverage';

const dayLabel=(date:string)=>new Intl.DateTimeFormat("en",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
const departmentLabel=(department:string)=>department==="Cleaning"?"Housekeeping":department;

export default function SchedulePage(){
 const {profile}=useAccessSession();
 const broad=Boolean(profile&&(['TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW','SCHEDULE_DEPARTMENT_VIEW'] as const).some(p=>hasPermission(profile,p)));
 return broad?<ManagedSchedulePage/>:<OwnSchedulePage/>;
}

function OwnSchedulePage(){
 const {state,sync}=useToolsRuntime(),{user}=useAccessSession();
 const [week,setWeek]=useState(()=>monday());
 const person=explicitPersonForAuthUser(state.people,user.id);
 const dates=scheduleWeekDates(week),assignments=person?state.scheduleAssignments.filter(row=>row.personId===person.id&&dates.some(date=>scheduleTouchesDate(row,date))):[];
 return <div className="page tools-page"><PageHeader eyebrow="Schedule" title="Your schedule" right="READ ONLY"/><ToolsNav/>
 <section className="card"><div className="actions"><button className="btn" onClick={()=>setWeek(addScheduleDays(week,-7))}>Previous week</button><button className="btn" onClick={()=>setWeek(monday())}>This week</button><button className="btn" onClick={()=>setWeek(addScheduleDays(week,7))}>Next week</button></div><h3>{dayLabel(week)} – {dayLabel(addScheduleDays(week,6))}</h3>
 {sync.message&&<p role="alert">{sync.message}</p>}{sync.status==='LOADING'?<p>Loading your schedule…</p>:!person?<p role="alert">Your explicit Person binding is unavailable. Schedule access cannot be inferred from your name or code.</p>:assignments.length?<div className="rows">{assignments.map(row=><div className="row" key={row.id}><div><b>{dayLabel(row.date)} · {row.start}–{row.end}</b><p>{row.position} · {row.function} · {row.location}<br/>{row.status==='PUBLISHED'?'Published':row.status.replaceAll('_',' ')}{row.notes&&<><br/>{row.notes}</>}</p></div></div>)}</div>:<p>No shifts are assigned to you for this week.</p>}</section></div>;
}

function ManagedSchedulePage(){
 const runtime=useToolsRuntime(),{state,sync}=runtime,{profile,user}=useAccessSession();
 const propertyScope=Boolean(profile&&(['TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'] as const).some(p=>hasPermission(profile,p)));
 const self=explicitPersonForAuthUser(state.people,user.id),departments=[...new Set(self?[self.primaryFunction,...self.functions]:[])];
 const recovery=useStaffDraft("managed-schedule-editor");
 const fields=recovery.fields;
 const [editWeek,setEditWeek]=useState(()=>monday()),[department,setDepartment]=useState<ScheduleDepartment>("ALL");
 const [housekeeping,setHousekeeping]=useState<typeof import("@/domain/schedule-housekeeping")>();
 async function openDepartment(value:ScheduleDepartment){
  setDepartment(value);
  if(value==="Cleaning"&&!housekeeping){
   try{setHousekeeping(await import("@/domain/schedule-housekeeping"));}
   catch{setFailure("Reopen Housekeeping to reload hours.");}
  }
 }
 // Browsing while a save is uncertain must never clear the original editor or move its draft.
 const [browseWeek,setBrowseWeek]=useState("");
 const weekStart=browseWeek||editWeek;
 const [focusDate,setFocusDate]=useState("");
 function selectDay(date:string){
  setFocusDate(date);
  // Keep the link from House Coverage accurate after switching days.
  if(browseWeek||typeof window==='undefined'||!window.location?.href||!window.history?.replaceState)return;
  const url=new URL(window.location.href);
  if(!url.searchParams.has('day'))return;
  if(date)url.searchParams.set('day',date);else url.searchParams.delete('day');
  window.history.replaceState(window.history.state,'',url);
 }
 useEffect(()=>{
  if(typeof window==='undefined'||!window.location?.search)return;
  const params=new URLSearchParams(window.location.search);
  const requested=params.get("day"),week=params.get("week");
  const validWeek=week&&scheduleWeekDates(week).length&&weekStartForDate(week)===week?week:monday();
  setEditWeek(validWeek);
  if(requested&&scheduleWeekDates(validWeek).includes(requested))setFocusDate(requested);
 },[]);
 const [view,setView]=useState<"RESPONSIBILITY"|"PEOPLE">("RESPONSIBILITY"),[personEdit,setPersonEdit]=useState<{slotId:string;date:string;rowId?:string}|null>(null);
 const [timeEdit,setTimeEdit]=useState<{slotId:string;date:string;start:string;end:string}|null>(null);
 const [rowEdit,setRowEdit]=useState<ScheduleAssignment|null>(null);
 useEffect(()=>{
  if(!fields.week)return;
  setEditWeek(fields.week);
  void openDepartment(fields.department as ScheduleDepartment);
  if(fields.view==="PEOPLE"||fields.view==="RESPONSIBILITY")setView(fields.view);
  if(fields.slotId)setTimeEdit({slotId:fields.slotId,date:fields.date,start:fields.start,end:fields.end});
 },[fields.week,fields.department,fields.view,fields.slotId,fields.date,fields.start,fields.end]);
 const editorContext=()=>({week:weekStart,department,view});
 function changeHours(next:NonNullable<typeof timeEdit>){
  setNotice("");setTimeEdit(next);
  recovery.update({...editorContext(),...next});
 }
 function closeEditors(){recovery.clear();setPersonEdit(null);setTimeEdit(null);setRowEdit(null);}
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[failure,setFailure]=useState(""),[showCoverage,setShowCoverage]=useState(false);
 const [failureHeading,setFailureHeading]=useState('Not saved');
 const runBusy=useRef(false),pendingUi=useRef<{success:string;close:boolean;hours?:Record<string,string>}|null>(null);
 const schedulePhase=runtime.scheduleSave?.phase,scheduleUnknown=schedulePhase==='UNCONFIRMED';
 const [clearPreview,setClearPreview]=useState<{preview:ReturnType<typeof clearWeekPreview>;expected:ReturnType<typeof scheduleWeekSnapshot>}|null>(null);
 const [publicationReview,setPublicationReview]=useState<{week:string;expectedWeek:ReturnType<typeof scheduleWeekSnapshot>;openCoverage:ScheduleOpenCoverage;count:number}|null>(null),[acceptOpen,setAcceptOpen]=useState(false);
 const reviewHeading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(publicationReview)reviewHeading.current?.focus();},[publicationReview]);
 const [activityContext,setActivityContext]=useState<{week:string;events:CalendarEvent[];revision?:number;developmentAmendments?:boolean;error?:string}|null>(null);
 useEffect(()=>{const controller=new AbortController();let active=true;void(async()=>{try{const response=await fetch(`/api/schedule?week=${encodeURIComponent(weekStart)}`,{cache:'no-store',signal:controller.signal}),body=await response.json();if(!response.ok||!Array.isArray(body.events))throw Error(body.error||'Dated Activity context is unavailable.');if(active)setActivityContext({week:weekStart,events:body.events,revision:body.revision,developmentAmendments:body.developmentAmendments===true});}catch(error){if(active)setActivityContext({week:weekStart,events:[],error:error instanceof Error?error.message:'Dated Activity context is unavailable.'});}})();return()=>{active=false;controller.abort();};},[weekStart,sync.revision]);
 const activityState={...state,calendarEvents:activityContext?.week===weekStart?activityContext.events:[]},contextAvailable=activityContext?.week===weekStart&&!activityContext.error;
 const developmentAmendments=contextAvailable&&activityContext?.developmentAmendments===true;
 const dates=scheduleWeekDates(weekStart),historical=weekStart<operatingScheduleCutover||weekStart<monday()&&!developmentAmendments,snapshot=operatingWeek(state,weekStart);
 const publication=state.schedulePublications?.[weekStart],published=publication?.status==="PUBLISHED";
 const allowed=(permission:Permission)=>!historical&&!!profile&&hasPropertyAccess(profile,snapshot.propertyId)&&hasPermission(profile,permission);
 const canEdit=allowed("SHIFT_EDIT"),canAssign=allowed("SHIFT_ASSIGN"),canCreate=canAssign&&allowed("SHIFT_CREATE"),canRemove=allowed("SHIFT_DELETE");
 const writable=!busy&&!scheduleUnknown&&!browseWeek&&sync.status==="SYNCED";
 const assignments=state.scheduleAssignments.filter(row=>dates.some(date=>scheduleTouchesDate(row,date))||dates.includes(row.date));
 // Resolve the visible week once per render instead of scanning all staff history in each cell.
 const shiftsByDate=new Map<string,Map<string,ScheduleAssignment[]>>();
 const names=new Map<ScheduleAssignment,string>();
 if(!historical)for(const row of assignments){
  if((row.function==='Activities'&&!row.templateSlotId)||!dates.includes(row.date))continue;
  const slot=responsibilityForAssignment(snapshot,row);
  if(!slot)continue;
  names.set(row,slot.name);
  let positions=shiftsByDate.get(row.date);
  if(!positions){positions=new Map();shiftsByDate.set(row.date,positions);}
  const rows=positions.get(slot.id)??[];
  rows.push(row);
  positions.set(slot.id,rows);
 }
 const responsibilityName=(row:ScheduleAssignment)=>historical||row.function==='Activities'?row.position:
  dates.includes(row.date)?names.get(row)??null:assignmentResponsibilityName(state,row);
 const visible=assignmentsForDepartment(assignments,department).filter(row=>historical||row.function==='Activities'||responsibilityName(row)!==null);
 const peopleView=historical||view==="PEOPLE";
 const slots=historical?[]:snapshot.slots.filter(slot=>!slot.archived&&(propertyScope||departments.includes(slot.department))&&(department==="ALL"||slot.department===department)).sort((a,b)=>a.order-b.order);
 const datedPositions=new Set(state.scheduleResponsibilityDefinitions?.filter(definition=>definition.oneDay).map(definition=>definition.responsibilityId));
 const columns:ScheduleColumn[]=slots.filter(slot=>slot.department!=='Activities'||datedPositions.has(slot.id)).map(slot=>({key:slot.id,name:slot.name,department:slot.department,slot}));
 if(!historical&&(department==='ALL'||department==='Bar')&&(propertyScope||departments.includes('Bar')))columns.push(...pendingBarResponsibilities(state).map(row=>({key:row.responsibilityId,name:row.slot.name,department:row.slot.department,slot:row.slot,hoursUnset:true})));
 if(!historical&&(department==='ALL'||department==='Activities')&&(propertyScope||departments.includes('Activities')))columns.push({key:'ACTIVITIES',name:'ACTIVITIES',department:'Activities',slot:null});
 if(canCreate&&canEdit)for(const slot of emptyDepartmentSlots(snapshot)){
  if((department==='ALL'||department===slot.department)&&(propertyScope||departments.includes(slot.department)))
   columns.push({key:slot.id,name:slot.name,department:slot.department,slot,hoursUnset:true});
 }
 // Keep separately scheduled staff posts out of the Calendar activity editor.
 const eventPosts=new Set(columns.filter(column=>column.slot?.department==='Activities').map(column=>column.key));
 const groupedColumns=scheduleColumns(columns,state);
 const displayColumns=department==="Cleaning"&&housekeeping?housekeeping.housekeepingColumns(groupedColumns,snapshot,dates):groupedColumns;
 const groups=scheduleFunctions.map(department=>({department,columns:displayColumns.filter(column=>column.department===department)})).filter(group=>group.columns.length);
 const boardColumns=groups.flatMap(group=>group.columns);
 const clock=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
 const part=(key:string)=>clock.find(row=>row.type===key)?.value??"";
 const today=part("year")+"-"+part("month")+"-"+part("day"),minute=Number(part("hour"))*60+Number(part("minute"));
 // Reuse the weekly editors and their permission checks in day view.
 const day=!historical&&!peopleView&&dates.includes(focusDate)?focusDate:"";
 const datedRows=assignmentsForDepartment(assignments,department).filter(row=>row.status!=="ARCHIVED");
 const oneDayIds=datedPositions;
 const canAddOn=(slot:ScheduleTemplateSlot,date:string)=>canCreate&&canEdit&&slot.department!=="Activities"&&!historical&&
  (date>=today||developmentAmendments&&!oneDayIds.has(slot.id)&&slot.weekdays.length>0);
 const daySlots=day?boardColumns.filter(column=>column.housekeeping?!!columnSlot(column,day):!column.slot||column.hoursUnset||responsibilityAppliesOnDate(snapshot,columnSlot(column,day)!,day)||canAddOn(column.slot,day)):boardColumns;
 const carried=day?datedRows.filter(row=>row.date<day&&scheduleTouchesDate(row,day)):[];
 const dayOpen=day?timedOpenings({...snapshot,slots},day,datedRows):[];
 const previousWeekRows=assignmentsForDepartment(state.scheduleAssignments.filter(row=>row.date>=addScheduleDays(weekStart,-7)&&row.date<weekStart),department);
 const copyFrom=propertyToday();
 const copyable=copiedScheduleAssignments(previousWeekRows,7).filter(row=>row.date>=copyFrom&&responsibilityForAssignment(snapshot,row));
 const validation=validateScheduleWeek(state.scheduleAssignments,state.people,weekStart,historical?[]:scheduleCoverageForWeek({scheduleTemplateWeeks:[snapshot]},weekStart));
 const visibleOpenCoverage=requiredOpenCoverage(propertyScope?validation.issues:validateScheduleWeek(state.scheduleAssignments,state.people,weekStart,historical?[]:scheduleCoverageForWeek({scheduleTemplateWeeks:[snapshot]},weekStart).filter(rule=>propertyScope||departments.includes(rule.department))).issues);
 const protectedDate=(date:string)=>historical||date<today&&!developmentAmendments;
 const protectedRow=(row:ScheduleAssignment)=>protectedDate(row.date)||row.status==='ARCHIVED';
 const finishEditor=(success:string,close:boolean)=>{setNotice(success);setFailure('');if(close){if(recovery.read().extraPersonId){recovery.clear();setTimeEdit(null);}setPersonEdit(null);setRowEdit(null);setPublicationReview(null);setAcceptOpen(false);}};
 const run=async(action:()=>Promise<void>,success:string,close=true,errorHeading='Not saved',hours?:Record<string,string>)=>{
  if(runBusy.current||scheduleUnknown)return false;runBusy.current=true;pendingUi.current={success,close,hours};setBusy(true);setFailure('');setNotice('');setFailureHeading(errorHeading);
  try{await action();finishEditor(success,close);pendingUi.current=null;return true;}
  catch(error){setFailureHeading(error instanceof ScheduleSaveError&&error.uncertain?'Save unconfirmed':errorHeading);setFailure(error instanceof Error?error.message:'Save unconfirmed. Check saved state before retrying.');return false;}
  finally{runBusy.current=false;setBusy(false);}
 };
 const checkSaved=async()=>{
  if(runBusy.current)return;
  runBusy.current=true;setBusy(true);setBrowseWeek("");
  try{
   await runtime.checkScheduleSave();
   const ui=pendingUi.current;
   if(ui?.hours&&ui.hours===recovery.read()){
    if(ui.hours.rowId)recovery.forget(["start","end"]);
    else {recovery.clear();setTimeEdit(null);}
   }
   finishEditor(ui?.success??'Saved schedule confirmed after checking.',ui?.close??false);
   pendingUi.current=null;
  }catch(error){
   setFailureHeading('Save unconfirmed');
   setFailure(error instanceof Error?error.message:'The saved result is not confirmed.');
  }finally{runBusy.current=false;setBusy(false);}
 };
 const changeWeek=(next:string)=>{
  if(scheduleUnknown){setBrowseWeek(next===editWeek?"":next);return;}
  if(typeof window!=='undefined'&&window.location?.href&&window.history?.replaceState){
   const url=new URL(window.location.href);
   url.searchParams.delete('day');
   url.searchParams.set('week',next);
   window.history.replaceState(window.history.state,'',url);
  }
  setFocusDate("");setEditWeek(next);closeEditors();setClearPreview(null);setPublicationReview(null);setAcceptOpen(false);setShowCoverage(false);setFailure("");setNotice("");
 };
 const assign=(slot:ScheduleTemplateSlot,date:string,personId:string,rowId?:string)=>run(()=>runtime.assignResponsibility(weekStart,slot.id,date,personId,rowId),published?"Assigned · saved to the shared schedule.":"Assigned · saved to the draft.");
 const remove=(row:ScheduleAssignment)=>run(()=>runtime.removeScheduleAssignment(row.id),"Assignment removed · shared schedule updated.");
 const saveRow=(row:ScheduleAssignment,patch:Partial<ScheduleAssignment>)=>run(async()=>{
  const next=canonicalScheduleAssignment({...row,...patch}),errors=validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(row.date),next);
  if(errors.length)throw new Error(errors.map(issue=>issue.message).join("\n"));
  const sourceWeek=weekStartForDate(row.date),sourceSnapshot=operatingWeek(state,sourceWeek);
  const slot=responsibilityForAssignment(sourceSnapshot,row);
  if(slot&&(patch.start!==undefined||patch.end!==undefined)){await runtime.changeResponsibilityTimes(sourceWeek,slot.id,row.date,next.start,next.end);return;}
  if(slot&&patch.personId!==undefined){await runtime.assignResponsibility(sourceWeek,slot.id,row.date,patch.personId,row.id);return;}
  await runtime.updateScheduleAssignment(row.id,patch);
 },published?"Saved · shared schedule updated.":"Saved · draft updated.",false,"Not saved",patch.start!==undefined?recovery.read():undefined);
 const openRow=(row:ScheduleAssignment)=>{recovery.clear();setRowEdit(row);setPersonEdit(null);setTimeEdit(null);};
 const typeLabel=(row:ScheduleAssignment)=>state.people.find(person=>person.id===row.personId)?.staffType?.toLowerCase()??"type not classified";
 const currentRow=visible.find(row=>row.id===(rowEdit?.id||fields.rowId))??null;
 const keepRowField=(rowId:string,name:string,value:string)=>{setNotice("");recovery.update({...editorContext(),rowId,[name]:value});};
 const rowHoursDirty=!!currentRow&&fields.rowId===currentRow.id&&(fields.start!==undefined||fields.end!==undefined);
 async function saveRowHours(row:ScheduleAssignment){
  const start=fields.start??row.start,end=fields.end??row.end;
  if(await saveRow(row,{start,end,endDate:undefined})&&recovery.read().rowId===row.id)recovery.forget(["start","end"]);
 }
 async function saveHours(edit:NonNullable<typeof timeEdit>,daily:boolean,personId?:string){
  const confirmed=await run(()=>runtime.changeResponsibilityTimes(weekStart,edit.slotId,edit.date,edit.start,edit.end,...(personId?[personId]:[])),
   personId?(published?"Shift saved to the shared schedule.":"Shift saved to the draft."):daily?"Daily hours saved · this date only.":"Occurrence times saved.",true,"Not saved",recovery.read());
  if(confirmed)setTimeEdit(null);
  const stored=recovery.read();
  if(confirmed&&stored.slotId===edit.slotId&&stored.date===edit.date&&stored.start===edit.start&&stored.end===edit.end)recovery.clear();
 }
 return <div className="page tools-page schedule-roster-page responsibility-schedule">
  <PageHeader eyebrow="Tools / Schedule" title="House schedule" right={<>WHO · WHAT · WHEN · WHERE</>}/><ToolsNav/>
  {recovery.error&&<p role="alert">{recovery.error}</p>}
  <section className="schedule-command card"><div className="schedule-week-nav">
   <button className="btn" disabled={busy} onClick={()=>changeWeek(addScheduleDays(weekStart,-7))}>← Previous</button>
   <button className="btn" disabled={busy} onClick={()=>changeWeek(monday())}>This week</button>
   <button className="btn" disabled={busy} onClick={()=>changeWeek(addScheduleDays(weekStart,7))}>Next →</button>
   <div><b>{dayLabel(weekStart)} – {dayLabel(addScheduleDays(weekStart,6))}</b><span role="status">{scheduleFeedbackLabel(schedulePhase,sync.status,canEdit||canAssign||canRemove||allowed("SCHEDULE_TEMPLATE_MANAGE")||allowed("SCHEDULE_PUBLISH"))}</span></div>
   {canEdit&&<span className="schedule-release-state">{published?"Shared with team":weekStart===monday()?"Current week":"Not yet shared"}</span>}
  </div><div className="schedule-actions">
   {weekStart>=monday()&&propertyScope&&allowed('SHIFT_CREATE')&&allowed('SHIFT_EDIT')&&<button className="btn" disabled={!writable} onClick={()=>void run(()=>runtime.startScheduleWeek(weekStart),'New Schedule saved · clean draft with no copied people.')}>New Schedule</button>}
    {weekStart>=monday()&&propertyScope&&allowed('SHIFT_CREATE')&&canEdit&&canRemove&&<><button className="btn danger" disabled={!writable||department!=='ALL'} onClick={()=>setClearPreview({preview:clearWeekPreview(state,weekStart),expected:scheduleWeekSnapshot(state,weekStart)})}>Clear This Week</button>{department!=='ALL'&&<small>Select All House to review this property-wide staffing reset. It does not clear only the department tab.</small>}</>}
   {propertyScope&&allowed("SCHEDULE_PUBLISH")&&!published&&<button className="btn primary" disabled={!writable} onClick={()=>{setShowCoverage(true);setAcceptOpen(false);if(!validation.blockers.length)void run(()=>runtime.setScheduleWeekStatus(weekStart,"PUBLISHED",user.displayName),"Schedule shared with team.");else if(validation.blockers.every(issue=>issue.kind==='COVERAGE'))setPublicationReview({week:weekStart,expectedWeek:scheduleWeekSnapshot(state,weekStart),openCoverage:{version:1,issues:requiredOpenCoverage(validation.issues)},count:state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===weekStart).length});}}>Share with team</button>}
  </div></section>
  {scheduleUnknown&&<div className="schedule-blockers" role="alert">
   <b>Save unconfirmed · week of {dayLabel(editWeek)}</b>
   <p>You can browse other weeks. Check the original save to resume editing. This won’t send the change again.</p>
   <div className="actions">
    <button className="btn primary" disabled={busy} onClick={()=>void checkSaved()}>Check saved schedule</button>
    {browseWeek&&<button className="btn" onClick={()=>setBrowseWeek("")}>Return to pending week</button>}
   </div>
  </div>}
   {!browseWeek&&publicationReview&&<section className="card" aria-label="Publication confirmation"><h2 ref={reviewHeading} tabIndex={-1}>Publish with required Open coverage</h2><p>{dayLabel(publicationReview.week)} – {dayLabel(addScheduleDays(publicationReview.week,6))} · {publicationReview.count} confirmed shifts to share.</p><p>These required intervals remain Open and unassigned. Publishing does not fill them or confirm attendance. Times are Mexico City time.</p><ul>{publicationReview.openCoverage.issues.map(message=><li key={message}><b>Open · required · unassigned</b> — {message}</li>)}</ul><label><input type="checkbox" checked={acceptOpen} disabled={!writable} onChange={event=>setAcceptOpen(event.target.checked)}/>I reviewed the confirmed shifts and will publish with this required coverage still Open.</label><div className="actions"><button className="btn primary" disabled={!writable||!acceptOpen} onClick={()=>void run(()=>runtime.setScheduleWeekStatus(publicationReview.week,'PUBLISHED',user.displayName,publicationReview),'Confirmed shifts shared with team. Required Open coverage remains visible.')}>Publish confirmed shifts with Open coverage</button><button className="btn" disabled={busy||scheduleUnknown} onClick={()=>{setPublicationReview(null);setAcceptOpen(false);}}>Cancel</button></div></section>}
   {published&&visibleOpenCoverage.length>0&&<section className="card roster-week-open" aria-label="Published Open coverage"><h2>Open coverage · required and unassigned</h2><p>The team can see the published shifts. These required times are still open this week (Mexico City).</p><ul>{visibleOpenCoverage.map(message=><li key={message}><b>Open</b> — {message}</li>)}</ul></section>}
   {historical?<p>Historical schedules are protected. Weekly reset controls are unavailable.</p>:developmentAmendments?<p>DEVELOPMENT · Authorized editors may amend past planned shifts. Changes retain the actual actor and recording time; planned staffing is not proof of attendance. Archived rows and historical deletion remain protected.</p>:<p>Past dates are read only, including earlier days in this week. Assignments from {today} onward can be edited with existing authority. Earlier-day corrections require an approved amendment process.</p>}
   {!browseWeek&&clearPreview&&<section className="card" role="dialog" aria-modal="true" aria-label="Clear This Week confirmation"><h2>Clear This Week</h2>
    <p>{clearPreview.preview.property} · {clearPreview.preview.from} – {clearPreview.preview.to}</p>
    <p>All House staffing · the department tab does not narrow this reset. Review every affected department before confirming.</p>
    <p>Dates eligible for removal: {clearPreview.preview.eligibleDates.join(', ')||'None'}</p>
    <p>{clearPreview.preview.assignments} assignments to clear · Departments: {clearPreview.preview.departments.join(', ')||'None'}</p>
    <ul aria-label="Assignments to remove">{clearPreview.preview.removableRows.map(row=><li key={row.id}>{row.date} · {departmentLabel(row.department)} · {row.position} · {row.person} · {row.start}–{row.end} · {row.status}</li>)}</ul>
    {clearPreview.preview.published&&<p role="alert">Published staff assignments dated today or later will be removed. The selected week will return to DRAFT.</p>}
    {clearPreview.preview.protectedAssignments>0&&<p>{clearPreview.preview.protectedAssignments} past-dated or archived assignments will be preserved.</p>}
    <ul aria-label="Protected assignments">{clearPreview.preview.protectedRows.map(row=><li key={row.id}>{row.date} · {departmentLabel(row.department)} · {row.position} · {row.person} · {row.status} · read only</li>)}</ul>
    {!clearPreview.preview.assignments&&<p>No eligible current or future assignments to clear. Protected rows will remain.</p>}
    <p>People, House OS tasks, Calendar Activities/events, responsibility templates and other weeks will be preserved.</p>
    <h3>Resulting coverage gaps (includes existing gaps)</h3>{clearPreview.preview.coverageGaps.length?<ul>{clearPreview.preview.coverageGaps.map((gap,i)=><li key={i}>{gap}</li>)}</ul>:<p>No defined coverage gaps.</p>}
    {clearPreview.preview.denial&&<p role="alert">{clearPreview.preview.denial}</p>}
    <button className="btn" disabled={busy} onClick={()=>setClearPreview(null)}>Cancel</button><button className="btn danger" disabled={!writable||!!clearPreview.preview.denial||!clearPreview.preview.assignments} onClick={()=>void run(async()=>{await runtime.clearScheduleWeek(clearPreview.preview.from,clearPreview.expected);setClearPreview(null);},`Selected week reset · saved as DRAFT. ${clearPreview.preview.assignments} staffing assignments removed; ${clearPreview.preview.protectedAssignments} protected assignments preserved. Other weeks, People, tasks and events preserved.`)}>Confirm Clear This Week</button>
   </section>}
  <nav className="schedule-department-tabs" aria-label="Schedule departments">{[...scheduleDepartmentViews,"Activities" as const,"Management" as const].filter(value=>propertyScope||value!=='ALL'&&departments.includes(value)).map(value=><button key={value} aria-pressed={department===value} className={department===value?"active":""} disabled={busy||scheduleUnknown} onClick={()=>{closeEditors();return openDepartment(value);}}>{value==="ALL"?"All House":value==="Cleaning"?"Housekeeping":value}</button>)}</nav>
  {!propertyScope&&!departments.length&&<p role="alert">Canonical department membership is unavailable. Department scope cannot be inferred from your role label.</p>}
  {!historical&&<nav className="schedule-view-tabs" aria-label="Schedule layout"><button aria-pressed={view==="RESPONSIBILITY"} className={view==="RESPONSIBILITY"?"active":""} onClick={()=>setView("RESPONSIBILITY")}>By responsibility</button><button aria-pressed={view==="PEOPLE"} className={view==="PEOPLE"?"active":""} onClick={()=>setView("PEOPLE")}>By person</button></nav>}
  {!peopleView&&<nav aria-label="Schedule days" className="roster-days">
   <button type="button" aria-pressed={!day} onClick={()=>selectDay("")}>Full week</button>
   {dates.map(date=>{
    const count=datedRows.filter(row=>row.date===date).length;
    return <button key={date} type="button" aria-pressed={day===date} aria-current={date===today?"date":undefined} onClick={()=>selectDay(date)}>
     <b>{dayLabel(date)}</b><span>{count} {count===1?"shift":"shifts"}</span>
    </button>;
   })}
  </nav>}
  {failure&&!scheduleUnknown&&!busy&&<div className="schedule-blockers" role="alert"><b>{failureHeading}</b><p>{failure}</p><button className="btn" onClick={()=>setFailure("")}>Dismiss</button></div>}
  {(rowHoursDirty||timeEdit)&&!busy&&!scheduleUnknown&&!failure&&<p className="schedule-notice" role="status">Editing shift · save to confirm changes.</p>}
  {notice&&!rowHoursDirty&&!timeEdit&&<p className="schedule-notice" role="status">{notice}</p>}
  {runtime.scheduleSave?.message&&!scheduleUnknown&&(!timeEdit&&!rowHoursDirty||busy||failure)&&<p role="status">{runtime.scheduleSave.message}</p>}
  {sync.message&&<p role="status">{sync.message}</p>}
  {sync.status==='SYNCED'&&propertyScope&&allowed('TOOLS_CALENDAR')&&(department==='ALL'||department==='Activities')&&
   state.calendarEvents?.filter(event=>event.status==='ARCHIVED'&&event.cancellation&&dates.includes(event.date)&&(!day||day===event.date)&&event.date>=today)
    .map(event=>{
     const replacement=state.calendarEvents.find(row=>row.id===event.cancellation?.replacementId&&row.status==='PUBLISHED');
     return <p className="schedule-notice" key={event.id}><b>{event.date} · {event.title} cancelled.</b>{replacement&&<> Replacement · {replacement.title} · {replacement.date} {replacement.start}–{replacement.end}.</>} Check staffing. Saved shifts stay unchanged. <a href={'/tools/calendar?date='+event.date}>House Calendar</a></p>;
    })}
  {activityContext?.week===weekStart&&activityContext.error&&<p role="alert">{activityContext.error} Existing saved Activity shifts remain visible.</p>}
  {!historical&&assignmentsForDepartment(assignments,department).some(row=>row.function!=='Activities'&&responsibilityName(row)===null)&&<section className="card" aria-label="Other saved assignments"><h3>Other saved assignments</h3><p>These saved shifts remain visible while their current responsibility linkage is unresolved.</p>{assignmentsForDepartment(assignments,department).filter(row=>row.function!=='Activities'&&responsibilityName(row)===null).map(row=><div className="row" key={row.id}><div><b>{row.person} · {dayLabel(row.date)} · {row.start}–{row.end}</b><p>{row.position} · {row.function} · {row.location} · {row.status.replaceAll('_',' ')}</p></div></div>)}</section>}
  {!historical&&weekStart>=monday()&&department!=="ALL"&&<ScheduleResponsibilitySetup key={department} selectedDate={day} department={department} weekStart={weekStart} today={today} canManage={allowed("SCHEDULE_TEMPLATE_MANAGE")} canOneDay={canCreate} canEditOneDay={canEdit} canRemoveOneDay={canRemove} developmentAmendments={developmentAmendments} canApplyRecurring={propertyScope&&canCreate&&canEdit} writable={writable} onSaved={(week,message)=>{setEditWeek(week);setNotice(message);setFailure("");setPersonEdit(null);setTimeEdit(null);setRowEdit(null);}}/>}
  {!historical&&department==="ALL"&&(canCreate||allowed("SCHEDULE_TEMPLATE_MANAGE"))&&<p className="responsibility-hint">Choose a department to add an extra shift for one day. Schedule activities in House Calendar.</p>}
  <section className={"card responsibility-board"+(day?" roster-focus":"")} aria-label={historical?"Historical assignments":peopleView?"People schedule":"Responsibility schedule"}>
   {day&&<div className="roster-day-head">
    <h2>{dayLabel(day)} · {department==="ALL"?"All House":departmentLabel(department)}</h2>
    <p>{published?"Published":"Draft"} · Mexico City time · Shifts starting this day · +1 day indicates an overnight shift.</p>
    {carried.length>0&&<div><b>From the previous night</b>{carried.map(row=><span key={row.id}>{row.person} · {departmentLabel(row.function)} · until {row.end}</span>)}</div>}
    {dayOpen.length>0&&<div className="roster-open"><b>Unassigned shifts</b>{dayOpen.map(slot=><span key={slot.id}>{slot.name} · {slot.start}–{slot.end}{slot.end<slot.start?' +1 day':''}{slot.remaining>1?' × '+slot.remaining:''}</span>)}</div>}
   </div>}
    <p className="responsibility-hint">Apapacho{historical?" · Historical assignments · read only":canEdit?" · Select a name to replace someone. On preset shifts, choosing a person saves immediately. To change hours, select the times and save both together.":" · Your responsibilities, times and location"}</p>
   {(peopleView||daySlots.length>0)&&<div className="responsibility-scroll" key={department+view+day}><table className={"responsibility-table "+(peopleView?"by-person":"by-responsibility")}>
    {!peopleView?<>
     {!day&&<thead><tr className="responsibility-departments"><th scope="col" rowSpan={2}>Date</th>{groups.map(group=><th scope="colgroup" colSpan={group.columns.length} key={group.department}>{departmentLabel(group.department)}</th>)}</tr><tr className="responsibility-headings">{boardColumns.map(column=><th scope="col" key={column.key}><b>{column.name}</b>{column.slot&&<span>{column.byDate?.size?"Hours by date":column.hoursUnset?"Hours not set":column.slot.dailyHours?"Daily hours":column.slot.weekdayHours?"Recurring weekday hours":column.slot.start+"–"+column.slot.end}</span>}</th>)}</tr></thead>}
     <tbody>{(day?[day]:dates).map(date=><tr key={date}>{!day&&<th scope="row">{dayLabel(date)}</th>}{daySlots.map(column=>{
      const slot=columnSlot(column,date);
      if(column.housekeeping&&!slot)return <td key={column.key} aria-label="Not scheduled">—</td>;
       if(!slot)return <ScheduleActivitiesCell key={column.key} state={activityState} hiddenPosts={eventPosts} date={date} contextAvailable={!!contextAvailable} canAssign={canAssign&&!protectedDate(date)} canCreate={canCreate&&!protectedDate(date)} canRemove={canRemove&&!protectedDate(date)} writable={writable&&!protectedDate(date)} revision={activityContext?.week===weekStart?activityContext.revision:undefined} canCorrectTime={date>=today&&canEdit&&canAssign&&allowed('EVENT_EDIT')&&allowed('EVENT_PUBLISH')&&!!activityContext?.revision} onCorrectTime={(event,start,end,personId,expectedRevision,notStartedConfirmed)=>run(async()=>{if(!expectedRevision)throw Error('Refresh the dated Activity before editing.');await runtime.correctActivityTime({eventId:event.id,expectedRevision,start,end,personId,notStartedConfirmed});const response=await fetch(`/api/schedule?week=${encodeURIComponent(weekStart)}`,{cache:'no-store'}),body=await response.json();if(!response.ok||!body.events?.some((row:CalendarEvent)=>row.id===event.id&&row.start===start&&row.end===end))throw new ScheduleSaveError('Correction saved, but dated Activity display is unavailable. Reopen Schedule before another edit; do not repeat this correction.',true);setActivityContext({week:weekStart,events:body.events,revision:body.revision,developmentAmendments:body.developmentAmendments===true});},`${event.title} · ${event.date} · ${start}–${end} · ${state.people.find(person=>person.id===personId)?.name??'Person'} · Activity time and person saved and confirmed.`,true,"Activity correction needs review")} onRemove={remove} onAssign={(event,row,personId,hours)=>run(async()=>{const person=state.people.find(p=>p.id===personId);if(!person)throw Error('Canonical Person is unavailable.');if(row)await runtime.updateScheduleAssignment(row.id,{personId,person:person.name});else if(event)await runtime.addScheduleAssignment(activityScheduleAssignment(event,personId,state,hours));},published?'Activity assignment saved to the shared schedule.':'Activity assignment saved to the draft.')}/>;
      if(!responsibilityAppliesOnDate(snapshot,slot,date)){
       const label=column.name+" "+date;
       const editing=canAddOn(slot,date)&&timeEdit?.slotId===slot.id&&timeEdit.date===date;
       const person=state.people.find(p=>p.id===fields.extraPersonId);
       const valid=editing&&scheduleDuration(timeEdit)!==null;
       const reason=valid&&person?responsibilityEligibility(state,slot,date,timeEdit.start,timeEdit.end,person):null;
       return <td key={column.key} data-department={departmentLabel(slot.department)} data-responsibility={column.name}>
        {editing?<form className="responsibility-cell-editor" aria-label={"Add shift "+label} onSubmit={async event=>{
         event.preventDefault();
         if(!valid||!person||reason||!writable)return;
         const {start,end}=timeEdit;
         const saved=await run(()=>runtime.addDatedShift(weekStart,slot.id,date,start,end,person.id),
          person.name+" · "+dayLabel(date)+" · "+start+"–"+end+(published?" · Saved to the shared schedule.":" · Saved to the draft."));
         if(saved)setTimeEdit(null);
        }}>
         <b>{dayLabel(date)} · {column.name}</b>
         <label>Start<input autoFocus required aria-label={label+" start"} type="time" disabled={!writable} value={timeEdit.start} onChange={e=>changeHours({...timeEdit,start:e.target.value})}/></label>
         <label>End<input required aria-label={label+" end"} type="time" disabled={!writable} value={timeEdit.end} onChange={e=>changeHours({...timeEdit,end:e.target.value})}/></label>
         {timeEdit.start&&timeEdit.end&&!valid&&<small role="alert">Choose different start and end times.</small>}
         {valid&&timeEdit.end<timeEdit.start&&<small>Ends the next day.</small>}
         {valid&&<SchedulePersonSelect housekeeping={slot.dailyHours} people={state.people} label="Person" ariaLabel={label+" person"} value={fields.extraPersonId||""}
           disabled={!writable} showStaffType reasonFor={p=>responsibilityEligibility(state,slot,date,timeEdit.start,timeEdit.end,p)}
           onChange={extraPersonId=>recovery.update({...editorContext(),...timeEdit,extraPersonId})}/>}
         {reason&&<small role="alert">{reason}</small>}
         <small>This date only. {published?"Saving updates the shared schedule.":"Saving updates the draft."}</small>
         {failure&&<small role="alert">{failure}</small>}
         <button className="btn primary" type="submit" disabled={!writable||!valid||!person||!!reason}>{busy?"Saving…":"Save shift"}</button>
         <button className="btn" type="button" disabled={busy} onClick={closeEditors}>Cancel</button>
        </form>:canAddOn(slot,date)?<button type="button" className="responsibility-open" disabled={!writable} aria-label={"Add shift "+label}
          onClick={()=>{closeEditors();setFailure("");setNotice("");changeHours({slotId:slot.id,date,start:"",end:""});}}>+ Add shift</button>:
          <span className="responsibility-unscheduled">{date<today?"Past date":column.hoursUnset?"Hours not set":"No shift"}</span>}
       </td>;
      }
      const rows=shiftsByDate.get(date)?.get(slot.id)??[];
       const usual=!rows.length&&canEdit&&department==="Cleaning"&&!protectedDate(date)?housekeeping?.housekeepingSuggestion(snapshot,slot,date):undefined;
       const time=usual??slotOnDate(snapshot,slot,date),hoursReady=scheduleDuration(time)!==null;
       const editing=personEdit?.slotId===slot.id&&personEdit.date===date&&!protectedDate(date),row=rows.find(value=>value.id===personEdit?.rowId);
       const editingTime=timeEdit?.slotId===slot.id&&timeEdit.date===date&&!protectedDate(date);
      const offerPerson=editingTime&&canCreate&&!rows.length&&scheduleDuration(timeEdit)!==null;
       const selected=offerPerson&&fields.extraPersonId?state.people.find(p=>p.id===fields.extraPersonId):undefined;
       const conflict=selected&&timeEdit?responsibilityEligibility(state,slot,date,timeEdit.start,timeEdit.end,selected):null;
       const liveUncovered=!usual&&published&&date===today&&scheduleActiveAt({date,start:time.start,end:time.end},today,minute)&&!rows.length;
      return <td key={column.key} data-department={departmentLabel(slot.department)} data-responsibility={column.name} data-open={day&&!usual&&hoursReady&&rows.length<slot.headcount?"true":undefined} className={liveUncovered?"live-uncovered":""}>
       {column.extra?.has(date)&&<small>Extra shift</small>}
       {liveUncovered&&<small className="live-warning">Uncovered now</small>}
       {rows.map(value=><button key={value.id} className="responsibility-person" disabled={!canAssign&&!canRemove||!writable||protectedRow(value)} aria-label={"Change "+value.person+" "+slot.name+" "+date} onClick={()=>{recovery.clear();setPersonEdit({slotId:slot.id,date,rowId:value.id});setTimeEdit(null);setRowEdit(null);}}><b><StaffIdentity personId={value.personId} name={value.person} surface="SCHEDULE"/></b>{canEdit&&<small>{protectedRow(value)?'Read only · '+value.status:typeLabel(value)}</small>}{value.notes&&<small>{value.notes}</small>}{(value.start!==time.start||value.end!==time.end)&&<span>{scheduleTimeLabel(value)}</span>}</button>)}
       {!editing&&!editingTime&&hoursReady&&rows.length<slot.headcount&&<button className="responsibility-open" aria-label={"Assign "+slot.name+" "+date} disabled={!canCreate||!writable||protectedDate(date)} onClick={()=>{recovery.clear();setPersonEdit({slotId:slot.id,date});setTimeEdit(null);setRowEdit(null);}}>{column.housekeeping||rows.length&&slot.headcount>1?"+ Person":"+ Add shift"}</button>}
       {editing&&<div className="responsibility-cell-editor"><SchedulePersonSelect housekeeping={slot.dailyHours} people={state.people} label={row?"Replace person":"Choose person"} ariaLabel={slot.name+" "+date+" person"} value={row?.personId??""} currentName={row?.person} autoFocus showStaffType disabled={!canAssign||!writable} reasonFor={person=>responsibilityEligibility(state,slot,date,time.start,time.end,person,row?.id)} onChange={personId=>usual?void saveHours({slotId:slot.id,date,...usual},true,personId):void assign(slot,date,personId,row?.id)}/>{row&&canRemove&&date>=today&&<button className="btn danger" disabled={!writable} onClick={()=>void remove(row)}>Remove person</button>}<button className="btn" onClick={()=>setPersonEdit(null)}>Close</button></div>}
       {editingTime?<form className="responsibility-times" onSubmit={event=>{
        event.preventDefault();
        if(writable&&scheduleDuration(timeEdit)!==null&&!conflict&&(!fields.extraPersonId||selected))
         void saveHours(timeEdit,!!slot.dailyHours,selected?.id);
       }}>
        <label>Start<input required name="start" type="time" aria-label={slot.name+" "+date+" start"} value={timeEdit.start} onChange={event=>changeHours({...timeEdit,start:event.target.value})} disabled={!writable}/></label>
        <label>End<input required name="end" type="time" aria-label={slot.name+" "+date+" end"} value={timeEdit.end} onChange={event=>changeHours({...timeEdit,end:event.target.value})} disabled={!writable}/></label>
        {timeEdit.start&&timeEdit.end&&timeEdit.start===timeEdit.end&&<small role="alert">Choose different start and end times.</small>}
        {timeEdit.end&&timeEdit.end<timeEdit.start&&<small>Ends the next day.</small>}
        {offerPerson&&<SchedulePersonSelect housekeeping={slot.dailyHours} people={state.people} label="Person (optional)" ariaLabel={slot.name+" "+date+" person"} value={fields.extraPersonId||""}
          disabled={!writable} showStaffType reasonFor={p=>responsibilityEligibility(state,slot,date,timeEdit.start,timeEdit.end,p)}
          onChange={extraPersonId=>recovery.update({...editorContext(),...timeEdit,extraPersonId})}/>}
        {conflict&&<small role="alert">{conflict}</small>}
        <button type="submit" className="btn primary" disabled={!writable||scheduleDuration(timeEdit)===null||!!conflict||!!fields.extraPersonId&&!selected}>{busy?"Saving…":"Save shift"}</button>
        <button type="button" className="btn" disabled={busy} onClick={closeEditors}>Cancel</button>
        <small>This date only. {slot.dailyHours&&"Blank days remain unscheduled."}</small>
       </form>:<button className="responsibility-time" aria-label={"Adjust "+slot.name+" "+date+" times"} disabled={!canEdit||!writable||protectedDate(date)||rows.some(row=>row.status==="ARCHIVED")} onClick={()=>{recovery.clear();setTimeEdit({slotId:slot.id,date,start:time.start,end:time.end});setPersonEdit(null);}}>{hoursReady?<>{time.start}–{time.end}{time.end<time.start?" +1 day":""}</>:canEdit&&!protectedDate(date)?"+ Add shift":"Not scheduled"}</button>}
      </td>;
     })}</tr>)}</tbody>
    </>:<>
     <thead><tr><th scope="col">Person</th>{dates.map(date=><th scope="col" key={date}>{dayLabel(date)}</th>)}</tr></thead>
     <tbody>{state.people.filter(person=>visible.some(row=>row.personId===person.id)).sort((a,b)=>a.name.localeCompare(b.name)).map(person=><tr key={person.id}><th scope="row"><StaffIdentity personId={person.id} name={person.name} surface="SCHEDULE"/></th>{dates.map(date=><td key={date} data-date={dayLabel(date)} className={visible.some(row=>row.personId===person.id&&scheduleTouchesDate(row,date))?"":"empty-person-day"}>{visible.filter(row=>row.personId===person.id&&scheduleTouchesDate(row,date)).map(row=><button key={row.id} className="responsibility-person" disabled={busy||scheduleUnknown} onClick={()=>openRow(row)}><b>{responsibilityName(row)}</b><span>{row.date!==date?"Continues · ":""}{scheduleTimeLabel(row)}</span><small>{departmentLabel(row.function)} · {row.location}</small></button>)}</td>)}</tr>)}</tbody>
    </>}
   </table></div>}
   {!historical&&!peopleView&&!daySlots.length&&<p>{day?"No responsibilities scheduled for this day. Choose Full week to see all positions.":"No operating responsibilities defined for this department."}</p>}
   {peopleView&&!visible.length&&<p>{historical?"No historical assignments in this week.":"No assignments in the defined responsibilities for this week."}</p>}
  </section>
  {!browseWeek&&currentRow&&<section className="card responsibility-assignment-editor" aria-label="Assignment details"><header><h2>{responsibilityName(currentRow)} · {dayLabel(currentRow.date)}</h2><button className="btn" onClick={closeEditors}>Close</button></header><p>{currentRow.person} · {departmentLabel(currentRow.function)} · {currentRow.location} · {scheduleTimeLabel(currentRow)}</p>{protectedRow(currentRow)&&<p role="status">{currentRow.status==="ARCHIVED"?"Archived assignment":"Historical assignment"} · read only. Earlier-day corrections require an approved amendment process.</p>}{canEdit&&!protectedRow(currentRow)&&<div className="responsibility-fields">
   <SchedulePersonSelect housekeeping={currentRow.function==="Cleaning"} people={state.people} label="Person" ariaLabel="Assignment person" value={currentRow.personId??""} currentName={currentRow.person} disabled={!canAssign||!writable||rowHoursDirty} reasonFor={person=>validateScheduleCandidate(state.scheduleAssignments,state.people,weekStartForDate(currentRow.date),canonicalScheduleAssignment({...currentRow,personId:person.id,person:person.name}))[0]?.message} onChange={personId=>{const person=state.people.find(value=>value.id===personId);if(person)void saveRow(currentRow,{personId:person.id,person:person.name});}}/>
   <label>Start<input key={currentRow.id+"-"+currentRow.start} type="time" aria-label="Assignment start" value={(fields.rowId===currentRow.id?fields.start:undefined)??(currentRow.start)} onChange={event=>keepRowField(currentRow.id,"start",event.target.value)} disabled={!canEdit||!writable}/></label>
   <label>End<input key={currentRow.id+"-"+currentRow.end} type="time" aria-label="Assignment end" value={(fields.rowId===currentRow.id?fields.end:undefined)??(currentRow.end)} onChange={event=>keepRowField(currentRow.id,"end",event.target.value)} disabled={!canEdit||!writable}/></label>
   {rowHoursDirty&&<button className="btn primary" disabled={!writable} onClick={()=>void saveRowHours(currentRow)}>Save shift</button>}
   {currentRow.function==="Cleaning"&&<label>Shift label / notes<input key={currentRow.id+"-"+(currentRow.notes??"")} maxLength={500} aria-label="Assignment notes" value={(fields.rowId===currentRow.id?fields.notes:undefined)??(currentRow.notes??"")} onChange={event=>keepRowField(currentRow.id,"notes",event.target.value)} disabled={!canEdit||!writable||rowHoursDirty} onBlur={event=>{if(event.target.value!==(currentRow.notes??""))void saveRow(currentRow,{notes:event.target.value}).then(saved=>{if(saved)recovery.forget(["notes"]);});}}/></label>}
   {canRemove&&currentRow.date>=today&&<button className="btn danger" disabled={!writable} onClick={()=>void remove(currentRow)}>Remove person</button>}
  </div>}{canEdit&&!protectedRow(currentRow)&&<small>Save both times together. Person and notes save separately.</small>}</section>}
  {canCreate&&<details className="responsibility-secondary"><summary>Copy previous week</summary><p>Copies only today-or-later assignments matching the selected week definitions and times. Past dates are skipped. Overlaps reject the whole copy.</p><button className="btn" disabled={!writable||!copyable.length} onClick={()=>void run(()=>runtime.addScheduleAssignments(copyable),"Previous week copied · saved.")}>Copy previous week · {department==="ALL"?"All House":department}</button></details>}
  {allowed("SCHEDULE_PUBLISH")&&!published&&<details className="responsibility-publish-check" open={showCoverage} onToggle={event=>setShowCoverage(event.currentTarget.open)}><summary>Coverage before sharing · {validation.blockers.length?validation.blockers.length+" to review":"ready"}</summary><div aria-label="Publish validation">{validation.blockers.map((issue,index)=><p key={index}>{issue.message}</p>)}{validation.warnings.map((issue,index)=><p key={"warning-"+index}>{issue.message}</p>)}{!validation.blockers.length&&<p>Required coverage and assignment integrity pass.</p>}</div></details>}
 </div>;
}
