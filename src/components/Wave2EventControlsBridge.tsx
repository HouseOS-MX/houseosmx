"use client";

import {createPortal} from "react-dom";
import {useEffect,useState} from "react";
import {usePathname} from "next/navigation";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {EventDepartment,EventDepartmentWork,EventPlan} from "@/domain/tools";

const departments:EventDepartment[]=["Management","Front Desk","Bar","Cleaning","Maintenance","Activities","Night","Marketing","Owners","All"];
const activityKey=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const tiny:React.CSSProperties={fontSize:9,letterSpacing:".09em",textTransform:"uppercase",opacity:.62};
const card:React.CSSProperties={border:"1px solid var(--line,#c8c3b9)",borderRadius:16,background:"var(--paper,#f6f3ed)",padding:15};

function useHost(pathname:string){
 const [host,setHost]=useState<HTMLElement|null>(null);
 useEffect(()=>{if(pathname!=="/tools/events"){setHost(null);return;}let mounted=true,frame=0;const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(!mounted)return;const base=document.querySelector<HTMLElement>(".tools-page .tool-grid");if(!base)return;let node=document.querySelector<HTMLElement>("[data-wave2-event-controls-host]");if(!node){node=document.createElement("div");node.dataset.wave2EventControlsHost="true";node.style.marginTop="14px";const wave2=document.querySelector<HTMLElement>("[data-wave2-host]");if(wave2)wave2.insertAdjacentElement("beforebegin",node);else base.insertAdjacentElement("afterend",node);}setHost(node);});};locate();const observer=new MutationObserver(locate);observer.observe(document.body,{childList:true,subtree:true});return()=>{mounted=false;cancelAnimationFrame(frame);observer.disconnect();document.querySelector("[data-wave2-event-controls-host]")?.remove();}},[pathname]);
 return host;
}

export function Wave2EventControlsBridge({selectedEventId}:{selectedEventId:string}){
 const pathname=usePathname(),host=useHost(pathname),{state,saveEventPlan}=useToolsRuntime();
 const event=state.calendarEvents.find(row=>row.id===selectedEventId)||null;
 const plan=event?state.eventPlans.find(row=>row.eventId===event.id)||null:null;
 const [department,setDepartment]=useState<EventDepartment>("Management"),[task,setTask]=useState(""),[owner,setOwner]=useState(""),[daysBefore,setDaysBefore]=useState("7"),[note,setNote]=useState("");
 const activityStandard=event?.type==="ACTIVITY"?state.standards.find(row=>row.status==="PUBLISHED"&&row.area==="Activities"&&row.activityDefinition&&(row.id===event.activityStandardId||row.id===plan?.activityStandardId||row.activityDefinition.activityKey===activityKey(event.title)))||null:null;
 const definitionLocked=Boolean(event?.type==="ACTIVITY"&&activityStandard);
 const saveDefinition=(next:EventPlan)=>{if(!definitionLocked)saveEventPlan({...next,status:"DRAFT"})};
 const addWork=()=>{if(!plan||!task.trim()||definitionLocked)return;const row:EventDepartmentWork={id:`work-${plan.eventId}-${Date.now()}`,department,task:task.trim(),owner:owner.trim()||undefined,daysBefore:Math.max(0,Number(daysBefore)||0),note:note.trim()||undefined,status:"OPEN"};saveDefinition({...plan,departmentWork:[...(plan.departmentWork||[]),row]});setTask("");setOwner("");setNote("")};
 const setWorkStatus=(id:string,status:EventDepartmentWork["status"])=>{if(plan)saveEventPlan({...plan,departmentWork:(plan.departmentWork||[]).map(row=>row.id===id?{...row,status}:row)})};
 const removeWork=(id:string)=>{if(plan&&!definitionLocked)saveDefinition({...plan,departmentWork:(plan.departmentWork||[]).filter(row=>row.id!==id)})};
 if(!host||event?.type!=="ACTIVITY")return null;
 return createPortal(<section style={{display:"grid",gap:10}}>
  <div style={{...card,borderWidth:2}}><div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"flex-start",flexWrap:"wrap"}}><div><div style={tiny}>PROGRAM PLANNING</div><h2 style={{margin:"4px 0",fontSize:21}}>Department work</h2><p style={{fontSize:11,margin:0,opacity:.72}}>Define occurrence work here. Actual performance and learning are recorded after execution in Event Command.</p></div><strong>{event.title}</strong></div>{definitionLocked&&activityStandard&&<div style={{...card,marginTop:10,background:"var(--paper2,#eeebe3)"}}><b style={{fontSize:11}}>STANDARD-CONTROLLED · {activityStandard.title} v{activityStandard.version}</b><p style={{fontSize:9,margin:"4px 0 0",opacity:.65}}>The required work below may be completed, blocked or reopened for this occurrence. Adding, removing or redefining requirements requires a new Activity Standard version.</p></div>}</div>
  {!plan?<div style={card}><b>{event.title}</b><p style={{fontSize:11}}>Create/save its plan above first. For a standardized Activity, apply the published Activity Standard to this occurrence before execution.</p></div>:<div style={{...card,display:"grid",gap:10}}>
   <div><div style={tiny}>DEPARTMENT CONSEQUENCES</div><h3 style={{margin:"3px 0"}}>Who has to do what, by when?</h3></div>
   {!definitionLocked&&<div style={{display:"grid",gridTemplateColumns:"130px 85px minmax(190px,1fr) 150px minmax(160px,1fr) auto",gap:7,alignItems:"end"}}><label><span style={tiny}>Department</span><select value={department} onChange={e=>setDepartment(e.target.value as EventDepartment)}>{departments.map(value=><option key={value}>{value}</option>)}</select></label><label><span style={tiny}>T-minus</span><input type="number" min="0" value={daysBefore} onChange={e=>setDaysBefore(e.target.value)}/></label><label><span style={tiny}>Required outcome / task</span><input value={task} onChange={e=>setTask(e.target.value)} placeholder="Drink special and stock confirmed"/></label><label><span style={tiny}>Owner</span><input value={owner} onChange={e=>setOwner(e.target.value)} placeholder="Kath"/></label><label><span style={tiny}>Note</span><input value={note} onChange={e=>setNote(e.target.value)} placeholder="Optional context"/></label><button className="btn primary" disabled={!task.trim()} onClick={addWork}>Add</button></div>}
   {(plan.departmentWork||[]).length?<div>{(plan.departmentWork||[]).map(row=><div key={row.id} style={{display:"grid",gridTemplateColumns:"110px minmax(0,1fr) auto",gap:9,alignItems:"center",padding:"8px 0",borderTop:"1px solid var(--line,#d3cec5)"}}><div><b style={{fontSize:10}}>{row.department}</b><div style={tiny}>T-{row.daysBefore??0} · {row.status}</div></div><div><b style={{fontSize:11}}>{row.task}</b><p style={{fontSize:9,margin:"2px 0 0",opacity:.65}}>{row.owner?`Owner ${row.owner}`:"Owner not assigned"}{row.note?` · ${row.note}`:""}</p></div><div style={{display:"flex",gap:5}}>{row.status!=="DONE"?<button className="btn" onClick={()=>setWorkStatus(row.id,"DONE")}>Done</button>:<button className="btn" onClick={()=>setWorkStatus(row.id,"OPEN")}>Reopen</button>}{row.status==="OPEN"&&<button className="btn" onClick={()=>setWorkStatus(row.id,"BLOCKED")}>Block</button>}{!definitionLocked&&<button className="btn" onClick={()=>removeWork(row.id)}>Remove</button>}</div></div>)}</div>:<p style={{fontSize:10,opacity:.65}}>{definitionLocked?"The published Activity Standard currently has no departmental requirements defined. Revise the Standard to add them.":"No departmental work defined yet. Adding or removing definitions returns the plan to DRAFT so it can be reviewed and republished."}</p>}
  </div>}
 </section>,host);
}
