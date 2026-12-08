"use client";
import {useStaffDraft} from "@/lib/use-staff-draft";
import {FormEvent,useEffect,useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {apapachoAssets,apapachoProblemLibrary} from "@/config/properties/apapacho-intake";
import type {MaintenanceAssignmentInput} from "@/domain/maintenance-assignment";
import {closedMaintenanceMonths} from "@/domain/maintenance-archive";
import type {MaintenanceTicket,MaintenanceSeverity,MaintenanceStatus} from "@/domain/tools";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {MaintenanceSteps} from '@/components/MaintenanceSteps';
import {isMaintenanceContributor} from '@/domain/maintenance-steps';
import {maintenanceStepsComplete} from '@/domain/maintenance-steps';

import {personRoleText,staffTypeText,type PersonRoleLabel} from "@/domain/person-role-label";

const sla=(sev:MaintenanceSeverity)=>sev==="CRITICAL"?"Immediate":sev==="URGENT"?"Same day":sev==="NORMAL"?"Within 3 days":"Scheduled";

export default function MaintenancePage(){
  const intake=useStaffDraft("maintenance-intake");
  const {state,sync,closeMaintenanceWithoutVerification,addMaintenanceTicket,assignMaintenanceTicket,setMaintenanceStatus,addMaintenanceEvidence,saveMaintenanceStep,refreshMaintenanceSteps}=useToolsRuntime();
  const {profile,user}=useAccessSession();
  const allowed=(permission:Parameters<typeof hasPermission>[1])=>!!profile&&hasPermission(profile,permission);
  const self=explicitPersonForAuthUser(state.people,user.id);
  const [intakeBusy,setIntakeBusy]=useState(false),[intakeNotice,setIntakeNotice]=useState(''),[intakeError,setIntakeError]=useState('');
  const [roleLabels,setRoleLabels]=useState<PersonRoleLabel[]>([]);
  useEffect(()=>{if(!profile||!hasPermission(profile,'USER_VIEW')&&!hasPermission(profile,'MAINTENANCE_ASSIGN'))return;const abort=new AbortController();void fetch("/api/people/role-labels",{cache:"no-store",signal:abort.signal}).then(async response=>{if(!response.ok)throw new Error("Unavailable");const body=await response.json();if(!body.ok||!Array.isArray(body.roles))throw new Error("Unavailable");setRoleLabels(body.roles);}).catch(()=>{if(!abort.signal.aborted)setRoleLabels([]);});return()=>abort.abort();},[profile]);
  const ticketDraft=useStaffDraft("maintenance-ticket-edits");
  const evidence=ticketDraft.fields;
  const [assignmentErrors,setAssignmentErrors]=useState<Record<string,string>>({});
  const [assignmentPending,setAssignmentPending]=useState<Record<string,boolean>>({});
  const [assignmentSaved,setAssignmentSaved]=useState<Record<string,boolean>>({});
  const [statusPending,setStatusPending]=useState<Record<string,boolean>>({});
  const [statusErrors,setStatusErrors]=useState<Record<string,string>>({});
  const [statusSaved,setStatusSaved]=useState<Record<string,string>>({});
  const [closedNotice,setClosedNotice]=useState("");
  const changeStatus=async(ticketId:string,status:MaintenanceStatus,verification?:string)=>{
    if(statusPending[ticketId])return;
    setStatusPending(current=>({...current,[ticketId]:true}));
    setStatusErrors(current=>({...current,[ticketId]:""}));
    setStatusSaved(current=>({...current,[ticketId]:""}));
    try{
      const result=await setMaintenanceStatus(ticketId,status,verification);
      if(result.ok){
        setStatusSaved(current=>({...current,[ticketId]:`Status saved: ${status}.`}));
        if(status==="CLOSED")setClosedNotice("Status saved: CLOSED.");
      }else setStatusErrors(current=>({...current,[ticketId]:result.error||"Status was not saved. Retry explicitly."}));
    }
    catch(error){setStatusErrors(current=>({...current,[ticketId]:error instanceof Error?error.message:"Status was not saved. Retry explicitly."}));}
    finally{setStatusPending(current=>({...current,[ticketId]:false}));}
  };
  const activePeople=useMemo(()=>state.people.filter(p=>p.active).sort((a,b)=>a.name.localeCompare(b.name)),[state.people]);
  const submit=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(intakeBusy||!allowed('MAINTENANCE_CREATE'))return;const form=e.currentTarget,fd=new FormData(form),severity=String(fd.get('severity')) as MaintenanceSeverity,assetId=String(fd.get('assetId')||''),asset=apapachoAssets.find(a=>a.id===assetId);setIntakeBusy(true);setIntakeNotice('');setIntakeError('');try{await addMaintenanceTicket({title:String(fd.get('title')),area:String(fd.get('area')),assetId:assetId||undefined,problemClass:String(fd.get('problemClass')),severity,owner:String(fd.get('owner')||asset?.owner||'Maintenance'),status:'OPEN',reportedAt:new Date().toISOString(),due:sla(severity),detail:String(fd.get('detail')),evidence:[]},'MT-'+intake.operationId());form.reset();intake.clear();setIntakeNotice('Maintenance ticket saved. Find it in the queue after refresh.');}catch(error){setIntakeError(error instanceof Error?error.message:'Maintenance ticket was not saved.');}finally{setIntakeBusy(false);}};
  const ownerClose=async(ticket:MaintenanceTicket)=>{
    if(statusPending[ticket.id])return;
    setStatusPending(s=>({...s,[ticket.id]:true}));
    setStatusErrors(s=>({...s,[ticket.id]:''}));
    try{
      await closeMaintenanceWithoutVerification(ticket);
      setClosedNotice('Closed without verification. Find the ticket under Closed tickets.');
    }catch(error){setStatusErrors(s=>({...s,[ticket.id]:error instanceof Error?error.message:'Closure could not be confirmed.'}));}
    finally{setStatusPending(s=>({...s,[ticket.id]:false}));}
  };
  const open=state.maintenanceTickets.filter(t=>(!t.ownerClosure&&t.status!=="CLOSED")||statusPending[t.id]);
  const months=useMemo(()=>closedMaintenanceMonths(state.maintenanceTickets.filter(t=>!statusPending[t.id])),[state.maintenanceTickets,statusPending]);
  const multipleYears=new Set(months.map(group=>group.year).filter(Boolean)).size>1;
  const renderTicket=(t:MaintenanceTicket)=>{const parentActions=allowed("TOOLS")||Boolean(self&&t.assignedPersonId===self.id)||allowed("MAINTENANCE_ASSIGN")||allowed("MAINTENANCE_VERIFY")||allowed("MAINTENANCE_HISTORY_VIEW")||Boolean(allowed("MAINTENANCE_CREATE")&&t.humanAttribution?.created?.actorUserId===user.id);const draft={personId:ticketDraft.fields[t.id+":personId"]??t.assignedPersonId??"",requiredOutcome:ticketDraft.fields[t.id+":requiredOutcome"]??t.requiredOutcome??"",due:ticketDraft.fields[t.id+":due"]??t.assignmentDue??""};const updateDraft=(patch:Partial<MaintenanceAssignmentInput>)=>{ticketDraft.update(Object.fromEntries(Object.entries(patch).map(([field,value])=>[t.id+":"+field,value])));setAssignmentSaved(current=>({...current,[t.id]:false}));};const commitAssignment=async()=>{if(assignmentPending[t.id])return;setAssignmentPending(current=>({...current,[t.id]:true}));setAssignmentSaved(current=>({...current,[t.id]:false}));setAssignmentErrors(current=>({...current,[t.id]:""}));try{const result=await assignMaintenanceTicket(t.id,draft);setAssignmentErrors(current=>({...current,[t.id]:result.ok?"":result.error||"Assignment was not saved."}));setAssignmentSaved(current=>({...current,[t.id]:result.ok}));if(result.ok)ticketDraft.forget(["personId","due","requiredOutcome"].map(field=>t.id+":"+field));}finally{setAssignmentPending(current=>({...current,[t.id]:false}));}};return <div className="maintenance-row" key={t.id}><div className={`maintenance-severity ${t.severity.toLowerCase()}`}>{t.severity}</div><div><b>{t.id} · {t.title}</b><p>{t.area} · {t.problemClass}<br/>{t.detail}</p><div className="tag-row"><span className="mini-tag">function {t.owner}</span><span className="mini-tag">service target {t.due}</span>{t.assetId&&<span className="mini-tag">{apapachoAssets.find(a=>a.id===t.assetId)?.name||t.assetId}</span>}</div>{t.assignedPersonName&&<div className="training-content"><span><b>Assigned to:</b> {t.assignedPersonName}</span><span><b>Required outcome:</b> {t.requiredOutcome||"Not recorded"}</span><span><b>Due commitment:</b> {t.assignmentDue||"Not recorded"}</span></div>}{t.evidence.length>0&&<div className="training-content">{t.evidence.map((x,i)=><span key={`${x}-${i}`}>{x}</span>)}</div>}{parentActions&&allowed("MAINTENANCE_ASSIGN")&&(t.status==="DIAGNOSING"||t.status==="ASSIGNED")&&<div className="maintenance-evidence maintenance-assignment"><select disabled={assignmentPending[t.id]} value={draft.personId} onChange={e=>updateDraft({personId:e.target.value})}><option value="">Choose person…</option>{activePeople.map(person=><option key={person.id} value={person.id}>{person.name} · {personRoleText(roleLabels.find(row=>row.personId===person.id))} · Function: {person.primaryFunction} · {staffTypeText(person.staffType)}</option>)}</select><input disabled={assignmentPending[t.id]} value={draft.requiredOutcome} onChange={e=>updateDraft({requiredOutcome:e.target.value})} placeholder="Required outcome — what must be true?"/><input disabled={assignmentPending[t.id]} value={draft.due} onChange={e=>updateDraft({due:e.target.value})} placeholder="Due commitment"/><button className="btn primary" type="button" onClick={commitAssignment} disabled={assignmentPending[t.id]}>{assignmentPending[t.id]?"Saving…":t.assignedPersonId?"Update assignment":"Assign"}</button>{assignmentSaved[t.id]&&<small role="status" style={{gridColumn:"1 / -1"}}>Assignment saved.</small>}{assignmentErrors[t.id]&&<small role="alert" style={{gridColumn:"1 / -1"}}>{assignmentErrors[t.id]}</small>}</div>}<MaintenanceSteps ticket={t} people={state.people} profile={profile} personId={self?.id} available={sync.status==='SYNCED'} onSave={command=>saveMaintenanceStep(t.id,command)} onRefresh={refreshMaintenanceSteps}/>{parentActions&&allowed("MAINTENANCE_EVIDENCE_ADD")&&<div className="maintenance-evidence"><input value={evidence[t.id]||""} onChange={e=>ticketDraft.update({[t.id]:e.target.value,[t.id+":evidenceId"]:evidence[t.id+":evidenceId"]||crypto.randomUUID()})} placeholder="Evidence note / photo filename / test result"/><button className="btn" disabled={statusPending[t.id]} onClick={async()=>{const value=evidence[t.id]?.trim();if(!value)return;setStatusPending(s=>({...s,[t.id]:true}));setStatusErrors(s=>({...s,[t.id]:""}));setStatusSaved(s=>({...s,[t.id]:""}));try{await addMaintenanceEvidence(t.id,value,evidence[t.id+":evidenceId"]);ticketDraft.forget([t.id,t.id+":evidenceId"]);setStatusSaved(s=>({...s,[t.id]:"Evidence saved."}));}catch(error){setStatusErrors(s=>({...s,[t.id]:error instanceof Error?error.message:"Evidence was not saved."}));}finally{setStatusPending(s=>({...s,[t.id]:false}));}}}>Add evidence</button></div>}</div><div className="maintenance-actions"><span className={`tool-status ${!statusPending[t.id]&&(t.status==="CLOSED"||t.status==="VERIFIED")?"published":"in_review"}`}>{statusPending[t.id]?"Saving…":t.status}</span>{parentActions&&allowed("MAINTENANCE_UPDATE")&&t.status==="OPEN"&&<button disabled={statusPending[t.id]} className="btn primary" onClick={()=>changeStatus(t.id,"DIAGNOSING")}>→ DIAGNOSING</button>}{t.status==="DIAGNOSING"&&<span className="policy">Choose a named person, outcome and due commitment</span>}{parentActions&&allowed("MAINTENANCE_ACCEPT")&&t.status==="ASSIGNED"&&<button disabled={statusPending[t.id]} className="btn" onClick={()=>changeStatus(t.id,"DIAGNOSING")}>Accept work</button>}{parentActions&&allowed("MAINTENANCE_COMPLETE")&&(t.status==="ASSIGNED"||t.status==="DIAGNOSING")&&<button disabled={statusPending[t.id]||!maintenanceStepsComplete(t)} className="btn primary" onClick={()=>changeStatus(t.id,"SUBMITTED")}>→ SUBMITTED</button>}{parentActions&&allowed("MAINTENANCE_VERIFY")&&self&&t.assignedPersonId&&!isMaintenanceContributor(t,self.id,user.id)&&t.status==="SUBMITTED"&&<button disabled={statusPending[t.id]} className="btn primary" onClick={()=>changeStatus(t.id,"VERIFIED","Management verification recorded")}>Verify</button>}{parentActions&&allowed("MAINTENANCE_VERIFY")&&self&&t.assignedPersonId&&!isMaintenanceContributor(t,self.id,user.id)&&t.status==="VERIFIED"&&<button disabled={statusPending[t.id]} className="btn primary" onClick={()=>changeStatus(t.id,"CLOSED")}>→ CLOSED</button>}{!t.ownerClosure&&user.role==='Owner'&&allowed('MAINTENANCE_VERIFY')&&['OPEN','ASSIGNED','DIAGNOSING','SUBMITTED'].includes(t.status)&&<button type="button" className="btn" disabled={statusPending[t.id]||sync.status!=='SYNCED'} onClick={()=>void ownerClose(t)}>Close without verification</button>}{statusSaved[t.id]&&statusSaved[t.id]!=="Status saved: CLOSED."&&<small role="status">{statusSaved[t.id]}</small>}{statusErrors[t.id]&&<small role="alert">{statusErrors[t.id]}</small>}</div></div>};
  return <div className="page tools-page"><PageHeader eyebrow="Tools / 11 · maintenance" title="Maintenance" right={<>report → diagnose → named owner → evidence → verify → close<br/>a function can own the system; a person owns the live job</>}/><ToolsNav/>
    <div className="tool-grid">
      <section className="card tool-main">
        <div className="cardhead"><h3>Maintenance queue</h3><span>{open.length} open · assignment requires a named active person</span></div>
        {closedNotice&&<p role="status">{closedNotice}</p>}
        {open.map(renderTicket)}
        {months.length>0&&<section aria-label="Closed tickets">
          <h4>Closed tickets</h4>
          {months.map((group,index)=><div key={group.key}>
            {multipleYears&&group.year&&group.year!==months[index-1]?.year&&<h5>{group.year}</h5>}
            <details><summary>{group.label}</summary>{group.tickets.map(ticket=>ticket.ownerClosure?<article key={ticket.id}>
              <b>{ticket.id} · {ticket.title}</b>
              <p>{ticket.status==='CLOSED'?'Verified and closed':'Closed without verification'} · {ticket.ownerClosure.name}</p>
              <details><summary>Repair record</summary>{renderTicket(ticket)}</details>
            </article>:renderTicket(ticket))}</details>
          </div>)}
        </section>}
      </section>
      {allowed("MAINTENANCE_CREATE")&&<section className="card tool-side"><div className="cardhead"><h3>Report maintenance</h3><span>structured intake</span></div>{intakeNotice&&<p role="status">{intakeNotice}</p>}{intake.error&&<p role="alert">{intake.error}</p>}{intakeError&&<p role="alert">{intakeError}</p>}<form onSubmit={e=>void submit(e)}><div className="field"><label>Issue</label><input name="title" value={intake.fields.title??""} onChange={e=>intake.change("title",e.target.value)} required placeholder="What failed?"/></div><div className="field"><label>Area</label><input name="area" value={intake.fields.area??""} onChange={e=>intake.change("area",e.target.value)} required placeholder="3F bathroom / Bar / Room 23"/></div><div className="field"><label>Asset</label><select name="assetId" value={intake.fields.assetId??""} onChange={e=>intake.change("assetId",e.target.value)}><option value="">No known asset</option>{apapachoAssets.map(a=><option key={a.id} value={a.id}>{a.name} · {a.area}</option>)}</select></div><div className="field"><label>Problem class</label><select name="problemClass" value={intake.fields.problemClass??"Wi-Fi issue"} onChange={e=>intake.change("problemClass",e.target.value)}>{apapachoProblemLibrary.map(p=><option key={p.id}>{p.name}</option>)}<option>Other</option></select></div><div className="formgrid"><div className="field"><label>Severity</label><select name="severity" value={intake.fields.severity??"NORMAL"} onChange={e=>intake.change("severity",e.target.value)}><option>CRITICAL</option><option>URGENT</option><option>NORMAL</option><option>PREVENTIVE</option></select></div><div className="field"><label>Functional owner</label><input name="owner" value={intake.fields.owner??"Maintenance"} onChange={e=>intake.change("owner",e.target.value)}/></div></div><div className="field"><label>Observable facts</label><textarea name="detail" value={intake.fields.detail??""} onChange={e=>intake.change("detail",e.target.value)} required/></div><button className="btn primary" type="submit" disabled={intakeBusy}>{intakeBusy?"Saving…":"Create maintenance ticket"}</button></form></section>}
      <section className="card tool-full"><div className="cardhead"><h3>Maintenance SLA</h3><span>designed from current ≤3-day practice</span></div><div className="consequence-grid"><div className="consequence"><span>CRITICAL</span><b>Immediate · safety / access / material guest impact</b></div><div className="consequence"><span>URGENT</span><b>Same day · active service degradation</b></div><div className="consequence"><span>NORMAL</span><b>Within 3 days · normal corrective work</b></div><div className="consequence"><span>PREVENTIVE</span><b>Scheduled · stop recurrence before failure</b></div></div></section>
    </div>
  </div>;
}
