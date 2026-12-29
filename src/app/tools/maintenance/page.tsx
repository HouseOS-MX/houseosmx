"use client";
import {maintenanceStage} from '@/domain/maintenance-stage';
import styles from "./tickets.module.css";
import {routes,routeLabel,type RepairRoute,canReadMaintenanceLog} from "@/domain/maintenance-log";
import view from "@/app/operations/room-work.module.css";
import review from "@/app/operations/operations-review.module.css";
import {useStaffDraft} from "@/lib/use-staff-draft";
import {FormEvent,useEffect,useMemo,useRef,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {apapachoAssets,apapachoProblemLibrary} from "@/config/properties/apapacho-intake";
import {maintenanceCanSubmit,type MaintenanceAssignmentInput} from "@/domain/maintenance-assignment";
import {closedMaintenanceMonths} from "@/domain/maintenance-archive";
import type {MaintenanceTicket,MaintenanceSeverity} from "@/domain/tools";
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
  const {state,sync,closeMaintenanceWithoutVerification,addMaintenanceTicket,setMaintenanceRoute,assignMaintenanceTicket,setMaintenanceStatus,addMaintenanceEvidence,saveMaintenanceStep,refreshMaintenanceSteps}=useToolsRuntime();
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
  const changeStatus=async(ticketId:string,status:'SUBMITTED'|'VERIFIED'|'CLOSED')=>{
    if(statusPending[ticketId])return;
    setStatusPending(current=>({...current,[ticketId]:true}));
    setStatusErrors(current=>({...current,[ticketId]:''}));
    setStatusSaved(current=>({...current,[ticketId]:''}));
    setClosedNotice('');
    let verified=false;
    try{
      // Keep independent verification and closure as separate, confirmed server transitions.
      if(status==='VERIFIED'){
        const check=await setMaintenanceStatus(ticketId,'VERIFIED','Management verification recorded');
        if(!check.ok)throw Error(check.error||'Verification was not saved.');
        verified=true;
      }
      const result=await setMaintenanceStatus(ticketId,status==='SUBMITTED'?'SUBMITTED':'CLOSED',undefined);
      if(!result.ok)throw Error(result.error||'Status was not saved. Retry explicitly.');
      if(status==='SUBMITTED')setStatusSaved(current=>({...current,[ticketId]:'Completed. Awaiting independent verification.'}));
      else setClosedNotice('Verified and closed. Find the repair under Closed tickets.');
    }catch(error){
      const reason=error instanceof Error?error.message:'Status was not saved. Retry explicitly.';
      setStatusErrors(current=>({...current,[ticketId]:verified?'Verification saved. Closure not confirmed. Refresh and check before retrying. '+reason:reason}));
    }finally{setStatusPending(current=>({...current,[ticketId]:false}));}
  };
  const activePeople=useMemo(()=>state.people.filter(p=>p.active).sort((a,b)=>a.name.localeCompare(b.name)),[state.people]);
  const [lastTicket,setLastTicket]=useState('');
  const [escalationsOnly,setEscalationsOnly]=useState(false);
  const decide=async(ticketId:string,route:RepairRoute)=>{
    if(statusPending[ticketId])return;
    setStatusPending(s=>({...s,[ticketId]:true}));
    setStatusErrors(s=>({...s,[ticketId]:''}));
    setStatusSaved(s=>({...s,[ticketId]:''}));
    try{
      const saved=await setMaintenanceRoute(ticketId,route);
      if(saved?.repairRoute!==route)throw Error('Decision not confirmed. Refresh and retry.');
      setStatusSaved(s=>({...s,[ticketId]:'Saved · '+routes[route]}));
      if(route==='IN_HOUSE')setEscalationsOnly(false);
    }catch(error){setStatusErrors(s=>({...s,[ticketId]:error instanceof Error?error.message:'Decision not saved. Retry.'}));}
    finally{setStatusPending(s=>({...s,[ticketId]:false}));}
  };
  const submit=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    if(intakeBusy||!allowed('MAINTENANCE_CREATE'))return;
    const form=e.currentTarget,fd=new FormData(form);
    const field=(key:string)=>String(fd.get(key)??'').trim();
    const title=field('title'),area=field('area'),repairRoute=field('repairRoute');
    const severity=field('severity') as MaintenanceSeverity,assetId=field('assetId'),asset=apapachoAssets.find(a=>a.id===assetId);
    setIntakeNotice('');setIntakeError('');
    if(!title||!area||(repairRoute!=='IN_HOUSE'&&repairRoute!=='ESCALATE')){
      setIntakeError('Enter the repair, location and who should handle it.');return;
    }
    setIntakeBusy(true);
    try{
      const ticketId='MT-'+intake.operationId();
      const saved=await addMaintenanceTicket({title,area,repairRoute,assetId:assetId||undefined,problemClass:field('problemClass')||'Other',
        severity,owner:field('owner')||asset?.owner||'Maintenance',status:'OPEN',reportedAt:new Date().toISOString(),
        due:sla(severity),detail:field('detail')||title,evidence:[]},ticketId);
      if(saved?.repairRoute!==repairRoute)throw Error('Ticket save not confirmed. Retry this draft.');
      form.reset();intake.clear();setEscalationsOnly(false);setLastTicket(ticketId);setIntakeNotice('Maintenance ticket saved.');
    }catch(error){setIntakeError(error instanceof Error?error.message:'Maintenance ticket was not saved.');}
    finally{setIntakeBusy(false);}
  };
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
  const focusedRepair=useRef("");
  useEffect(()=>{
    if(typeof window==="undefined"||typeof document==="undefined")return;
    const hash=window.location?.hash?.slice(1)??"";
    if(!hash.startsWith("repair-")||focusedRepair.current===hash)return;
    const target=document.getElementById(hash);
    if(target){
      focusedRepair.current=hash;
      target.scrollIntoView({block:"center"});
      target.focus({preventScroll:true});
    }
  },[state.maintenanceTickets]);
  const open=state.maintenanceTickets.filter(t=>(!t.ownerClosure&&t.status!=="CLOSED")||statusPending[t.id]);
  const months=useMemo(()=>closedMaintenanceMonths(state.maintenanceTickets.filter(t=>!statusPending[t.id])),[state.maintenanceTickets,statusPending]);
  const multipleYears=new Set(months.map(group=>group.year).filter(Boolean)).size>1;
 const urgency:Record<MaintenanceSeverity,number>={CRITICAL:0,URGENT:1,NORMAL:2,PREVENTIVE:3};
 const escalations=open.filter(t=>t.repairRoute==='ESCALATE');
 const ordered=[...(escalationsOnly?escalations:open)].sort((a,b)=>urgency[a.severity]-urgency[b.severity]);
 const independent=(ticket:MaintenanceTicket)=>Boolean(allowed('MAINTENANCE_VERIFY')&&self&&ticket.assignedPersonId&&!isMaintenanceContributor(ticket,self.id,user.id));
 const nextStep=(ticket:MaintenanceTicket)=>{
  if(ticket.repairRoute==='ESCALATE'&&maintenanceStage(ticket)==='Open')return 'Manager review needed. Arrange help and keep the repair record here.';
  if(maintenanceStage(ticket)==='Open')return allowed('MAINTENANCE_ASSIGN')?'Choose a person, the expected result and a due date.':'Waiting for assignment.';
  if(ticket.status==='CLOSED')return 'Closed';
  if(!ticket.assignedPersonId||!ticket.requiredOutcome?.trim()||!ticket.assignmentDue?.trim())
   return allowed('MAINTENANCE_ASSIGN')?'Save the assignee, required outcome and due commitment.':'Ask a manager to finish the assignment.';
  if(!maintenanceStepsComplete(ticket))return 'Complete the remaining repair steps before submission.';
  if(!ticket.evidence.length)return allowed('MAINTENANCE_EVIDENCE_ADD')?'Repair finished? Record what was done under Add evidence.':'The repair needs saved evidence before verification.';
  if(ticket.status==='SUBMITTED')return independent(ticket)?'Check the repair against the required outcome, then verify and close.':'An independent manager must verify the repair before closure.';
  if(ticket.status==='VERIFIED')return independent(ticket)?'Verified. Close the ticket to move it to Closed tickets.':'Verified. An independent manager can close this ticket.';
  return allowed('MAINTENANCE_COMPLETE')?'Mark the repair completed for independent verification.':'Ask a team member with submission access to submit this repair. An independent manager must verify and close it.';
 };
 const renderTicket=(t:MaintenanceTicket)=>{const parentActions=allowed("TOOLS")||Boolean(self&&t.assignedPersonId===self.id)||allowed("MAINTENANCE_ASSIGN")||allowed("MAINTENANCE_VERIFY")||allowed("MAINTENANCE_HISTORY_VIEW")||Boolean(allowed("MAINTENANCE_CREATE")&&t.humanAttribution?.created?.actorUserId===user.id);const draft={personId:ticketDraft.fields[t.id+":personId"]??t.assignedPersonId??"",requiredOutcome:ticketDraft.fields[t.id+":requiredOutcome"]??t.requiredOutcome??"",due:ticketDraft.fields[t.id+":due"]??t.assignmentDue??""};const updateDraft=(patch:Partial<MaintenanceAssignmentInput>)=>{ticketDraft.update(Object.fromEntries(Object.entries(patch).map(([field,value])=>[t.id+":"+field,value])));setAssignmentSaved(current=>({...current,[t.id]:false}));};const commitAssignment=async()=>{if(assignmentPending[t.id])return;setAssignmentPending(current=>({...current,[t.id]:true}));setAssignmentSaved(current=>({...current,[t.id]:false}));setAssignmentErrors(current=>({...current,[t.id]:""}));try{const result=await assignMaintenanceTicket(t.id,draft);setAssignmentErrors(current=>({...current,[t.id]:result.ok?"":result.error||"Assignment was not saved."}));setAssignmentSaved(current=>({...current,[t.id]:result.ok}));if(result.ok)ticketDraft.forget(["personId","due","requiredOutcome"].map(field=>t.id+":"+field));}finally{setAssignmentPending(current=>({...current,[t.id]:false}));}};return <div className="maintenance-row" tabIndex={-1} key={t.id} id={`repair-${t.id}`}><div className={`maintenance-severity ${t.severity.toLowerCase()}`}>{t.severity}</div><div><h3 className={view.issue}>{t.title}</h3><span className={view.code}>{t.id.startsWith("maint-turnover-")&&<strong>Ticket #{t.id.slice(-8)} · </strong>}{t.id}</span>{!t.ownerClosure&&t.status!=="CLOSED"&&<p className={view.next}>{statusPending[t.id]?"Saving…":nextStep(t)}{!t.assignedPersonName?" · No named assignee":""}</p>}<p>{t.area}{t.problemClass!=='Other'&&' · '+t.problemClass}{t.detail&&t.detail!==t.title&&<><br/>{t.detail}</>}</p>
 {parentActions&&allowed('MAINTENANCE_UPDATE')&&!t.ownerClosure&&t.status!=='CLOSED'&&t.status!=='VERIFIED'?
  <div className={styles.decision} role="group" aria-label="Repair handling">
    <strong>Can the team fix it?</strong>
    {(['IN_HOUSE','ESCALATE'] as const).map(route=><button key={route} type="button" className="btn"
     aria-pressed={t.repairRoute===route} disabled={statusPending[t.id]||sync.status!=='SYNCED'}
     onClick={()=>{if(t.repairRoute!==route)void decide(t.id,route)}}>{routes[route]}</button>)}
  </div>:<p>{routeLabel(t)}</p>}
 <div className="tag-row"><span className="mini-tag">function {t.owner}</span><span className="mini-tag">service target {t.due}</span>{t.assetId&&<span className="mini-tag">{apapachoAssets.find(a=>a.id===t.assetId)?.name||t.assetId}</span>}</div>{t.assignedPersonName&&<div className="training-content"><span><b>Assigned to:</b> {t.assignedPersonName}</span><span><b>Required outcome:</b> {t.requiredOutcome||"Not recorded"}</span><span><b>Due commitment:</b> {t.assignmentDue||"Not recorded"}</span></div>}{t.evidence.length>0&&<div className="training-content"><b>Saved evidence</b>{t.evidence.map((x,i)=><span key={`${x}-${i}`}>{x}</span>)}</div>}{parentActions&&!t.ownerClosure&&allowed("MAINTENANCE_ASSIGN")&&["OPEN","DIAGNOSING","ASSIGNED"].includes(t.status)&&<div className="maintenance-evidence maintenance-assignment"><select aria-label="Assign to" disabled={assignmentPending[t.id]} value={draft.personId} onChange={e=>updateDraft({personId:e.target.value})}><option value="">Choose person…</option>{activePeople.map(person=><option key={person.id} value={person.id}>{person.name} · {personRoleText(roleLabels.find(row=>row.personId===person.id))} · Function: {person.primaryFunction} · {staffTypeText(person.staffType)}</option>)}</select><label className={view.outcome}>Required outcome
 <textarea rows={3} aria-label="Required outcome" disabled={assignmentPending[t.id]} value={draft.requiredOutcome} onChange={e=>updateDraft({requiredOutcome:e.target.value})} placeholder="Required outcome — what must be true?"/>
 <small>{t.requiredOutcome?.trim()?"Keep the saved outcome if it describes the goal.":"Describe what must be true after the repair."} Record completed work under Add evidence.</small>
 {t.requiredOutcome?.trim()&&draft.requiredOutcome!==t.requiredOutcome&&<button type="button" className="btn" disabled={assignmentPending[t.id]} onClick={()=>updateDraft({requiredOutcome:t.requiredOutcome})}>Restore saved outcome</button>}
 </label><input aria-label="Due commitment" disabled={assignmentPending[t.id]} value={draft.due} onChange={e=>updateDraft({due:e.target.value})} placeholder="Due commitment"/><button className="btn primary" type="button" onClick={commitAssignment} disabled={assignmentPending[t.id]}>{assignmentPending[t.id]?"Saving…":t.assignedPersonId?"Update assignment":"Assign"}</button>{assignmentSaved[t.id]&&<small role="status" style={{gridColumn:"1 / -1"}}>Assignment saved.</small>}{assignmentErrors[t.id]&&<small role="alert" style={{gridColumn:"1 / -1"}}>{assignmentErrors[t.id]}</small>}</div>}<MaintenanceSteps ticket={t} people={state.people} profile={profile} personId={self?.id} available={sync.status==='SYNCED'} onSave={command=>saveMaintenanceStep(t.id,command)} onRefresh={refreshMaintenanceSteps}/>{parentActions&&allowed("MAINTENANCE_EVIDENCE_ADD")&&<div className="maintenance-evidence"><label className={view.outcome}>Completion notes / evidence
 <textarea rows={2} value={evidence[t.id]||""} onChange={e=>ticketDraft.update({[t.id]:e.target.value,[t.id+":evidenceId"]:evidence[t.id+":evidenceId"]||crypto.randomUUID()})} placeholder="What was repaired, by whom and how was it checked?"/></label><button className="btn" disabled={statusPending[t.id]||!evidence[t.id]?.trim()} onClick={async()=>{const value=evidence[t.id]?.trim();if(!value)return;setStatusPending(s=>({...s,[t.id]:true}));setStatusErrors(s=>({...s,[t.id]:""}));setStatusSaved(s=>({...s,[t.id]:""}));try{await addMaintenanceEvidence(t.id,value,evidence[t.id+":evidenceId"]);ticketDraft.forget([t.id,t.id+":evidenceId"]);setStatusSaved(s=>({...s,[t.id]:"Evidence saved."}));}catch(error){setStatusErrors(s=>({...s,[t.id]:error instanceof Error?error.message:"Evidence was not saved."}));}finally{setStatusPending(s=>({...s,[t.id]:false}));}}}>Add evidence</button></div>}</div><div className="maintenance-actions"><span className={`tool-status ${!statusPending[t.id]&&(t.status==="CLOSED"||t.status==="VERIFIED")?"published":"in_review"}`}>{statusPending[t.id]?"Saving…":maintenanceStage(t)}</span>{parentActions&&!t.ownerClosure&&allowed("MAINTENANCE_COMPLETE")&&t.assignedPersonId&&(t.status==="ASSIGNED"||t.status==="DIAGNOSING")&&<button disabled={statusPending[t.id]||!maintenanceCanSubmit(t)||!!evidence[t.id]?.trim()} className="btn primary" onClick={()=>changeStatus(t.id,"SUBMITTED")}>Mark completed</button>}{parentActions&&allowed("MAINTENANCE_VERIFY")&&self&&t.assignedPersonId&&!isMaintenanceContributor(t,self.id,user.id)&&t.status==="SUBMITTED"&&<button disabled={statusPending[t.id]||!t.evidence.length||!!evidence[t.id]?.trim()} className="btn primary" onClick={()=>changeStatus(t.id,"VERIFIED")}>Verify and close</button>}{parentActions&&allowed("MAINTENANCE_VERIFY")&&self&&t.assignedPersonId&&!isMaintenanceContributor(t,self.id,user.id)&&t.status==="VERIFIED"&&<button disabled={statusPending[t.id]||!t.evidence.length||!!evidence[t.id]?.trim()} className="btn primary" onClick={()=>changeStatus(t.id,"CLOSED")}>Close ticket</button>}{!t.ownerClosure&&user.role==='Owner'&&allowed('MAINTENANCE_VERIFY')&&['OPEN','ASSIGNED','DIAGNOSING','SUBMITTED'].includes(t.status)&&<button type="button" className="btn" disabled={statusPending[t.id]||sync.status!=='SYNCED'} onClick={()=>void ownerClose(t)}>Close without verification</button>}{statusSaved[t.id]&&<small role="status">{statusSaved[t.id]}</small>}{statusErrors[t.id]&&<small role="alert">{statusErrors[t.id]}</small>}</div></div>};
 return <div className={`page tools-page ${view.page}`}><PageHeader eyebrow="Tools / Repairs" title="Maintenance" right={<>Highest priority first · {sync.status}</>}/><ToolsNav/>
 <div className={review.summary} aria-label="Maintenance totals">
  <div><b>{open.length}</b><span>Open tickets</span></div>
  <div><b>{open.filter(t=>urgency[t.severity]<2).length}</b><span>Critical or urgent</span></div>
  <div><b>{open.filter(t=>!t.assignedPersonId).length}</b><span>Unassigned</span></div>
  <div><b>{open.filter(t=>t.status==="SUBMITTED").length}</b><span>Awaiting verification</span></div>
 </div>
 <div className={view.actions}>
  <strong>Work queue</strong>
  {allowed("MAINTENANCE_CREATE")&&<a className="btn primary" href="#new-repair">Report maintenance ↓</a>}
  <button type="button" className="btn" aria-pressed={escalationsOnly} onClick={()=>setEscalationsOnly(!escalationsOnly)}>
    {escalationsOnly?'Show all open tickets':'Escalations · '+escalations.length}
  </button>
  {canReadMaintenanceLog(profile)&&<a href="/tools/reports?report=MAINTENANCE_LOG">Maintenance log →</a>}
  {months.length>0&&<a href="#closed-repairs">Closed tickets ↓</a>}
 </div>
 <div className={view.repairs}>
 <section className="card tool-main">
 <div className="cardhead"><h3>{escalationsOnly?'Escalations':'Maintenance queue'}</h3><span>{ordered.length} open · critical to preventive</span></div>
 {closedNotice&&<p role="status">{closedNotice}</p>}
 {ordered.length>0?<nav className={view.index} aria-label="Jump to repair">
  {ordered.map(t=><a key={t.id} href={`#repair-${t.id}`}>
    <span><strong>{t.title}</strong><br/>{t.area}</span><span>{t.severity}<br/><b className={t.repairRoute==='ESCALATE'?styles.urgent:undefined}>{routeLabel(t)}</b></span>
    <span>{t.assignedPersonName||"Unassigned"}</span><span>{t.assignmentDue||t.due||"Due date missing"}</span>
  </a>)}
 </nav>:<p className={view.note}>{sync.status==="SYNCED"?escalationsOnly?"No open escalations.":"No open repairs.":"No open repairs confirmed yet."}</p>}
 {ordered.map(renderTicket)}
 {months.length>0&&<section id="closed-repairs" aria-label="Closed tickets">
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
 {allowed("MAINTENANCE_CREATE")&&<section id="new-repair" className="card tool-side">
  <div className="cardhead"><h3>Report maintenance</h3><span>New ticket</span></div>
  {intakeNotice&&<p role="status">{intakeNotice} <a href={'#repair-'+lastTicket} onClick={()=>setEscalationsOnly(false)}>View ticket →</a></p>}
  {intake.error&&<p role="alert">{intake.error}</p>}{intakeError&&<p role="alert">{intakeError}</p>}
  <form onSubmit={e=>void submit(e)}>
   <fieldset className={styles.intake} disabled={intakeBusy}>
    <label>What needs fixing?<input name="title" value={intake.fields.title??""} onChange={e=>intake.change("title",e.target.value)} required placeholder="Shower tap is leaking"/></label>
    <label>Where?<input name="area" value={intake.fields.area??""} onChange={e=>intake.change("area",e.target.value)} required placeholder="Room 23, upstairs bathroom"/></label>
    <fieldset className={styles.options}><legend>Can the in-house team fix it?</legend>
     {(['IN_HOUSE','ESCALATE'] as const).map(route=><label key={route}>
      <input type="radio" name="repairRoute" value={route} required checked={intake.fields.repairRoute===route} onChange={()=>intake.change("repairRoute",route)}/>
      {route==='IN_HOUSE'?'Yes, in-house':'No, escalate'}
     </label>)}
    </fieldset>
    {intake.fields.repairRoute==='ESCALATE'&&<small>Flags this ticket for manager review in Maintenance.</small>}
    <label>Priority<select name="severity" value={intake.fields.severity??"NORMAL"} onChange={e=>intake.change("severity",e.target.value)}><option value="NORMAL">Normal</option><option value="URGENT">Urgent</option><option value="CRITICAL">Critical</option><option value="PREVENTIVE">Preventive</option></select></label>
    <details><summary>More details (optional)</summary>
     <label>Observations<textarea name="detail" value={intake.fields.detail??""} onChange={e=>intake.change("detail",e.target.value)}/></label>
     <div className="field"><label htmlFor="repair-asset">Asset</label><select id="repair-asset" name="assetId" value={intake.fields.assetId??""} onChange={e=>intake.change("assetId",e.target.value)}><option value="">No known asset</option>{apapachoAssets.map(a=><option key={a.id} value={a.id}>{a.name} · {a.area}</option>)}</select></div><div className="field"><label htmlFor="repair-class">Problem class</label><select id="repair-class" name="problemClass" value={intake.fields.problemClass??"Other"} onChange={e=>intake.change("problemClass",e.target.value)}>{apapachoProblemLibrary.map(p=><option key={p.id}>{p.name}</option>)}<option>Other</option></select></div>
     <label>Functional owner<input name="owner" value={intake.fields.owner??"Maintenance"} onChange={e=>intake.change("owner",e.target.value)}/></label>
    </details>
    <button className="btn primary" type="submit">{intakeBusy?"Saving…":"Create maintenance ticket"}</button>
   </fieldset>
  </form>
 </section>}
 </div>
 <details className={view.reference}><summary>Repair priorities and service targets</summary>
 <section className="card tool-full"><div className="cardhead"><h3>Maintenance SLA</h3><span>By priority</span></div><div className="consequence-grid"><div className="consequence"><span>CRITICAL</span><b>Immediate · safety / access / material guest impact</b></div><div className="consequence"><span>URGENT</span><b>Same day · active service degradation</b></div><div className="consequence"><span>NORMAL</span><b>Within 3 days · normal corrective work</b></div><div className="consequence"><span>PREVENTIVE</span><b>Scheduled · stop recurrence before failure</b></div></div></section>
 </details>
 </div>;
}
