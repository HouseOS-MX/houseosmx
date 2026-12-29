"use client";
import {isScoredRepair,repairDeadline} from '@/domain/maintenance-deadline';
import {maintenanceStage} from '@/domain/maintenance-stage';
import styles from "./tickets.module.css";
import {routes,routeLabel,type RepairRoute,canReadMaintenanceLog} from "@/domain/maintenance-log";
import view from "@/app/operations/room-work.module.css";
import {maintenanceToday,repairStage,repairTiming,tomorrowFrom} from "@/domain/maintenance-queue";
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
import {isMaintenanceContributor,nextMaintenanceStep} from '@/domain/maintenance-steps';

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
      if(status==='SUBMITTED'){
        const proof=state.maintenanceTickets.find(t=>t.id===ticketId)?.evidence.length;
        setStatusSaved(current=>({...current,[ticketId]:proof?'Completed. Awaiting independent verification.':'Repair submitted. Completion notes are still needed.'}));
        keepVisible(ticketId);
      }else{
        setClosedId(ticketId);
        setClosedNotice('Verified and closed. Find the repair under Closed tickets.');
      }
    }catch(error){
      keepVisible(ticketId);
      const reason=error instanceof Error?error.message:'Status was not saved. Retry explicitly.';
      setStatusErrors(current=>({...current,[ticketId]:verified?'Verification saved. Closure not confirmed. Refresh and check before retrying. '+reason:reason}));
    }finally{setStatusPending(current=>({...current,[ticketId]:false}));}
  };
  const activePeople=useMemo(()=>state.people.filter(p=>p.active).sort((a,b)=>a.name.localeCompare(b.name)),[state.people]);
  const [lastTicket,setLastTicket]=useState('');
  const decide=async(ticketId:string,route:RepairRoute)=>{
    if(statusPending[ticketId])return;
    setStatusPending(s=>({...s,[ticketId]:true}));
    setStatusErrors(s=>({...s,[ticketId]:''}));
    setStatusSaved(s=>({...s,[ticketId]:''}));
    try{
      const saved=await setMaintenanceRoute(ticketId,route);
      if(saved?.repairRoute!==route)throw Error('Decision not confirmed. Refresh and retry.');
      setStatusSaved(s=>({...s,[ticketId]:'Saved · '+routes[route]}));
      keepVisible(ticketId);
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
      form.reset();intake.clear();resetQueue();setLastTicket(ticketId);setIntakeNotice('Maintenance ticket saved.');
    }catch(error){setIntakeError(error instanceof Error?error.message:'Maintenance ticket was not saved.');}
    finally{setIntakeBusy(false);}
  };
  const ownerClose=async(ticket:MaintenanceTicket)=>{
    if(statusPending[ticket.id])return;
    setStatusPending(s=>({...s,[ticket.id]:true}));
    setStatusErrors(s=>({...s,[ticket.id]:''}));
    try{
      await closeMaintenanceWithoutVerification(ticket);
      setClosedId(ticket.id);
      setClosedNotice('Closed without verification. Find the ticket under Closed tickets.');
    }catch(error){setStatusErrors(s=>({...s,[ticket.id]:error instanceof Error?error.message:'Closure could not be confirmed.'}));}
    finally{setStatusPending(s=>({...s,[ticket.id]:false}));}
  };
  // Keep the list fast to scan. An open editor retains its draft when the list is filtered.
  const [filter,setFilter]=useState("All pending");
  const [search,setSearch]=useState("");
  const [sort,setSort]=useState("Priority first");
  const [now,setNow]=useState(Date.now);
  const today=maintenanceToday(now);
  useEffect(()=>{
    if(typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('filter')==='score'&&!window.location.hash)setFilter("House score");
    const tick=setInterval(()=>setNow(Date.now()),60_000);
    return ()=>clearInterval(tick);
  },[]);
  const resetQueue=()=>{setFilter("All pending");setSearch("");};
  const [closedId,setClosedId]=useState("");
  const [reveal,setReveal]=useState("");
  const keepVisible=(id:string)=>{
    if(filter!=="All pending"||search.trim()){resetQueue();setReveal(id);}
  };
  const showRepair=(id:string)=>{resetQueue();setReveal(id);};
  useEffect(()=>{
    if(typeof window==='undefined')return;
    const follow=()=>{
      const hash=window.location.hash.slice(1);
      if(hash.startsWith("repair-"))showRepair(hash.slice(7));
    };
    follow();
    window.addEventListener("hashchange",follow);
    return ()=>window.removeEventListener("hashchange",follow);
  },[]);
  useEffect(()=>{
    if(!reveal)return;
    const ticket=document.getElementById("repair-"+reveal);
    if(!(ticket instanceof HTMLDetailsElement)||ticket.hidden)return;
    ticket.open=true;
    for(let node=ticket.parentElement;node;node=node.parentElement){
      if(node instanceof HTMLDetailsElement)node.open=true;
    }
    ticket.scrollIntoView({block:"start"});
    ticket.querySelector("summary")?.focus({preventScroll:true});
    setReveal("");
  },[reveal,state.maintenanceTickets,filter,search]);
  const receipt=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(closedNotice)receipt.current?.focus();
  },[closedId,closedNotice]);
  const open=state.maintenanceTickets.filter(t=>(!t.ownerClosure&&t.status!=="CLOSED")||statusPending[t.id]);
  const months=useMemo(()=>closedMaintenanceMonths(state.maintenanceTickets.filter(t=>!statusPending[t.id])),[state.maintenanceTickets,statusPending]);
  const multipleYears=new Set(months.map(group=>group.year).filter(Boolean)).size>1;
  const urgency:Record<MaintenanceSeverity,number>={CRITICAL:0,URGENT:1,NORMAL:2,PREVENTIVE:3};
  const query=search.trim().toLowerCase();
  const deadlines=useMemo(()=>new Map(state.maintenanceTickets.map(t=>[t.id,isScoredRepair(t)?repairDeadline(t):null])),[state.maintenanceTickets]);
  const pastTarget=(t:MaintenanceTicket)=>(deadlines.get(t.id)??Infinity)<=now;
  const rows=open.map(t=>({t,stage:repairStage(t),time:repairTiming(t,today)}))
    .sort((a,b)=>{
      const priority=urgency[a.t.severity]-urgency[b.t.severity];
      const age=(b.time.daysOpen??-1)-(a.time.daysOpen??-1);
      return sort==='Oldest first'?age||priority:priority||age;
    });
  const filters:Record<string,(row:typeof rows[number])=>boolean>={
    "All pending":()=>true,
    "Unassigned":({t})=>!t.assignedPersonId,
    "Repairs":({stage})=>['Assigned','In progress','Finish assignment'].includes(stage),
    "Blocked":({stage})=>stage==='Blocked',
    "Needs evidence":({stage})=>stage==='Needs evidence',
    "To verify":({stage})=>stage==='Needs verification',
    "To close":({stage})=>stage==='Needs closure',
    "Overdue":({time})=>time.daysLate!==null,
    "House score":({t})=>pastTarget(t),
    "Urgent":({t})=>urgency[t.severity]<2,
    "Escalations":({t})=>t.repairRoute==='ESCALATE',
  };
  const matches=({t}:typeof rows[number])=>!query||[t.title,t.area,t.detail,t.assignedPersonName,t.id,nextMaintenanceStep(t.workSteps)?.personName].some(field=>field?.toLowerCase().includes(query));
  const primaryFilters=['All pending','Unassigned','Blocked','To verify','House score'];
  const results=rows.filter(matches);
  const unknown=results.filter(({t})=>isScoredRepair(t)&&deadlines.get(t.id)==null).length;
  const visible=new Set(results.filter(filters[filter]).map(({t})=>t.id));
  // Do not lose the row mid-verification if its stage changes before closure is confirmed.
  for(const {t} of rows)if(statusPending[t.id]||assignmentPending[t.id])visible.add(t.id);
  const independent=(ticket:MaintenanceTicket)=>Boolean(allowed('MAINTENANCE_VERIFY')&&self&&ticket.assignedPersonId&&!isMaintenanceContributor(ticket,self.id,user.id));
  const nextStep=(t:MaintenanceTicket)=>{
    if(t.status==='VERIFIED')return independent(t)?'Verification saved. Close the ticket.':'Waiting for an independent manager to close.';
    if(t.status==='SUBMITTED'){
      if(!t.evidence.length)return 'Repair submitted. Save completion notes before verification.';
      return independent(t)?'Check the work against the required outcome, then verify and close.':'Waiting for an independent manager to verify the repair.';
    }
    if(!t.assignedPersonId&&t.repairRoute==='ESCALATE')return 'Manager review needed. Arrange help and assign the follow-up.';
    if(!t.assignedPersonId)return allowed('MAINTENANCE_ASSIGN')?'Choose a person and set a due date.':'Waiting for assignment.';
    if(!t.requiredOutcome?.trim()||!t.assignmentDue?.trim())return allowed('MAINTENANCE_ASSIGN')?'Complete the assignment details.':'Ask a manager to finish the assignment.';
    if(!t.evidence.length)return allowed('MAINTENANCE_EVIDENCE_ADD')?'Record what was done under Add evidence when the repair is finished.':'Waiting for repair notes.';
    return allowed('MAINTENANCE_COMPLETE')?'Mark the repair completed when ready for review.':'Waiting for the team to submit the repair.';
  };
  const renderTicket=(t:MaintenanceTicket,hidden=false)=>{
    const parentActions=allowed("TOOLS")||Boolean(self&&t.assignedPersonId===self.id)||allowed("MAINTENANCE_ASSIGN")||allowed("MAINTENANCE_VERIFY")||allowed("MAINTENANCE_HISTORY_VIEW")||Boolean(allowed("MAINTENANCE_CREATE")&&t.humanAttribution?.created?.actorUserId===user.id);
    const draft={
      personId:ticketDraft.fields[t.id+":personId"]??t.assignedPersonId??"",
      requiredOutcome:ticketDraft.fields[t.id+":requiredOutcome"]??t.requiredOutcome??"",
      due:ticketDraft.fields[t.id+":due"]??t.assignmentDue??""
    };
    const updateDraft=(patch:Partial<MaintenanceAssignmentInput>)=>{
      ticketDraft.update(Object.fromEntries(Object.entries(patch).map(([field,value])=>[t.id+":"+field,value])));
      setAssignmentSaved(current=>({...current,[t.id]:false}));
    };
    const commitAssignment=async()=>{
      if(assignmentPending[t.id])return;
      setAssignmentPending(current=>({...current,[t.id]:true}));
      setAssignmentSaved(current=>({...current,[t.id]:false}));
      setAssignmentErrors(current=>({...current,[t.id]:""}));
      try{
        const result=await assignMaintenanceTicket(t.id,draft);
        setAssignmentErrors(current=>({...current,[t.id]:result.ok?"":result.error||"Assignment was not saved."}));
        if(result.ok){
          ticketDraft.forget(["personId","due","requiredOutcome"].map(field=>t.id+":"+field));
          setAssignmentSaved(current=>({...current,[t.id]:true}));
          keepVisible(t.id);
        }
      }catch(error){
        setAssignmentErrors(current=>({...current,[t.id]:error instanceof Error?error.message:"Assignment was not saved."}));
      }finally{setAssignmentPending(current=>({...current,[t.id]:false}));}
    };
    const saveEvidence=async()=>{
      const value=evidence[t.id]?.trim();
      if(!value||statusPending[t.id])return;
      setStatusPending(s=>({...s,[t.id]:true}));
      setStatusErrors(s=>({...s,[t.id]:""}));
      setStatusSaved(s=>({...s,[t.id]:""}));
      try{
        await addMaintenanceEvidence(t.id,value,evidence[t.id+":evidenceId"]);
        ticketDraft.forget([t.id,t.id+":evidenceId"]);
        setStatusSaved(s=>({...s,[t.id]:"Evidence saved."}));
        keepVisible(t.id);
      }catch(error){
        setStatusErrors(s=>({...s,[t.id]:error instanceof Error?error.message:"Evidence was not saved."}));
      }finally{setStatusPending(s=>({...s,[t.id]:false}));}
    };
    const closed=Boolean(t.ownerClosure||t.status==="CLOSED");
    const stage=repairStage(t);
    const time=repairTiming(t,today);
    const turnover=t.id.startsWith("maint-turnover-")&&t.detail?.trim();
    const working=!closed&&["OPEN","DIAGNOSING","ASSIGNED"].includes(t.status);
    const canAssign=parentActions&&working&&allowed("MAINTENANCE_ASSIGN");
    const canSubmit=parentActions&&working&&allowed("MAINTENANCE_COMPLETE")&&t.assignedPersonId&&t.status!=="OPEN";
    const canCheck=parentActions&&independent(t)&&(t.status==="SUBMITTED"||t.status==="VERIFIED");
    const canNote=parentActions&&allowed("MAINTENANCE_EVIDENCE_ADD")&&t.status!=="VERIFIED"&&t.status!=="CLOSED";
    const canDecide=parentActions&&allowed('MAINTENANCE_UPDATE')&&!closed&&t.status!=='VERIFIED';
    const canOverride=!closed&&user.role==='Owner'&&allowed('MAINTENANCE_VERIFY')&&t.status!=='VERIFIED';
    const pending=statusPending[t.id]||assignmentPending[t.id];
    const unsavedNote=!!evidence[t.id]?.trim();
    const unsavedAssignment=draft.personId!==(t.assignedPersonId??"")||draft.due!==(t.assignmentDue??"")||draft.requiredOutcome!==(t.requiredOutcome??"");
    const next=nextMaintenanceStep(t.workSteps);
    const age=time.daysOpen;
    const late=time.daysLate;
    const deadline=deadlines.get(t.id);
    const showSteps=working||Boolean(t.workSteps?.steps.length||t.workSteps?.history.length);
    const steps=<details className={styles.fold} open={working&&Boolean(t.workSteps?.steps.length)}>
          <summary>{t.workSteps?.steps.length?'Repair steps · '+t.workSteps.steps.length:working?'Repair steps (optional)':'Repair steps'}</summary>
          <MaintenanceSteps ticket={t} people={state.people} profile={profile} personId={self?.id}
            available={sync.status==='SYNCED'} onRefresh={refreshMaintenanceSteps} onSave={async command=>{
              const result=await saveMaintenanceStep(t.id,command);
              if(result.ok)keepVisible(t.id);
              return result;
            }}/>
        </details>;
    const handling=canDecide&&<div className={styles.decision} role="group" aria-label="Repair handling">
          <strong>Can the team fix it?</strong>
          {(['IN_HOUSE','ESCALATE'] as const).map(route=><button key={route} type="button" className="btn"
            aria-pressed={t.repairRoute===route} disabled={pending||sync.status!=='SYNCED'}
            onClick={()=>{if(t.repairRoute!==route)void decide(t.id,route)}}>{routes[route]}</button>)}
        </div>;
    return <details className={`maintenance-row ${styles.ticket}`} key={t.id} id={`repair-${t.id}`} hidden={hidden}>
      <summary className={styles.row}>
        <span className={styles.issue}>
          <span className={styles.place}>
            <span data-priority={t.severity}>{t.severity.toLowerCase()}</span>
            {t.area}
            {t.repairRoute==='ESCALATE'&&<strong>Escalated</strong>}
            {pastTarget(t)&&<strong>Past target{t.severity==='NORMAL'?' · 72h':''}</strong>}
            {isScoredRepair(t)&&deadline==null&&<strong>Target unknown</strong>}
          </span>
          <strong className={styles.subject}>{turnover?t.detail:t.title}</strong>
          {next&&!closed&&<span className={styles.step}>{next.personId!==t.assignedPersonId&&next.personName+' · '}{next.status==='BLOCKED'&&next.note?next.note:next.action}</span>}
          {(unsavedNote||unsavedAssignment)&&<span className={styles.warn}>Unsaved draft</span>}
        </span>
        <span className={styles.who}>
          <strong>{t.assignedPersonName||(t.assignedPersonId?'Name unavailable':'No assignee')}</strong>
          {!closed&&<span className={late?styles.warn:undefined}>{time.due?'Due '+time.due:'No date set'}</span>}
        </span>
        <span className={styles.phase}>
          <span className={`tool-status ${styles.badge}`} data-stage={stage}>{pending?"Saving…":stage}</span>
          {!closed&&<span className={styles.age}>{age===null?"Age unknown":age===0?"Opened today":`Open ${age} ${age===1?'day':'days'}`}{late&&<strong className={styles.warn}> · {late} {late===1?'day':'days'} late</strong>}</span>}
        </span>
        <span className={styles.arrow} aria-hidden="true"/>
      </summary>
      <div className={styles.editor}>
        {!turnover&&t.detail&&t.detail!==t.title&&<p>{t.detail}</p>}
        {t.defectImpact==='BLOCKING'&&!closed&&<strong className={styles.warn}>Blocks room or bed release</strong>}
        {t.ownerClosure&&<p>Closed without verification by {t.ownerClosure.name} · {t.ownerClosure.at}</p>}
        {!closed&&(!next||pending)&&<p className={view.next}>{pending?"Saving…":nextStep(t)}</p>}
        {assignmentSaved[t.id]&&<small role="status">Assignment saved.</small>}
        {assignmentErrors[t.id]&&<small role="alert">{assignmentErrors[t.id]}</small>}
        {t.assignedPersonId&&<div className={styles.record}><strong>Required outcome</strong>{t.requiredOutcome||"Not recorded"}</div>}
        {t.evidence.length>0&&<div className={styles.record}><strong>Saved evidence</strong>{t.evidence.map((x,i)=><span key={i}>{x}</span>)}</div>}
        {t.verification&&<p>{t.verification}</p>}
        {canAssign&&<details className={styles.fold} open={!t.assignedPersonId||stage==='Finish assignment'}>
          <summary>{t.assignedPersonId?"Edit assignment":"Assign repair"}</summary>
          <div className={`maintenance-assignment ${styles.assignment}`}>
            <label>Assign to
              <select aria-label="Assign to" disabled={pending} value={draft.personId} onChange={e=>updateDraft({personId:e.target.value})}>
                <option value="">Choose person…</option>
                {activePeople.map(person=><option key={person.id} value={person.id}>{person.name} · {personRoleText(roleLabels.find(row=>row.personId===person.id))} · Function: {person.primaryFunction} · {staffTypeText(person.staffType)}</option>)}
              </select>
            </label>
            <label>Due date or commitment
              <input aria-label="Due commitment" disabled={pending} value={draft.due} onChange={e=>updateDraft({due:e.target.value})} placeholder="Due commitment"/>
            </label>
            <div className={styles.dates}>
              <button type="button" disabled={pending} onClick={()=>updateDraft({due:today})}>Today</button>
              <button type="button" disabled={pending} onClick={()=>updateDraft({due:tomorrowFrom(today)})}>Tomorrow</button>
              <span>Use YYYY-MM-DD to track overdue repairs</span>
            </div>
            <label className={styles.full}>Required outcome
              <textarea rows={3} aria-label="Required outcome" disabled={pending} value={draft.requiredOutcome} onChange={e=>updateDraft({requiredOutcome:e.target.value})} placeholder="Required outcome — what must be true?"/>
            </label>
            {t.requiredOutcome?.trim()&&draft.requiredOutcome!==t.requiredOutcome&&<button type="button" className="btn" disabled={pending} onClick={()=>updateDraft({requiredOutcome:t.requiredOutcome})}>Restore saved outcome</button>}
            <button className="btn primary" type="button" onClick={commitAssignment} disabled={pending}>{assignmentPending[t.id]?"Saving…":t.assignedPersonId?"Update assignment":"Assign"}</button>
          </div>
        </details>}
        {showSteps&&steps}
        {canNote&&<details className={styles.fold} open={Boolean(!next&&t.assignedPersonId&&!t.evidence.length||unsavedNote)}>
          <summary>{t.evidence.length?'Add more evidence':'Completion notes'}</summary>
          <div className={styles.evidence}>
          <label><span className={styles.sr}>Completion notes / evidence</span>
            <textarea rows={2} disabled={pending} value={evidence[t.id]||""} onChange={e=>ticketDraft.update({[t.id]:e.target.value,[t.id+":evidenceId"]:evidence[t.id+":evidenceId"]||crypto.randomUUID()})} placeholder="What was repaired, by whom and how was it checked?"/>
          </label>
          <button className="btn" disabled={pending||!unsavedNote} onClick={saveEvidence}>Add evidence</button>
          </div>
        </details>}
        {statusSaved[t.id]&&<small role="status">{statusSaved[t.id]}</small>}
        {statusErrors[t.id]&&<small role="alert">{statusErrors[t.id]}</small>}
        {unsavedNote&&(canSubmit||canCheck)&&<p>Save your notes before continuing.</p>}
        {canSubmit&&<button disabled={pending||!maintenanceCanSubmit(t)||unsavedNote} className="btn primary" onClick={()=>changeStatus(t.id,"SUBMITTED")}>Mark completed</button>}
        {canCheck&&<button disabled={pending||!t.evidence.length||unsavedNote||!!next} className="btn primary" onClick={()=>changeStatus(t.id,t.status==="SUBMITTED"?"VERIFIED":"CLOSED")}>{t.status==="SUBMITTED"?"Verify and close":"Close ticket"}</button>}
        {working&&handling}
        <details className={styles.fold}><summary>Ticket details{t.id.startsWith("maint-turnover-")&&<span> · Ticket #{t.id.slice(-8)}</span>}</summary>
          {!working&&handling}
          {!showSteps&&steps}
          <div className={styles.record}>
            {turnover&&<span>{t.title}</span>}
            <span>Ticket ID · {t.id}</span>
            <span>Reported · {t.reportedAt||'Unknown'}</span>
            <span>{t.owner} · {t.problemClass} · {routeLabel(t)}</span>
            {(deadline||t.due||isScoredRepair(t))&&<span>Service target · {deadline?new Date(deadline).toLocaleString('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}):isScoredRepair(t)?'Unconfirmed':t.due}</span>}
            {t.assetId&&<span>Asset · {apapachoAssets.find(a=>a.id===t.assetId)?.name||t.assetId}</span>}
            {t.assignmentDue&&<span>Due commitment · {t.assignmentDue}</span>}
            <span>Repair status · {maintenanceStage(t)}</span>
            <a href={'#repair-'+t.id} onClick={()=>showRepair(t.id)}>Link to this ticket</a>
          </div>
          {canOverride&&<button type="button" className="btn" disabled={pending||sync.status!=='SYNCED'} onClick={()=>void ownerClose(t)}>Close without verification</button>}
        </details>
      </div>
    </details>;
  };
  return <div className={`page tools-page ${view.page}`}><PageHeader eyebrow="Tools / Repairs" title="Maintenance" right={sync.status}/><ToolsNav/>
    <div className={view.actions}>
      <strong>{open.length} open {open.length===1?'ticket':'tickets'}</strong>
      {canReadMaintenanceLog(profile)&&<a href="/tools/reports?report=MAINTENANCE_LOG">Maintenance log →</a>}
      {months.length>0&&<a href="#closed-repairs">Closed tickets ↓</a>}
      {allowed("MAINTENANCE_CREATE")&&<a className="btn primary" href="#new-repair">Report maintenance ↓</a>}
    </div>
    <div className={view.repairs}>
      <section className={`card tool-main ${styles.queue}`} aria-label="Maintenance queue">
        <div className={styles.controls}>
          <input type="search" aria-label="Find a repair" placeholder="Room, issue or name" value={search} onChange={event=>setSearch(event.target.value)}/>
          <select aria-label="Sort repairs" value={sort} onChange={event=>setSort(event.target.value)}>
            <option>Priority first</option><option>Oldest first</option>
          </select>
        </div>
        <div role="group" aria-label="Filter open tickets" className={styles.filters}>
          {primaryFilters.map(name=>{
            const count=results.filter(filters[name]).length;
            return (count||name===filter||name==="All pending")?
              <button key={name} type="button" aria-pressed={name===filter} onClick={()=>setFilter(name===filter?"All pending":name)}>{name} <span>{count}</span></button>:null;
          })}
          <select aria-label="More filters" value={primaryFilters.includes(filter)?"":filter}
            className={primaryFilters.includes(filter)?undefined:styles.selected}
            onChange={event=>setFilter(event.target.value||"All pending")}>
            <option value="">More filters</option>
            {Object.entries(filters).filter(([name])=>!primaryFilters.includes(name)).map(([name,test])=>
              <option key={name} value={name}>{name} · {results.filter(test).length}</option>)}
          </select>
        </div>
        {filter==="House score"&&unknown>0&&<p className={styles.warn}>{unknown} {unknown===1?'repair deadline is':'repair deadlines are'} unconfirmed.</p>}
        {filter==="House score"&&<p className={view.note}>Past the repair target now · 0.50 per normal repair after 72 hours, 1.25 urgent, 2.50 critical. Daily limit 2.50. The ring updates on the next score refresh.</p>}
        {closedNotice&&<div ref={receipt} tabIndex={-1} className={styles.receipt}>
          <span role="status">{closedNotice}</span>
          <a href={'#repair-'+closedId} onClick={()=>showRepair(closedId)}>View closed ticket →</a>
        </div>}
        {ticketDraft.error&&<p role="alert">{ticketDraft.error}</p>}
        {!visible.size&&<p className={view.note}>{sync.status!=="SYNCED"?"No open repairs confirmed yet.":filter==="House score"&&!search?"No confirmed overdue repairs.":open.length?"No matching repairs.":"No open repairs."} {(filter!=="All pending"||search)&&<button type="button" className="btn" onClick={resetQueue}>Show all pending</button>}</p>}
        {rows.map(({t})=>renderTicket(t,!visible.has(t.id)))}
        {months.length>0&&<section id="closed-repairs" aria-label="Closed tickets" className={styles.archive}>
          <h4>Closed tickets</h4>
          {months.map((group,index)=><div key={group.key}>
            {multipleYears&&group.year&&group.year!==months[index-1]?.year&&<h5>{group.year}</h5>}
            <details><summary>{group.label} · {group.tickets.length}</summary>{group.tickets.map(t=>renderTicket(t))}</details>
          </div>)}
        </section>}
      </section>
 {allowed("MAINTENANCE_CREATE")&&<section id="new-repair" className="card tool-side">
  <div className="cardhead"><h3>Report maintenance</h3><span>New ticket</span></div>
  {intakeNotice&&<p role="status">{intakeNotice} <a href={'#repair-'+lastTicket} onClick={()=>showRepair(lastTicket)}>View ticket →</a></p>}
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
