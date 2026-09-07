"use client";
import {useState} from "react";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {EventDepartment,EventDepartmentWork,EventPlan} from "@/domain/tools";

const departments:EventDepartment[]=["Management","Front Desk","Bar","Cleaning","Maintenance","Activities","Night","Marketing","Owners","All"];
export function EventExecutionControls({eventId}:{eventId:string}){
 const {state,saveEventPlan}=useToolsRuntime();
 const event=state.calendarEvents.find(row=>row.id===eventId),plan=state.eventPlans.find(row=>row.eventId===eventId);
 const [department,setDepartment]=useState<EventDepartment>("Front Desk"),[task,setTask]=useState(""),[owner,setOwner]=useState(""),[daysBefore,setDaysBefore]=useState("0"),[note,setNote]=useState("");
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const definitionLocked=Boolean(event?.type==="ACTIVITY"&&plan?.activityStandardId);
 const save=async(next:EventPlan,success:string,clear=false)=>{
  if(busy||!plan)return;setBusy(true);setMessage("");
  const result=await saveEventPlan(next,plan);setMessage(result.ok?success:result.error);
  if(result.ok&&clear){setTask("");setOwner("");setNote("");}setBusy(false);
 };
 const add=()=>{if(!plan||!task.trim()||!owner.trim()||definitionLocked)return;const row:EventDepartmentWork={id:crypto.randomUUID(),department,task:task.trim(),owner:owner.trim(),daysBefore:Math.max(0,Number(daysBefore)||0),note:note.trim(),status:"OPEN"};void save({...plan,status:"DRAFT",departmentWork:[...(plan.departmentWork||[]),row]},"Department work saved. Review and publish the updated plan.",true);};
 if(!event)return null;
 return <section className="card" style={{marginTop:14,minWidth:0}}>
  <div className="cardhead"><h3>Department work · {event.title}</h3><span>{plan?.status||"PLAN REQUIRED"}</span></div>
  <p className="policy">This is the event selected above. Recorded task completion is separate from independent verification under an executable Standard.</p>
  {message&&<p role="status">{message}</p>}
  {!plan?<p>Save the event plan above first.</p>:<fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}}>
   {!definitionLocked&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,180px),1fr))",gap:8}}>
    <label>Department<select value={department} onChange={event=>setDepartment(event.target.value as EventDepartment)}>{departments.map(value=><option key={value}>{value}</option>)}</select></label>
    <label>Required outcome / task<input value={task} onChange={event=>setTask(event.target.value)}/></label>
    <label>Named owner<input value={owner} onChange={event=>setOwner(event.target.value)}/></label>
    <label>Days before event<input type="number" min="0" value={daysBefore} onChange={event=>setDaysBefore(event.target.value)}/></label>
    <label>Context<input value={note} onChange={event=>setNote(event.target.value)}/></label>
    <button className="btn primary" disabled={!task.trim()||!owner.trim()} onClick={add}>Add department work</button>
   </div>}
   {(plan.departmentWork||[]).map(row=><article key={row.id} style={{borderTop:"1px solid var(--line)",marginTop:12,paddingTop:12}}>
    <b>{row.department} · {row.task}</b><p>Owner: {row.owner||"Not assigned"} · T−{row.daysBefore??0} · {row.status}<br/>{row.note}</p>
    <div className="actions">{(["OPEN","BLOCKED","DONE"] as const).filter(status=>status!==row.status).map(status=><button key={status} className="btn" onClick={()=>void save({...plan,departmentWork:(plan.departmentWork||[]).map(item=>item.id===row.id?{...item,status}:item)},"Department work status saved.")}>{status==="OPEN"?"Reopen":status==="BLOCKED"?"Block":"Done"}</button>)}
     {!definitionLocked&&<button className="btn" onClick={()=>void save({...plan,status:"DRAFT",departmentWork:(plan.departmentWork||[]).filter(item=>item.id!==row.id)},"Definition removed from the draft. Review before publication.")}>Remove draft definition</button>}
    </div>
   </article>)}
   {!plan.departmentWork?.length&&<p>No department work has been defined.</p>}
  </fieldset>}
 </section>;
}
