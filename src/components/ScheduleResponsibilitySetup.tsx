"use client";

import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {useState,useEffect,useRef} from "react";
import {useToolsRuntime} from "./ToolsRuntime";
import {earliestResponsibilityWeek, isUnconfiguredBarResponsibility, latestResponsibilities, pendingBarResponsibilities, type ResponsibilityInput, type ScheduleResponsibilityDefinition} from "@/domain/schedule-responsibility-definitions";
import {occurrenceName} from "@/domain/schedule-columns";
import {addScheduleDays,monday,weekStartForDate} from "@/domain/schedule-roster";
import type {ToolFunction} from "@/domain/tools";
import {previewRecurringStaffing} from '@/domain/schedule-recurring-staffing';

import {ScheduleSaveError} from '@/lib/schedule-save-recovery';

const days = [[1,"Mon"],[2,"Tue"],[3,"Wed"],[4,"Thu"],[5,"Fri"],[6,"Sat"],[0,"Sun"]] as const;
export function ScheduleResponsibilitySetup({selectedDate,department, weekStart, today, canManage, canOneDay, canEditOneDay, canRemoveOneDay, writable, onSaved, developmentAmendments=false, canApplyRecurring=false}: {
  department: ToolFunction; weekStart: string; today: string; canManage: boolean; canOneDay: boolean;
  canEditOneDay: boolean; canRemoveOneDay: boolean; writable: boolean; onSaved: (week: string, message: string) => void;
  developmentAmendments?: boolean;
  selectedDate?: string;
  canApplyRecurring?: boolean;
}) {
  const runtime = useToolsRuntime();
  const recovery=useStaffDraft('schedule-responsibilities:'+department+':'+weekStart);
  const [open,setOpen]=staffDraftField(recovery,'open',false),[form,setForm]=staffDraftField<ResponsibilityInput|null>(recovery,'form',null);
  const [extra,setExtra]=staffDraftField<{duty:string;post:string}|null>(recovery,'event-shift',null);
  const eventShift=!!extra&&form?.oneDay&&!form.responsibilityId;
  const [saving,setSaving] = useState(false), [error,setError] = useState("");
  const pendingCompletion=useRef<{kind:'FORM'|'STAFFING';week:string;message:string}|null>(null);
  useEffect(()=>{if(runtime.scheduleSave?.phase!=='CONFIRMED'||!pendingCompletion.current)return;const saved=pendingCompletion.current;pendingCompletion.current=null;setError('');if(saved.kind==='FORM'){setForm(null);setOpen(false)}else setStaffingPreview(null);onSaved(saved.week,saved.message)},[runtime.scheduleSave?.phase,onSaved]);
  const [staffingPreview,setStaffingPreview]=useState<ReturnType<typeof previewRecurringStaffing>|null>(null);
  const pendingIds = new Set(pendingBarResponsibilities(runtime.state).map(row => row.responsibilityId));
  const definitions = latestResponsibilities(runtime.state).filter(row => row.slot.department === department &&
    (!isUnconfiguredBarResponsibility(row) || pendingIds.has(row.responsibilityId)));
  const pending = definitions.filter(isUnconfiguredBarResponsibility);
  const recurring = definitions.filter(row => !row.oneDay && !isUnconfiguredBarResponsibility(row));
  const oneDays = definitions.filter(row => row.oneDay && row.effectiveFrom >= today && weekStartForDate(row.effectiveFrom) === weekStart);
  const minimum = form && !form.responsibilityId && (form.dailyHours || developmentAmendments && department === "Management") ? monday() : earliestResponsibilityWeek(runtime.state, form?.responsibilityId);
  const edit = (prior?: ScheduleResponsibilityDefinition, oneDay = false, deactivate = false, duty?:string) => {
    setExtra(duty?{duty,post:"1"}:null);
    const dailyHours = prior?.slot.dailyHours ?? (!prior && !oneDay && department === "Cleaning" ? true : undefined);
    const effective = oneDay ? prior?.effectiveFrom ?? (selectedDate && selectedDate>=today ? selectedDate : weekStart > today ? weekStart : today) : [weekStart, !prior && (dailyHours || developmentAmendments && department === "Management") ? monday() : earliestResponsibilityWeek(runtime.state, prior?.responsibilityId)].sort().at(-1)!;
    setError(""); setOpen(true); setForm({responsibilityId: prior?.responsibilityId, expectedRevision: prior?.revision,
      department, name: prior?.slot.name ?? "", start: prior?.slot.start ?? "", end: prior?.slot.end ?? "", headcount:prior?.slot.headcount ?? 1,
      weekdays: prior?.slot.weekdays ?? [0,1,2,3,4,5,6], effectiveFrom: prior && isUnconfiguredBarResponsibility(prior) ? "" : effective, oneDay, active: !deactivate, ...(dailyHours ? {dailyHours:true} : {}), ...(prior?.slot.weekdayHours ? {weekdayHours:structuredClone(prior.slot.weekdayHours)} : {}), ...(prior?.recurringPersonId ? {recurringPersonId:prior.recurringPersonId} : {})});
  };
  const save = async () => {
    if (!form || saving || !writable) return;
    setSaving(true); setError("");
    try {
      const position=eventShift&&extra?occurrenceName([form.name.trim(),extra.duty==="Terrace"?"Terrace "+extra.post:extra.duty].filter(Boolean).join(" · "),form.effectiveFrom):form.name;
      if(eventShift&&weekStartForDate(form.effectiveFrom)!==weekStart)throw Error("Choose a date in the selected week.");
      if(eventShift&&extra?.duty!=="Terrace"&&!form.name.trim())throw Error("Enter an event name.");
      if(eventShift)await runtime.saveResponsibilityDefinition({...form,name:position});
      else if (developmentAmendments && department === "Management") await runtime.saveResponsibilityDefinition(form, true);
      else await runtime.saveResponsibilityDefinition(form);
      const message = eventShift?position+" · Open shift saved. Select Add shift to assign a person.":`${form.name} ${form.active ? "saved" : "deactivated"} · ${form.oneDay ? "for" : "from"} ${form.effectiveFrom}.`;
      onSaved(weekStartForDate(form.effectiveFrom), message); setForm(null); setOpen(false);
     } catch (failure) {if(failure instanceof ScheduleSaveError&&failure.uncertain)pendingCompletion.current={kind:'FORM',week:weekStartForDate(form.effectiveFrom),message:form.name+' saved and confirmed after checking.'};setError(failure instanceof Error ? failure.message : "Not saved. Please retry.");}
    finally {setSaving(false);}
  };
  const ready = writable && !saving;
  const reviewStaffing=(id:string)=>{setError('');try{setStaffingPreview(previewRecurringStaffing(runtime.state,weekStart,id));}catch(e){setStaffingPreview(null);setError(e instanceof Error?e.message:'Repeating staffing is unavailable.');}};
  const applyStaffing=async()=>{if(!staffingPreview||!ready)return;setSaving(true);setError('');try{await runtime.applyRecurringStaffing(staffingPreview.command);setStaffingPreview(null);onSaved(weekStart,'Repeating staffing saved for the selected week · existing assignments and publication preserved.');}catch(e){if(e instanceof ScheduleSaveError&&e.uncertain)pendingCompletion.current={kind:'STAFFING',week:weekStart,message:'Repeating staffing confirmed after checking; publication unchanged.'};setError(e instanceof Error?e.message:'Not saved. Review the selected week before retrying.');}finally{setSaving(false);}};
  if (!canManage && !canOneDay && !canEditOneDay) return null;
  return <section className="responsibility-setup" aria-label="Responsibility setup">
    <div className="responsibility-setup-actions">
      {canManage && <button className="btn" disabled={!ready} onClick={() => recurring.length ? (setOpen(!open),setForm(null),setError("")) : edit()}>{recurring.length ? "Edit responsibilities" : "+ Add responsibility"}</button>}
      {canOneDay && <button className="btn" disabled={!ready} onClick={() => edit(undefined,true)} title="Add a shift for one date only">+ One-day responsibility</button>}
      {canOneDay&&canEditOneDay&&["Bar","Front Desk","Activities"].includes(department)&&
        <button className="btn" disabled={!ready||!!form} onClick={()=>edit(undefined,true,false,department==="Bar"?"Terrace":department==="Front Desk"?"Check-in":"Event")}>+ Event or terrace shift</button>}
      {canOneDay&&<small>Save a position, then select Add shift to assign a person.</small>}
      {!open && oneDays.filter(row => row.active).map(row => <button className="btn" disabled={!canEditOneDay || !ready} key={row.id} onClick={() => edit(row,true)}>Edit {row.slot.name} · {row.effectiveFrom}</button>)}
    </div>
    {canApplyRecurring&&definitions.filter(row=>row.active&&!row.oneDay&&row.recurringPersonId).map(row=><div key={'repeat-'+row.id}><p><b>{row.slot.name}</b> · Repeating person: {runtime.state.people.find(p=>p.id===row.recurringPersonId)?.name??'Unavailable'}. Saved pattern; people are assigned only when you apply a selected week.</p><button className="btn" disabled={!ready} onClick={()=>reviewStaffing(row.responsibilityId)}>Review repeating staffing · {row.slot.name}</button></div>)}
    {staffingPreview&&<section aria-label="Selected-week repeating staffing preview"><h3>Apply to selected week · {staffingPreview.command.week}</h3><p>{staffingPreview.person.name} · {staffingPreview.additions} shifts to add · {staffingPreview.rows.length-staffingPreview.additions} existing shifts kept. Dated hours stay unchanged. This does not publish the week, assign other weeks or prove attendance.</p><ul>{staffingPreview.rows.map(row=><li key={row.id}>{row.date} · {row.start}–{row.end} · {row.person}</li>)}</ul><button className="btn primary" disabled={!ready} onClick={()=>void applyStaffing()}>Apply to this week</button><button className="btn" disabled={!ready} onClick={()=>setStaffingPreview(null)}>Cancel application</button></section>}
    {!form&&error&&<p role="alert">{runtime.scheduleSave?.phase==='UNCONFIRMED'?'Save unconfirmed':'Not saved'} · {error}</p>}
    {!form && canManage && pending.length > 0 && <div className="responsibility-setup-list" aria-label="Responsibilities awaiting hours">
      {pending.map(row => <div key={row.id}><span><b>{row.slot.name}</b> · Hours not set · Not scheduled</span>
        <button className="btn" disabled={!ready} onClick={() => edit(row)}>Set days and hours · {row.slot.name}</button>
      </div>)}
    </div>}
    {open && !form && <div className="responsibility-setup-list">
      <p>Recurring responsibilities · already scheduled weeks keep their saved definitions.</p>
      {recurring.map(row => <div key={row.id}><span><b>{row.slot.name}</b> · {row.slot.dailyHours?"Daily hours · set each date":row.slot.start+"–"+row.slot.end} · {row.active ? `from ${row.effectiveFrom}` : `inactive from ${row.effectiveFrom}`}</span>
        <button className="btn" disabled={!ready} onClick={() => edit(row)}>Edit {row.slot.name}</button>
        {row.active && <button className="btn" disabled={!ready} onClick={() => edit(row,false,true)}>Deactivate {row.slot.name}</button>}
      </div>)}
      <button className="btn" disabled={!ready} onClick={() => edit()}>+ Add responsibility</button>
      <button className="btn" onClick={() => setOpen(false)}>Close</button>
    </div>}
    {form && <form aria-label={form.oneDay ? "One-day responsibility" : "Edit responsibility"} onSubmit={event => {event.preventDefault(); void save();}}>
      <h2>{eventShift?"Event or terrace shift · "+department:!form.active ? "Deactivate responsibility" : form.oneDay ? "One-day responsibility" : form.responsibilityId ? "Edit responsibility" : "Add responsibility"}</h2>
      <div className="responsibility-fields">
        {eventShift&&extra&&<>
          <label>Duty<select aria-label="Shift duty" value={extra.duty} disabled={!ready} onChange={event=>setExtra({...extra,duty:event.target.value})}>
            <option>Event</option><option>Tour</option><option>Check-in</option><option>Terrace</option>
          </select></label>
          {extra.duty==="Terrace"&&<label>Terrace post<input required type="number" min="1" step="1" aria-label="Terrace post" value={extra.post} disabled={!ready} onChange={event=>setExtra({...extra,post:event.target.value})}/></label>}
        </>}
        <label>{eventShift?extra?.duty==="Terrace"?"Event name (optional)":"Event name":"Responsibility name"}<input required={!eventShift||extra?.duty!=="Terrace"} maxLength={eventShift?86:120} aria-label={eventShift?"Event name":"Responsibility name"} value={form.name} disabled={!ready || !form.active} onChange={event => setForm({...form,name:event.target.value})}/></label>
        {!form.dailyHours&&<><label>Start time<input required type="time" aria-label="Responsibility start" value={form.start} disabled={!ready || !form.active} onChange={event => setForm({...form,start:event.target.value})}/></label>
        <label>End time<input required type="time" aria-label="Responsibility end" value={form.end} disabled={!ready || !form.active} onChange={event => setForm({...form,end:event.target.value})}/></label></>}
        {department==="Bar"&&<label>Positions<input required type="number" min={1} max={Math.max(2,definitions.find(row=>row.responsibilityId===form.responsibilityId)?.slot.headcount??1)} step={1} aria-label="Responsibility positions" value={form.headcount??1} disabled={!ready||!form.active} onChange={event=>setForm({...form,headcount:Number(event.target.value)})}/></label>}
        <label>{form.oneDay ? "Date" : "Effective from"}<input required type="date" aria-label="Responsibility effective from" min={eventShift&&weekStart>today?weekStart:form.oneDay ? today : minimum} max={eventShift?addScheduleDays(weekStart,6):undefined} value={form.effectiveFrom} disabled={!ready || form.oneDay && !!form.responsibilityId} onChange={event => setForm({...form,effectiveFrom:event.target.value})}/></label>
      </div>
      {department==="Bar"&&<p>Use one or two positions for shared coverage. Assign people separately. An end time earlier than the start finishes the next day.</p>}
      {!form.oneDay && <fieldset><legend>Days it applies</legend>{days.map(([day,label]) => <label key={day}><input type="checkbox" checked={form.weekdays.includes(day)} disabled={!ready || !form.active} onChange={event => setForm({...form,weekdays:event.target.checked ? [...form.weekdays,day] : form.weekdays.filter(value => value !== day),...(form.weekdayHours ? {weekdayHours:Object.fromEntries(Object.entries(form.weekdayHours).filter(([key]) => Number(key)!==day))} : {})})}/>{label}</label>)}</fieldset>}
      {!form.oneDay && department === "Management" && <fieldset><legend>Recurring weekday hours</legend><p>These hours repeat in future weeks. Assign people to each saved week separately; this does not record attendance.</p>{days.filter(([day])=>form.weekdays.includes(day)).map(([day,label])=><div className="responsibility-fields" key={day}><label>{label} start<input type="time" required aria-label={`${label} recurring start`} value={form.weekdayHours?.[day]?.start??form.start} disabled={!ready||!form.active} onChange={event=>setForm({...form,weekdayHours:{...form.weekdayHours,[day]:{start:event.target.value,end:form.weekdayHours?.[day]?.end??form.end}}})}/></label><label>{label} end<input type="time" required aria-label={`${label} recurring end`} value={form.weekdayHours?.[day]?.end??form.end} disabled={!ready||!form.active} onChange={event=>setForm({...form,weekdayHours:{...form.weekdayHours,[day]:{start:form.weekdayHours?.[day]?.start??form.start,end:event.target.value}}})}/></label></div>)}</fieldset>}
      {!form.oneDay&&department==='Management'&&<label>Repeating person<select aria-label="Repeating Management person" value={form.recurringPersonId??''} disabled={!ready||!form.active||!canApplyRecurring} onChange={event=>setForm({...form,recurringPersonId:event.target.value||undefined})}><option value="">No repeating person</option>{runtime.state.people.filter(p=>p.active&&p.functions.includes('Management')).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><small>Saved with this effective date. Review and apply one week to create its planned shifts; no automatic publication or background assignments.</small></label>}
      {!form.responsibilityId && !form.oneDay && department === "Management" && developmentAmendments && <p>DEVELOPMENT · A new Management position may begin this Monday. Existing positions, shifts and publication history stay unchanged. Past planned shifts retain their actual recording time.</p>}
      <p>{eventShift?"Staff hours only. The Calendar stays unchanged. Use a separate terrace post number for each extra shift.":form.dailyHours ? `Reusable Housekeeping position from ${form.effectiveFrom}. Set hours separately for each date. Blank days are not scheduled; hours and assignments do not repeat into future weeks.` : form.oneDay ? "This date only. It does not change recurring responsibilities." : `Choose a Monday on or after ${minimum}. Earlier and already scheduled weeks stay unchanged.`}</p>
      {error && <p role="alert">{runtime.scheduleSave?.phase==='UNCONFIRMED'?'Save unconfirmed':'Not saved'} · {error}</p>}
      <button className="btn primary" type="submit" disabled={!ready}>{saving ? "Saving…" : eventShift?"Save open shift":"Save"}</button>
      {form.oneDay && form.responsibilityId && canRemoveOneDay && form.active && <button className="btn" type="button" disabled={!ready} onClick={() => setForm({...form,active:false})}>Deactivate this day</button>}
      <button className="btn" type="button" disabled={saving} onClick={() => {setForm(null);setOpen(false);setError("");}}>Cancel</button>
    </form>}
  </section>;
}
