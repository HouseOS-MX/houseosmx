"use client";
import {useRef,useState,type FormEvent} from 'react';
import type {AccessProfile} from '@/config/access/permissions';
import {hasPermission} from '@/config/access/permissions';
import type {MaintenanceTicket,RosterPerson} from '@/domain/tools';
import {maintenanceStepProgress,type MaintenanceStepCommand,type MaintenanceStepAction} from '@/domain/maintenance-steps';
import styles from './MaintenanceSteps.module.css';

type Result={ok:boolean;error?:string;uncertain?:boolean;warning?:string};
type Props={ticket:MaintenanceTicket;people:RosterPerson[];profile:AccessProfile|null;personId?:string;available:boolean;onSave:(command:MaintenanceStepCommand)=>Promise<Result>;onRefresh:()=>Promise<void>};
type Draft={type:'ADD'|'EDIT';stepId?:string;action:string;personId:string;note:string;revision:number};

export function MaintenanceSteps({ticket,people,profile,personId,available,onSave,onRefresh}:Props){
 const work=ticket.workSteps,progress=maintenanceStepProgress(work),revision=work?.revision??0;
 const active=['OPEN','DIAGNOSING','ASSIGNED'].includes(ticket.status);
 const can=(permission:Parameters<typeof hasPermission>[1])=>Boolean(profile&&hasPermission(profile,permission));
 const [draft,setDraft]=useState<Draft|null>(null),[notes,setNotes]=useState<Record<string,{value:string;revision:number}>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[uncertain,setUncertain]=useState<MaintenanceStepCommand|null>(null);
 const saving=useRef(false);
 const save=async(command:MaintenanceStepCommand)=>{
  if(saving.current)return;saving.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=await onSave(command);
   if(!result.ok){setError(result.error||'Step was not confirmed.');setUncertain(result.uncertain?command:null);return;}
   setUncertain(null);setDraft(null);setNotes({});setNotice(result.warning||'Step saved. Repair submission and independent verification remain separate.');
  }catch{setUncertain(command);setError('Save outcome is unconfirmed. Retry this same action to recover its saved receipt safely.');}
  finally{saving.current=false;setBusy(false);}
 };
 const act=(type:MaintenanceStepAction,stepId:string)=>void save({operationId:crypto.randomUUID(),expectedRevision:notes[stepId]?.revision??revision,type,stepId,...(notes[stepId]?.value?{note:notes[stepId].value}:{})});
 const submit=(event:FormEvent)=>{event.preventDefault();if(!draft)return;void save({operationId:crypto.randomUUID(),expectedRevision:draft.revision,type:draft.type,...(draft.stepId?{stepId:draft.stepId}:{}),action:draft.action,personId:draft.personId,...(draft.note?{note:draft.note}:{})});};
 const disabled=busy||!available||Boolean(uncertain);
 return <section className={styles.panel} aria-label={`Repair steps for ${ticket.title}`}>
  <div className={styles.heading}><h4>Repair steps</h4><span>{progress.complete}/{progress.total} completed</span></div>
  <p className={styles.context}>Ordered work and handover · not spending approval, repair verification or bathroom acceptance.</p>
  {progress.next?<p className={styles.next}><b>Next:</b> {progress.next.personName} · {progress.next.action}{progress.next.status==='BLOCKED'?' · BLOCKED':''}</p>:progress.total>0?<p className={styles.next}>All steps recorded complete. Use the existing evidence, submission and independent verification workflow.</p>:<p>No repair steps recorded.</p>}
  {!active&&<p>Steps are read-only after submission. An authorized repair reopen is required before changes.</p>}
  <ol className={styles.list}>{work?.steps.map((step,index)=>{
   const current=progress.next?.id===step.id,own=step.personId===personId,complete=step.status==='COMPLETED',laterProgress=work.steps.slice(index+1).some(s=>s.status!=='PENDING');
   const canProgress=active&&current&&own,canReopen=active&&complete&&can('MAINTENANCE_REOPEN');
   return <li key={step.id} className={styles.step}>
    <div className={styles.stepHeading}><b>{index+1}. {step.action}</b><span className="mini-tag">{step.status.replaceAll('_',' ')}{!complete&&!current?' · waiting for previous step':''}</span></div>
    <p><b>Owner:</b> {step.personName}{step.note&&<> · {step.note}</>}</p>
    {active&&can('MAINTENANCE_ASSIGN')&&!complete&&<button className="btn" disabled={disabled} type="button" onClick={()=>setDraft({type:'EDIT',stepId:step.id,action:step.action,personId:step.personId,note:'',revision})}>Change action / owner</button>}
    {(canProgress||canReopen)&&<div className={styles.controls}>
     <label>Progress note / reason<input value={notes[step.id]?.value??''} disabled={disabled} maxLength={1000} onChange={event=>setNotes(old=>({...old,[step.id]:{value:event.target.value,revision:old[step.id]?.revision??revision}}))}/></label>
     <div className={styles.actions}>
      {canProgress&&can('MAINTENANCE_ACCEPT')&&step.status==='PENDING'&&<button className="btn" type="button" disabled={disabled} onClick={()=>act('START',step.id)}>Start step</button>}
      {canProgress&&can('MAINTENANCE_UPDATE')&&<button className="btn" type="button" disabled={disabled||!notes[step.id]?.value.trim()} onClick={()=>act('BLOCK',step.id)}>Mark blocked</button>}
      {canProgress&&can('MAINTENANCE_COMPLETE')&&<button className="btn primary" type="button" disabled={disabled||!notes[step.id]?.value.trim()} onClick={()=>act('COMPLETE',step.id)}>Complete step &amp; hand over</button>}
      {canReopen&&<button className="btn" type="button" disabled={disabled||laterProgress||!notes[step.id]?.value.trim()} onClick={()=>act('REOPEN',step.id)}>Reopen step</button>}
     </div>
     {canReopen&&laterProgress&&<small>Later work has progressed. Reopen later completed steps first, or explicitly return incomplete work to Pending through Change action / owner.</small>}
    </div>}
   </li>;
  })}</ol>
  {active&&can('MAINTENANCE_ASSIGN')&&!draft&&<button className="btn" type="button" disabled={disabled} onClick={()=>setDraft({type:'ADD',action:'',personId:'',note:'',revision})}>Add repair step</button>}
  {active&&draft&&<form onSubmit={submit} className={styles.editor}>
   <label>Action<input required maxLength={240} value={draft.action} disabled={disabled} onChange={e=>setDraft({...draft,action:e.target.value})}/></label>
   <label>Step owner<select required value={draft.personId} disabled={disabled} onChange={e=>setDraft({...draft,personId:e.target.value})}><option value="">Choose an existing Person…</option>{people.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   {draft.type==='EDIT'&&<><label>Reason for change<input required maxLength={1000} value={draft.note} disabled={disabled} onChange={e=>setDraft({...draft,note:e.target.value})}/></label><small>Changing an incomplete step returns it to Pending. Earlier receipts and later work remain recorded.</small></>}
   <small>Assignment uses the Person ID. Updating work requires that person’s existing Maintenance access; this does not grant permissions.</small>
   <div className={styles.actions}><button className="btn primary" disabled={disabled} type="submit">{busy?'Saving…':'Save step'}</button><button className="btn" disabled={busy} type="button" onClick={()=>setDraft(null)}>Cancel</button></div>
  </form>}
  {busy&&<p role="status">Saving repair step…</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {uncertain&&<button className="btn" type="button" disabled={busy} onClick={()=>void save(uncertain)}>Check / retry same action</button>}
  <button className={`btn ${styles.refresh}`} type="button" disabled={busy} onClick={async()=>{if(saving.current)return;saving.current=true;setBusy(true);try{await onRefresh();setNotice('Saved repair steps refreshed. Entered fields remain unchanged.');setError('');}catch(e){setError(e instanceof Error?e.message:'Saved repair steps are unavailable.');}finally{saving.current=false;setBusy(false);}}}>Refresh saved steps</button>
  {work?.history.length? <details className={styles.history}><summary>Step history · {work.history.length} receipts</summary><ol>{work.history.map(receipt=><li key={receipt.id}><b>{receipt.type.replaceAll('_',' ')}</b> · {receipt.actorName} · <time>{receipt.at}</time><br/>{receipt.after.action} · {receipt.after.personName} · {receipt.before?.status??'NEW'} → {receipt.after.status}{receipt.after.note&&<> · {receipt.after.note}</>}</li>)}</ol></details>:null}
 </section>;
}
