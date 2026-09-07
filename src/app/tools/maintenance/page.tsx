"use client";
import {FormEvent,useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime,type ToolsSaveResult} from "@/components/ToolsRuntime";
import {apapachoAssets,apapachoProblemLibrary} from "@/config/properties/apapacho-intake";
import type {MaintenanceAssignmentInput} from "@/domain/maintenance-assignment";
import type {MaintenanceSeverity} from "@/domain/tools";

const sla=(severity:MaintenanceSeverity)=>severity==="CRITICAL"?"Immediate":severity==="URGENT"?"Same day":severity==="NORMAL"?"Within 3 days":"Scheduled";
const localInput=(value:string|undefined)=>{
 if(!value)return "";
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return "";
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date).map(part=>[part.type,part.value]));
 return parts.year+"-"+parts.month+"-"+parts.day+"T"+parts.hour+":"+parts.minute;
};

export default function MaintenancePage(){
 const {state,sync,addMaintenanceTicket,assignMaintenanceTicket,setMaintenanceStatus,addMaintenanceEvidence}=useToolsRuntime();
 const [evidence,setEvidence]=useState<Record<string,string>>({});
 const [inspection,setInspection]=useState<Record<string,string>>({});
 const [assignments,setAssignments]=useState<Record<string,MaintenanceAssignmentInput>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const activePeople=useMemo(()=>state.people.filter(person=>person.active).sort((a,b)=>a.name.localeCompare(b.name)),[state.people]);
 const run=async(command:()=>Promise<ToolsSaveResult>,success:string,onSaved?:()=>void)=>{
  if(busy)return;setBusy(true);setError("");setNotice("");
  try{const result=await command();if(!result.ok)throw new Error(result.error);setNotice(success);onSaved?.();}
  catch(error){setError(error instanceof Error?error.message:"The change was not saved.");}
  finally{setBusy(false);}
 };
 const submit=(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();const form=event.currentTarget,fd=new FormData(form),severity=String(fd.get("severity")) as MaintenanceSeverity,assetId=String(fd.get("assetId")||""),asset=apapachoAssets.find(row=>row.id===assetId);
  void run(()=>addMaintenanceTicket({title:String(fd.get("title")),area:String(fd.get("area")),assetId:assetId||undefined,problemClass:String(fd.get("problemClass")),severity,owner:String(fd.get("owner")||asset?.owner||"Maintenance"),status:"OPEN",reportedAt:"Now",due:sla(severity),detail:String(fd.get("detail")),evidence:[]}),"Maintenance ticket saved.",()=>form.reset());
 };
 const open=state.maintenanceTickets.filter(ticket=>ticket.status!=="CLOSED");
 return <div className="page tools-page">
  <PageHeader eyebrow="Tools / Maintenance" title="Maintenance" right={<>Named ownership · recorded evidence · independent inspection</>}/><ToolsNav/>
  {(error||sync.message)&&<p className="policy" role="alert">{error||sync.message}</p>}
  {notice&&<p role="status">{notice}</p>}
  <div className="tool-grid">
   <section className="card tool-main" style={{minWidth:0}}>
    <div className="cardhead"><h3>Maintenance queue</h3><span>{open.length} open</span></div>
    {state.maintenanceTickets.map(ticket=>{
     const draft=assignments[ticket.id]||{personId:ticket.assignedPersonId||"",requiredOutcome:ticket.requiredOutcome||"",due:localInput(ticket.assignmentDue)};
     const updateDraft=(patch:Partial<MaintenanceAssignmentInput>)=>setAssignments(current=>({...current,[ticket.id]:{...draft,...patch}}));
     return <article className="card" key={ticket.id} style={{minWidth:0,marginBottom:12}}>
      <div className="cardhead"><h3>{ticket.title}</h3><span>{ticket.severity} · {ticket.status}</span></div>
      <p>{ticket.area} · {ticket.problemClass}<br/>{ticket.detail}</p>
      <p className="policy">Function: {ticket.owner} · Service target: {ticket.due}</p>
      {ticket.assignedPersonName&&<p><b>Assigned to:</b> {ticket.assignedPersonName}<br/><b>Required outcome:</b> {ticket.requiredOutcome}<br/><b>Commitment:</b> {localInput(ticket.assignmentDue).replace("T"," ")} Mexico City</p>}
      {(ticket.status==="DIAGNOSING"||ticket.status==="ASSIGNED")&&<fieldset disabled={busy} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,180px),1fr))",gap:8,minWidth:0}}>
       <legend>Named assignment</legend>
       <label>Person<select value={draft.personId} onChange={event=>updateDraft({personId:event.target.value})}><option value="">Choose person…</option>{activePeople.map(person=><option key={person.id} value={person.id}>{person.name} · {person.primaryFunction}</option>)}</select></label>
       <label>Required outcome<input value={draft.requiredOutcome} onChange={event=>updateDraft({requiredOutcome:event.target.value})} placeholder="What must be true?"/></label>
       <label>Due in Mexico City<input type="datetime-local" value={draft.due} onChange={event=>updateDraft({due:event.target.value})}/></label>
       <button className="btn primary" type="button" onClick={()=>void run(()=>assignMaintenanceTicket(ticket.id,draft),"Assignment saved with its outcome and deadline.")}>{ticket.assignedPersonId?"Update assignment":"Assign"}</button>
      </fieldset>}
      {ticket.evidence.length>0&&<div className="training-content">{ticket.evidence.map((item,index)=><p key={index}>{item}</p>)}</div>}
      {ticket.verifiedAt&&<p><b>Verified by:</b> {ticket.verifiedByName||ticket.verifiedById}<br/>{ticket.verification}<br/>{ticket.verifiedAt}</p>}
      {ticket.status!=="CLOSED"&&<div className="maintenance-evidence" style={{display:"flex",flexWrap:"wrap",gap:8}}>
       <label style={{flex:"1 1 220px"}}>Evidence / functional test<input value={evidence[ticket.id]||""} onChange={event=>setEvidence(current=>({...current,[ticket.id]:event.target.value}))} placeholder="Record the observation or measured test result"/></label>
       <button className="btn" disabled={busy||!evidence[ticket.id]?.trim()} onClick={()=>void run(()=>addMaintenanceEvidence(ticket.id,evidence[ticket.id].trim()),"Evidence saved.",()=>setEvidence(current=>({...current,[ticket.id]:""})))}>Add evidence</button>
      </div>}
      <div className="actions" style={{marginTop:12,flexWrap:"wrap"}}>
       {ticket.status==="OPEN"&&<button className="btn primary" disabled={busy} onClick={()=>void run(()=>setMaintenanceStatus(ticket.id,"DIAGNOSING"),"Diagnosis started.")}>Start diagnosis</button>}
       {ticket.status==="ASSIGNED"&&<button className="btn primary" disabled={busy} onClick={()=>void run(()=>setMaintenanceStatus(ticket.id,"SUBMITTED"),"Submitted for independent inspection.")}>Submit for inspection</button>}
       {ticket.status==="VERIFIED"&&<button className="btn primary" disabled={busy} onClick={()=>void run(()=>setMaintenanceStatus(ticket.id,"CLOSED"),"Maintenance closed.")}>Close verified work</button>}
      </div>
      {ticket.status==="SUBMITTED"&&<div className="field" style={{marginTop:12}}>
       <label>Independent inspection result<textarea value={inspection[ticket.id]||""} onChange={event=>setInspection(current=>({...current,[ticket.id]:event.target.value}))} placeholder="What did you inspect or test, and what was the actual result?"/></label>
       <p className="policy">A different authenticated person must inspect the required outcome. Record any evidence required by the applicable Standard.</p>
       <button className="btn primary" disabled={busy} onClick={()=>void run(()=>setMaintenanceStatus(ticket.id,"VERIFIED",inspection[ticket.id]),"Independent inspection saved.",()=>setInspection(current=>({...current,[ticket.id]:""})))}>Verify</button>
      </div>}
     </article>;
    })}
   </section>
   <section className="card tool-side" style={{minWidth:0}}>
    <div className="cardhead"><h3>Report maintenance</h3><span>Structured intake</span></div>
    <form onSubmit={submit}><fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}}>
     <label>Issue<input name="title" required placeholder="What failed?"/></label>
     <label>Area<input name="area" required placeholder="Bathroom / Bar / Room"/></label>
     <label>Asset<select name="assetId" defaultValue=""><option value="">No known asset</option>{apapachoAssets.map(asset=><option key={asset.id} value={asset.id}>{asset.name} · {asset.area}</option>)}</select></label>
     <label>Problem class<select name="problemClass" defaultValue="Other">{apapachoProblemLibrary.map(problem=><option key={problem.id}>{problem.name}</option>)}<option>Other</option></select></label>
     <label>Severity<select name="severity" defaultValue="NORMAL"><option>CRITICAL</option><option>URGENT</option><option>NORMAL</option><option>PREVENTIVE</option></select></label>
     <label>Functional owner<input name="owner" defaultValue="Maintenance"/></label>
     <label>Observable facts<textarea name="detail" required/></label>
     <button className="btn primary" type="submit">{busy?"Saving…":"Create maintenance ticket"}</button>
    </fieldset></form>
   </section>
  </div>
 </div>;
}
