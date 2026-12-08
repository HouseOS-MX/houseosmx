"use client";
import {useRef,useState,type FormEvent} from 'react';
import type {AccessProfile} from '@/config/access/permissions';
import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {hasPermission} from '@/config/access/permissions';
import type {MaintenanceTicket,RosterPerson} from '@/domain/tools';
import {maintenanceStepProgress,type MaintenanceStepCommand,type MaintenanceStepAction} from '@/domain/maintenance-steps';
import styles from './MaintenanceSteps.module.css';

type Result={ok:boolean;error?:string;uncertain?:boolean;warning?:string};
type Props={ticket:MaintenanceTicket;people:RosterPerson[];profile:AccessProfile|null;personId?:string;available:boolean;onSave:(command:MaintenanceStepCommand)=>Promise<Result>;onRefresh:()=>Promise<void>};
type Draft={type:'ADD'|'EDIT';stepId?:string;action:string;personId:string;note:string;revision:number};

export function MaintenanceSteps({ticket,people,profile,personId,available,onSave,onRefresh}:Props){
 const work=ticket.workSteps,progress=maintenanceStepProgress(work),revision=work?.revision??0;
 const active=!ticket.ownerClosure&&['OPEN','DIAGNOSING','ASSIGNED'].includes(ticket.status);
 const can=(permission:Parameters<typeof hasPermission>[1])=>Boolean(profile&&hasPermission(profile,permission));
 const recovery=useStaffDraft('maintenance-steps:'+ticket.id);
 const [draft,setDraft]=staffDraftField<Draft|null>(recovery,'editor',null);
 const [notes,setNotes]=staffDraftField<Record<string,{value:string;revision:number}>>(recovery,'notes',{});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[uncertain,setUncertain]=staffDraftField<MaintenanceStepCommand|null>(recovery,'pending',null);
 const [rejected,setRejected]=staffDraftField<MaintenanceStepCommand|null>(recovery,'rejected',null),[refreshedForReview,setRefreshedForReview]=useState(false);
 const saving=useRef(false),pending=useRef<'rejected'|'uncertain'|null>(null);
 const save=async(command:MaintenanceStepCommand)=>{
  if(saving.current)return;saving.current=true;setUncertain(command);setBusy(true);setError('');setNotice('');
  try{
   const result=await onSave(command);
   if(!result.ok){setError(result.error||'Step was not confirmed.');pending.current=result.uncertain?'uncertain':'rejected';setUncertain(result.uncertain?command:null);setRejected(result.uncertain?null:command);setRefreshedForReview(false);return;}
   pending.current=null;setUncertain(null);setRejected(null);setRefreshedForReview(false);
   if(command.type==='ADD'||command.type==='EDIT')setDraft(null);
   if(command.stepId&&['BLOCK','COMPLETE','REOPEN'].includes(command.type))setNotes(old=>Object.fromEntries(Object.entries(old).filter(([id])=>id!==command.stepId)));
   setNotice(result.warning||'Step saved. Repair submission and independent verification remain separate.');
  }catch{pending.current='uncertain';setUncertain(command);setRejected(null);setRefreshedForReview(false);setError('Save outcome is unconfirmed. Retry this same action to recover its saved receipt safely.');}
  finally{saving.current=false;setBusy(false);}
 };
 const act=(type:MaintenanceStepAction,stepId:string)=>{if(pending.current||uncertain||rejected)return;void save({operationId:crypto.randomUUID(),expectedRevision:notes[stepId]?.revision??revision,type,stepId,...(notes[stepId]?.value?{note:notes[stepId].value}:{})});};
 const submit=(event:FormEvent)=>{event.preventDefault();if(!draft||pending.current||uncertain||rejected)return;void save({operationId:crypto.randomUUID(),expectedRevision:draft.revision,type:draft.type,...(draft.stepId?{stepId:draft.stepId}:{}),action:draft.action,personId:draft.personId,...(draft.note?{note:draft.note}:{})});};
 const inputDisabled=busy||!available||Boolean(uncertain),disabled=inputDisabled||Boolean(rejected);
 const reviewRejected=()=>{
  if(!rejected||uncertain||!refreshedForReview||!available||!active||saving.current)return;
  const invalid=(message:string)=>setError(message),validNote=(value:string|undefined)=>Boolean(value?.trim()&&value.trim().length<=1000);
  if(rejected.type==='ADD'||rejected.type==='EDIT'){
   if(!can('MAINTENANCE_ASSIGN')||!draft||draft.type!==rejected.type||draft.stepId!==rejected.stepId)return invalid('Assignment access or the editor changed. Your entered work remains; review the current authorized action.');
   if(!draft.action.trim()||draft.action.trim().length>240||!people.some(p=>p.id===draft.personId&&p.active))return invalid('Keep your draft, but choose a current active Person and a valid action before reviewing it.');
   if(draft.type==='EDIT'&&(!validNote(draft.note)||!work?.steps.some(s=>s.id===draft.stepId&&s.status!=='COMPLETED')))return invalid('The saved step changed or is complete. Review its current state and record a reason; completed work must be reopened first.');
   setDraft({...draft,revision});
  }else{
   const step=work?.steps.find(s=>s.id===rejected.stepId),note=notes[rejected.stepId??''];
   if(!step)return invalid('The saved step is unavailable. Your progress notes remain; no new action was prepared.');
   if(rejected.type==='REOPEN'){
    if(!can('MAINTENANCE_REOPEN')||step.status!=='COMPLETED'||work!.steps.slice(work!.steps.indexOf(step)+1).some(s=>s.status!=='PENDING'))return invalid('Reopen access or dependencies changed. Review later work first; no history was reset.');
   }else if(step.personId!==personId||progress.next?.id!==step.id||!can(rejected.type==='START'?'MAINTENANCE_ACCEPT':rejected.type==='COMPLETE'?'MAINTENANCE_COMPLETE':'MAINTENANCE_UPDATE')||rejected.type==='START'&&step.status!=='PENDING')return invalid('The owner, access or preceding work changed. Your note remains unsaved; it cannot be applied to another person or a different step.');
   if(rejected.type!=='START'&&!validNote(note?.value))return invalid('Keep your progress note and provide a valid completion or change reason before reviewing it.');
   if(note)setNotes(old=>({...old,[step.id]:{...old[step.id],revision}}));
  }
  pending.current=null;setRejected(null);setRefreshedForReview(false);setError('');setNotice('Your entered work is kept against the reviewed saved steps. Nothing was saved yet; submit the intended action when ready.');
 };
 return <section className={styles.panel} aria-label={`Repair steps for ${ticket.title}`}>
  {recovery.error&&<p role="alert">{recovery.error}</p>}
  <div className={styles.heading}><h4>Repair steps</h4><span>{progress.complete}/{progress.total} completed</span></div>
  <p className={styles.context}>Ordered work and handover · not spending approval, repair verification or bathroom acceptance.</p>
  {ticket.ownerClosure?<p>Saved repair history at closure.</p>:progress.next?<p className={styles.next}><b>Next:</b> {progress.next.personName} · {progress.next.action}{progress.next.status==='BLOCKED'?' · BLOCKED':''}</p>:progress.total>0?<p className={styles.next}>All steps recorded complete. Use the existing evidence, submission and independent verification workflow.</p>:<p>No repair steps recorded.</p>}
  {!active&&!ticket.ownerClosure&&<p>Steps are read-only after submission. An authorized repair reopen is required before changes.</p>}
  {!active&&draft&&<p style={{overflowWrap:'anywhere'}}><b>Your unsaved step draft:</b> {draft.action} · {people.find(person=>person.id===draft.personId)?.name??'Selected Person not available in this view'}{draft.note&&<> · {draft.note}</>} · not submitted. Saved work is now read-only.</p>}
  <ol className={styles.list}>{work?.steps.map((step,index)=>{
   const current=progress.next?.id===step.id,own=step.personId===personId,complete=step.status==='COMPLETED',laterProgress=work.steps.slice(index+1).some(s=>s.status!=='PENDING');
   const canProgress=active&&current&&own,canReopen=active&&complete&&can('MAINTENANCE_REOPEN');
   return <li key={step.id} className={styles.step}>
    <div className={styles.stepHeading}><b>{index+1}. {step.action}</b><span className="mini-tag">{step.status.replaceAll('_',' ')}{!complete&&!current?' · waiting for previous step':''}</span></div>
    <p><b>Owner:</b> {step.personName}{step.note&&<> · {step.note}</>}</p>
    {!canProgress&&!canReopen&&notes[step.id]?.value&&<p><b>Your unsaved note:</b> {notes[step.id].value} · not submitted; current ownership and access still apply.</p>}
    {active&&can('MAINTENANCE_ASSIGN')&&!complete&&<button className="btn" disabled={disabled} type="button" onClick={()=>setDraft({type:'EDIT',stepId:step.id,action:step.action,personId:step.personId,note:'',revision})}>Change action / owner</button>}
    {(canProgress||canReopen)&&<div className={styles.controls}>
     <label>Progress note / reason<input value={notes[step.id]?.value??''} disabled={inputDisabled} maxLength={1000} onChange={event=>setNotes(old=>({...old,[step.id]:{value:event.target.value,revision:old[step.id]?.revision??revision}}))}/></label>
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
   <label>Action<input required maxLength={240} value={draft.action} disabled={inputDisabled} onChange={e=>setDraft({...draft,action:e.target.value})}/></label>
   <label>Step owner<select required value={draft.personId} disabled={inputDisabled} onChange={e=>setDraft({...draft,personId:e.target.value})}><option value="">Choose an existing Person…</option>{people.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   {draft.type==='EDIT'&&<><label>Reason for change<input required maxLength={1000} value={draft.note} disabled={inputDisabled} onChange={e=>setDraft({...draft,note:e.target.value})}/></label><small>Changing an incomplete step returns it to Pending. Earlier receipts and later work remain recorded.</small></>}
   <small>Assignment uses the Person ID. Updating work requires that person’s existing Maintenance access; this does not grant permissions.</small>
   <div className={styles.actions}><button className="btn primary" disabled={disabled} type="submit">{busy?'Saving…':'Save step'}</button><button className="btn" disabled={busy} type="button" onClick={()=>{setDraft(null);if(rejected&&(rejected.type==='ADD'||rejected.type==='EDIT')){pending.current=null;setRejected(null);setRefreshedForReview(false);}}}>Cancel</button></div>
  </form>}
  {busy&&<p role="status">Saving repair step…</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {uncertain&&<button className="btn" type="button" disabled={busy} onClick={()=>void save(uncertain)}>Check / retry same action</button>}
  {rejected&&<div className={styles.editor}><p>The action was rejected. Refresh saved steps, then compare their current actions, owners and progress with your entered work. Using the reviewed version keeps your draft and notes; it does not save or accept any new step automatically.</p><button className="btn" type="button" disabled={busy||!available||!active||!refreshedForReview} onClick={reviewRejected}>Use reviewed saved version</button><button className="btn" type="button" disabled={busy} onClick={()=>{pending.current=null;setRejected(null);setRefreshedForReview(false);setError('');}}>Dismiss rejected action · keep entered work</button></div>}
  <button className={`btn ${styles.refresh}`} type="button" disabled={busy} onClick={async()=>{if(saving.current)return;saving.current=true;setBusy(true);try{await onRefresh();setRefreshedForReview(true);setNotice(uncertain?'Saved steps refreshed. The uncertain action keeps its original request; use Check / retry same action.':'Saved repair steps refreshed. Entered fields remain unchanged. Review rejected work before submitting it again.');if(!uncertain)setError('');}catch(e){setRefreshedForReview(false);setError(e instanceof Error?e.message:'Saved repair steps are unavailable.');}finally{saving.current=false;setBusy(false);}}}>Refresh saved steps</button>
  {work?.history.length? <details className={styles.history}><summary>Step history · {work.history.length} receipts</summary><ol>{work.history.map(receipt=><li key={receipt.id}><b>{receipt.type.replaceAll('_',' ')}</b> · {receipt.actorName} · <time>{receipt.at}</time><br/>{receipt.after.action} · {receipt.after.personName} · {receipt.before?.status??'NEW'} → {receipt.after.status}{receipt.after.note&&<> · {receipt.after.note}</>}</li>)}</ol></details>:null}
 </section>;
}
