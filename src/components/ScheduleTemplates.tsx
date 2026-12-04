"use client";

import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {useRef,useState} from "react";
import {useAccessSession} from "./AccessGate";
import {useToolsRuntime} from "./ToolsRuntime";
import {hasPermission} from "@/config/access/permissions";
import {ScheduleInlineRoster} from "./ScheduleInlineRoster";
import {scheduleFunctions,scheduleDuration,type ScheduleDepartment} from "@/domain/schedule-roster";
import {schedulePropertyId,scheduleTemplateError,templateSlotError,templateWeekFor,type ScheduleTemplate,type ScheduleTemplateSlot} from "@/domain/schedule-templates";

const weekdays=[{id:1,name:"Mon"},{id:2,name:"Tue"},{id:3,name:"Wed"},{id:4,name:"Thu"},{id:5,name:"Fri"},{id:6,name:"Sat"},{id:0,name:"Sun"}];
const newId=(prefix:string)=>`${prefix}-${crypto.randomUUID()}`;
const emptySlot=(order:number):ScheduleTemplateSlot=>({id:newId("SLOT"),department:"Front Desk",name:"",start:"08:00",end:"16:00",weekdays:[1,2,3,4,5],headcount:1,eligibleFunctions:["Front Desk"],required:true,severity:"BLOCK",order,archived:false});
const canAccessProperty=(properties:"ALL"|string[]|undefined)=>properties==="ALL"||properties?.includes(schedulePropertyId);

export function ScheduleTemplates({weekStart,department="ALL",showRoster=true}:{weekStart:string;department?:ScheduleDepartment;showRoster?:boolean}){
 const runtime=useToolsRuntime(),{state}=runtime,{profile}=useAccessSession();
 const permitted=(permission:Parameters<typeof hasPermission>[1])=>!!profile&&!!canAccessProperty(profile.properties)&&hasPermission(profile,permission);
 const canManage=permitted("SCHEDULE_TEMPLATE_MANAGE"),canApply=permitted("SHIFT_EDIT");
 const recovery=useStaffDraft('schedule-templates:'+schedulePropertyId+':'+weekStart+':'+department);
 const submitting=useRef(false);
 const [selection,setSelection]=staffDraftField<string|null>(recovery,'selection',null),[editor,setEditor]=staffDraftField<ScheduleTemplate|null>(recovery,'editor',null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 const templates=(state.scheduleTemplates??[]).filter(row=>row.propertyId===schedulePropertyId),snapshot=templateWeekFor(state,weekStart);
 const [newSlot,setNewSlot]=staffDraftField<ScheduleTemplateSlot|null>(recovery,'slot',null);
 const selectedId=selection??snapshot?.templateId??"";
 const run=async(action:()=>Promise<void>,feedback:string)=>{if(submitting.current)return;submitting.current=true;setBusy(true);try{await action();setError("");setMessage(feedback);}catch(reason){setError(reason instanceof Error?reason.message:"Nothing was saved. Please retry.");setMessage("");}finally{submitting.current=false;setBusy(false);}};
 const newTemplate=()=>{setEditor({id:newId("TEMPLATE"),propertyId:schedulePropertyId,name:"",description:"",archived:false,version:1,slots:[]});setError("");};
 const selected=templates.find(row=>row.id===selectedId);
 const slotTemplate=snapshot?templates.find(row=>row.id===snapshot.templateId):selected;
 const patchSlot=(slotId:string,patch:Partial<ScheduleTemplateSlot>)=>setEditor(current=>current?{...current,slots:current.slots.map(slot=>slot.id===slotId?{...slot,...patch}:slot)}:null);
 const ordered=(editor?.slots??[]).filter(slot=>!slot.archived).sort((left,right)=>left.order-right.order);
 const reorder=(slotId:string,direction:number)=>{if(!editor)return;const index=ordered.findIndex(slot=>slot.id===slotId),other=ordered[index+direction];if(!other)return;const ids=ordered.map(slot=>slot.id);[ids[index],ids[index+direction]]=[ids[index+direction],ids[index]];setEditor({...editor,slots:editor.slots.map(slot=>({...slot,order:ids.includes(slot.id)?ids.indexOf(slot.id):slot.order}))});};
 const save=()=>run(async()=>{if(!editor)return;const invalid=scheduleTemplateError(editor);if(invalid)throw new Error(invalid);await runtime.saveScheduleTemplate(editor);setSelection(editor.id);setEditor(null);},"Template saved. Existing weeks keep their applied version.");
 const saveNewSlot=()=>run(async()=>{
  if(!newSlot||!slotTemplate)throw new Error("Choose a template first.");
  const invalid=templateSlotError(newSlot);if(invalid)throw new Error(invalid);
  if(snapshot&&canApply)await runtime.addScheduleTemplateSlot(snapshot.id,newSlot);
  else await runtime.saveScheduleTemplate({...slotTemplate,slots:[...slotTemplate.slots,newSlot]});
  setNewSlot(null);
 },"Responsibility slot saved. Existing assignments and historical weeks preserved.");
 return <section className="schedule-template-section card" aria-label="Schedule templates">
  <header className="schedule-template-toolbar"><div><h2>Responsibility roster</h2><p>Day × responsibility × person. Changes save to the canonical schedule.</p></div>{canManage&&<button className="btn" disabled={busy} onClick={newTemplate}>+ Create template</button>}</header>
  <div className="schedule-template-toolbar"><label>Template<select aria-label="Schedule template" value={selectedId} onChange={event=>setSelection(event.target.value)}><option value="">Choose a template</option>{templates.map(template=><option key={template.id} value={template.id} disabled={template.archived}>{template.name} · v{template.version}{template.archived?" · archived":""}</option>)}</select></label>
   {canApply&&<button className="btn primary" disabled={busy||!selected||selected.archived||snapshot?.published||state.schedulePublications?.[weekStart]?.status==="PUBLISHED"} onClick={()=>void run(()=>runtime.applyScheduleTemplate(selectedId,weekStart,schedulePropertyId),snapshot?"Template explicitly reapplied. Existing shifts retained; expectations updated.":"Template applied. Empty positions are ready for people.")}>{snapshot?"Reapply template to this draft":"Apply template"}</button>}
   {canManage&&selected&&<><button className="btn" disabled={busy} onClick={()=>{setEditor(structuredClone(selected));setError("");}}>Edit template</button><button className="btn" disabled={busy} onClick={()=>{setEditor({...structuredClone(selected),id:newId("TEMPLATE"),name:`${selected.name} copy`,version:1,archived:false,slots:selected.slots.map(slot=>({...slot,id:newId("SLOT")}))});setError("");}}>Duplicate template</button><button className="btn" disabled={busy||selected.archived} onClick={()=>void run(()=>runtime.saveScheduleTemplate({...selected,archived:true}),"Template archived. Applied weeks and history remain available.")}>Archive template</button></>}
  </div>
  {recovery.error&&<p role="alert">{recovery.error}</p>}{error&&<div className="schedule-blockers" role="alert"><b>Change rejected · nothing saved</b><p>{error}</p></div>}
  {message&&!error&&<p className="schedule-notice" role="status">{message}</p>}
  {!snapshot&&<p>No template applied to this week. Custom shifts and Copy previous week remain available.</p>}
  {canManage&&slotTemplate&&!slotTemplate.archived&&<button className="btn inline-add-slot" disabled={busy||!!snapshot?.published} onClick={()=>{setNewSlot(emptySlot(slotTemplate.slots.length));setError("");}}>+ Add slot</button>}
  {newSlot&&slotTemplate&&<form className="inline-new-slot" aria-label="Add responsibility slot" onSubmit={event=>{event.preventDefault();void saveNewSlot();}}>
   <h3>Add slot to {slotTemplate.name}{snapshot&&canApply?" and this draft week":" for future weeks"}</h3>
   <p>Existing weeks keep their structure. This adds a reusable responsibility, not another shift system.</p>
   <div className="formgrid">
    <label>Slot name<input aria-label="New slot name" value={newSlot.name} onChange={event=>setNewSlot({...newSlot,name:event.target.value})}/></label>
    <label>Department / function<select aria-label="New slot department" value={newSlot.department} onChange={event=>setNewSlot({...newSlot,department:event.target.value as ScheduleTemplateSlot["department"],eligibleFunctions:[event.target.value as ScheduleTemplateSlot["department"]]})}>{scheduleFunctions.map(fn=><option key={fn}>{fn}</option>)}</select></label>
    <label>Start<input aria-label="New slot start" type="time" value={newSlot.start} onChange={event=>setNewSlot({...newSlot,start:event.target.value})}/></label>
    <label>End<input aria-label="New slot end" type="time" value={newSlot.end} onChange={event=>setNewSlot({...newSlot,end:event.target.value})}/></label>
    <label>Required headcount<input aria-label="New slot headcount" type="number" min="1" step="1" value={newSlot.headcount} onChange={event=>setNewSlot({...newSlot,headcount:Number(event.target.value)})}/></label>
    <label>Staff / volunteer<select aria-label="New slot staff eligibility" value={newSlot.eligibleStaffType??""} onChange={event=>setNewSlot({...newSlot,eligibleStaffType:event.target.value?event.target.value as "STAFF"|"VOLUNTEER":undefined})}><option value="">Staff or volunteer</option><option value="STAFF">Staff only</option><option value="VOLUNTEER">Volunteer only</option></select></label>
    <label>Coverage severity<select aria-label="New slot severity" value={newSlot.severity} onChange={event=>setNewSlot({...newSlot,severity:event.target.value as ScheduleTemplateSlot["severity"]})}><option value="BLOCK">BLOCK</option><option value="WARN">WARN</option><option value="INFORM">INFORM</option></select></label>
    <label><input type="checkbox" checked={newSlot.required} onChange={event=>setNewSlot({...newSlot,required:event.target.checked})}/>Required responsibility</label>
   </div>
   <fieldset className="schedule-template-choices"><legend>Days active</legend>{weekdays.map(day=><label key={day.id}><input aria-label={`New slot ${day.name}`} type="checkbox" checked={newSlot.weekdays.includes(day.id)} onChange={event=>setNewSlot({...newSlot,weekdays:event.target.checked?[...newSlot.weekdays,day.id]:newSlot.weekdays.filter(id=>id!==day.id)})}/>{day.name}</label>)}</fieldset>
   <fieldset className="schedule-template-choices"><legend>Eligible functions</legend>{scheduleFunctions.map(fn=><label key={fn}><input aria-label={`New slot eligible ${fn}`} type="checkbox" checked={newSlot.eligibleFunctions.includes(fn)} onChange={event=>setNewSlot({...newSlot,eligibleFunctions:event.target.checked?[...newSlot.eligibleFunctions,fn]:newSlot.eligibleFunctions.filter(value=>value!==fn)})}/>{fn}</label>)}</fieldset>
   <div className="actions"><button className="btn" type="button" disabled={busy} onClick={()=>setNewSlot(null)}>Cancel slot</button><button className="btn primary" type="submit" disabled={busy}>Save responsibility slot</button></div>
  </form>}
  {snapshot&&<><p><b>Applied: {snapshot.templateName} · v{snapshot.templateVersion}</b> · {snapshot.published?"Frozen published structure":"Week snapshot"}{snapshot.templateVersion!==templates.find(row=>row.id===snapshot.templateId)?.version?" · source has since changed":""}</p>
   {showRoster&&<ScheduleInlineRoster key={snapshot.id} snapshot={snapshot} department={department}/>}</>}
  {editor&&canManage&&<div className="schedule-editor-scrim"><section className="schedule-editor schedule-template-editor" role="dialog" aria-modal="true" aria-label="Schedule template builder">
   <div className="drawerhead"><h2>Schedule template builder</h2><button className="close" aria-label="Close template builder" disabled={busy} onClick={()=>setEditor(null)}>×</button></div>
   <div className="formgrid"><label>Template name<input aria-label="Template name" value={editor.name} onChange={event=>setEditor({...editor,name:event.target.value})}/></label><label>Property<select aria-label="Template property" value={editor.propertyId} disabled><option value={schedulePropertyId}>Apapacho</option></select></label><label className="wide">Description<textarea aria-label="Template description" value={editor.description} onChange={event=>setEditor({...editor,description:event.target.value})}/></label><label><input type="checkbox" checked={editor.archived} onChange={event=>setEditor({...editor,archived:event.target.checked})}/>Archived template</label></div>
   <p>Only active slots appear in future applications. Saved weeks keep a copy of their version. Eligibility comes from canonical Work Profiles.</p>
   {ordered.map((slot,index)=><fieldset className="schedule-template-slot" key={slot.id}><legend>Slot {index+1}</legend><div className="formgrid">
    <label>Slot name<input aria-label={`Slot ${index+1} name`} value={slot.name} onChange={event=>patchSlot(slot.id,{name:event.target.value})}/></label>
    <label>Department<select aria-label={`Slot ${index+1} department`} value={slot.department} onChange={event=>patchSlot(slot.id,{department:event.target.value as ScheduleTemplateSlot["department"],eligibleFunctions:[event.target.value as ScheduleTemplateSlot["department"]]})}>{scheduleFunctions.map(fn=><option key={fn}>{fn}</option>)}</select></label>
    <label>Start<input aria-label={`Slot ${index+1} start`} type="time" value={slot.start} onChange={event=>patchSlot(slot.id,{start:event.target.value})}/></label><label>End<input aria-label={`Slot ${index+1} end`} type="time" value={slot.end} onChange={event=>patchSlot(slot.id,{end:event.target.value})}/><small>{slot.end<slot.start?"Ends next day":scheduleDuration(slot)===null?"Invalid duration":"Same day"}</small></label>
    <label>Required headcount<input aria-label={`Slot ${index+1} headcount`} type="number" min="1" step="1" value={slot.headcount} onChange={event=>patchSlot(slot.id,{headcount:Number(event.target.value)})}/></label>
    <label>Staff eligibility<select aria-label={`Slot ${index+1} staff eligibility`} value={slot.eligibleStaffType??""} onChange={event=>patchSlot(slot.id,{eligibleStaffType:event.target.value?event.target.value as "STAFF"|"VOLUNTEER":undefined})}><option value="">Staff or volunteer</option><option value="STAFF">Staff only</option><option value="VOLUNTEER">Volunteer only</option></select></label>
    <label>Coverage severity<select aria-label={`Slot ${index+1} severity`} value={slot.severity} onChange={event=>patchSlot(slot.id,{severity:event.target.value as ScheduleTemplateSlot["severity"]})}><option value="BLOCK">BLOCK · prevents publish if required</option><option value="WARN">WARN · visible warning</option><option value="INFORM">INFORM · information only</option></select></label>
    <label><input aria-label={`Slot ${index+1} required`} type="checkbox" checked={slot.required} onChange={event=>patchSlot(slot.id,{required:event.target.checked})}/>Required slot</label>
   </div><fieldset className="schedule-template-choices"><legend>Active weekdays</legend><div className="actions"><button className="btn" onClick={()=>patchSlot(slot.id,{weekdays:[1,2,3,4,5]})}>Weekdays</button><button className="btn" onClick={()=>patchSlot(slot.id,{weekdays:[6,0]})}>Weekends</button><button className="btn" onClick={()=>patchSlot(slot.id,{weekdays:[1,2,3,4,5,6,0]})}>Every day</button></div>{weekdays.map(day=><label key={day.id}><input type="checkbox" aria-label={`Slot ${index+1} ${day.name}`} checked={slot.weekdays.includes(day.id)} onChange={event=>patchSlot(slot.id,{weekdays:event.target.checked?[...slot.weekdays,day.id]:slot.weekdays.filter(value=>value!==day.id)})}/>{day.name}</label>)}</fieldset>
   <fieldset className="schedule-template-choices"><legend>Eligible Work Profile functions (any selected, plus department qualification)</legend>{scheduleFunctions.map(fn=><label key={fn}><input type="checkbox" aria-label={`Slot ${index+1} eligible ${fn}`} checked={slot.eligibleFunctions.includes(fn)} onChange={event=>patchSlot(slot.id,{eligibleFunctions:event.target.checked?[...slot.eligibleFunctions,fn]:slot.eligibleFunctions.filter(value=>value!==fn)})}/>{fn}</label>)}</fieldset>
   <div className="actions"><button className="btn" disabled={index===0} onClick={()=>reorder(slot.id,-1)}>Move slot up</button><button className="btn" disabled={index===ordered.length-1} onClick={()=>reorder(slot.id,1)}>Move slot down</button><button className="btn" onClick={()=>patchSlot(slot.id,{archived:true})}>Archive slot</button></div></fieldset>)}
   {editor.slots.some(slot=>slot.archived)&&<details><summary>Archived slots</summary>{editor.slots.filter(slot=>slot.archived).map(slot=><p key={slot.id}>{slot.name||"Unnamed slot"} <button className="btn" onClick={()=>patchSlot(slot.id,{archived:false})}>Restore slot</button></p>)}</details>}
   {error&&<div role="alert" className="schedule-blockers">{error}</div>}
   <div className="actions"><button className="btn" disabled={busy} onClick={()=>setEditor({...editor,slots:[...editor.slots,emptySlot(editor.slots.length)]})}>+ Add template slot</button><button className="btn" disabled={busy} onClick={()=>setEditor(null)}>Cancel template</button><button className="btn primary" disabled={busy} onClick={()=>void save()}>{busy?"Saving template…":"Save template"}</button></div>
  </section></div>}
 </section>;
}
