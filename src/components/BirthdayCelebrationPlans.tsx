"use client";
import {BirthdayDraftForm} from './BirthdayDraftForm';
import {useStaffDraft,staffSubmissionId,clearStaffDraftScopes} from '@/lib/use-staff-draft';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {BirthdayCelebrationCandidate,BirthdayCelebrationProjection} from '@/domain/birthday-celebration';
import {celebrationKey} from '@/domain/birthday-celebration';
import {BIRTHDAY_CONFIRMATION_MS} from '@/domain/birthday-source';
import {guestMomentIsTerminal,projectGuestMomentPrivacy,type GuestMomentState,type GuestMomentWork} from '@/domain/guest-moments';
import styles from './GuestMomentsBridge.module.css';
import {guestPanelTime} from './guest-panel-presentation';
const functions=['Front Desk','Bar','Activities','Management'] as const;
export function BirthdayCelebrationPlans({projection,state,refresh,enabled,withhold,compact=false}:{compact?:boolean;projection:BirthdayCelebrationProjection|null;state:GuestMomentState;refresh:()=>Promise<GuestMomentState>;enabled:boolean;withhold?:(key:string)=>void}){
 const [selected,setSelected]=useState<BirthdayCelebrationCandidate|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const modal=useRef<HTMLDialogElement>(null),pending=useRef(false),attempt=useRef<{body:string;id:string}|null>(null);
 const privacyDenied=(candidate:BirthdayCelebrationCandidate)=>[state[candidate.parentKey],state[celebrationKey(candidate.parentKey)]].some(record=>record?.personalizationRetention==='DO_NOT_RETAIN'||record?.status==='PREFERS_NO_ATTENTION');
 const planDraft=useStaffDraft('birthday-form:'+(selected?.parentKey||'')+':CELEBRATION');
 const selectedDenied=Boolean(selected&&privacyDenied(selected));
 useEffect(()=>{if(selected&&!selectedDenied){const element=modal.current;element?.showModal();return()=>element?.close();}},[selected,selectedDenied]);
 useEffect(()=>{if(selectedDenied&&selected){clearStaffDraftScopes('birthday-form:'+selected.parentKey+':');attempt.current=null;setSelected(null);setError('');setNotice('The celebration editor was closed and its draft cleared because attention or personalization was withdrawn. Original history is preserved.');}},[selectedDenied]);
 const fresh=(candidate:BirthdayCelebrationCandidate)=>!privacyDenied(candidate)&&enabled&&projection?.phase==='CURRENT'&&Date.now()-Date.parse(candidate.confirmedAt)>=0&&Date.now()-Date.parse(candidate.confirmedAt)<=BIRTHDAY_CONFIRMATION_MS;
 const save=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(!selected||pending.current)return;
  if(!fresh(selected)){setError('Current saved DOB and checked-in stay confirmation are required. Your entered plan remains here.');return;}
  const fd=new FormData(event.currentTarget),work:GuestMomentWork[]=functions.flatMap(fn=>{const outcome=String(fd.get(`work:${fn}`)||'').trim();return outcome?[{function:fn,owner:String(fd.get(`owner:${fn}`)||fn),outcome}]:[];});
  const body={action:'DECIDE_CELEBRATION',key:selected.parentKey,celebrationDate:String(fd.get('celebrationDate')||''),fact:String(fd.get('fact')||''),recommendation:String(fd.get('recommendation')||''),plan:String(fd.get('plan')||''),owner:String(fd.get('owner')||''),readyBy:String(fd.get('readyBy')||''),estimatedSpendMxn:Number(fd.get('estimatedSpendMxn')),work};
  const serialized=JSON.stringify(body);if(attempt.current?.body!==serialized)attempt.current={body:serialized,id:staffSubmissionId(planDraft,serialized)};
  const request=attempt.current;pending.current=true;setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/api/guest-moments',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...body,requestId:request.id})}),result=await response.json();
   if(!response.ok||!result?.ok)throw Error(result?.error||'The celebration save was not confirmed.');
   const canonical=await refresh(),record=canonical[celebrationKey(selected.parentKey)];
   if(attempt.current!==request)return;
   if(record?.decision?.requestId!==request.id||record.celebrationDate!==body.celebrationDate)throw Error('The saved celebration could not be confirmed after readback. Retry the same plan.');
   planDraft.clear();setNotice('Linked celebration plan saved and confirmed. The original birthday outcome is unchanged.');setSelected(null);attempt.current=null;
  }catch(e){if(attempt.current===request)setError((e instanceof Error?e.message:'Save not confirmed.')+' Your entered plan is retained. Retry without changing it if the result is uncertain.');}
  finally{pending.current=false;setBusy(false);}
 };
 const disposition=async(event:FormEvent<HTMLFormElement>,key:string)=>{
  event.preventDefault();if(pending.current)return false;
  const fd=new FormData(event.currentTarget);if(fd.get('action')==='OPT_OUT_PERSONALIZATION')withhold?.(key);pending.current=true;setBusy(true);setNotice('');setError('');
  try{
   const response=await fetch('/api/guest-moments',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key,action:String(fd.get('action')),actualSpendMxn:String(fd.get('actualSpendMxn')||'').trim()?Number(fd.get('actualSpendMxn')):undefined,guestResponse:String(fd.get('guestResponse')||''),reason:String(fd.get('reason')||'')})}),result=await response.json();
   if(!response.ok||!result?.ok)throw Error(result?.error||'The celebration outcome was not confirmed.');
   const canonical=await refresh();if(canonical[key]?.status!==result.record?.status)throw Error('The saved outcome could not be confirmed. Reopen before trying again.');
   setNotice('Linked celebration outcome saved and confirmed. Original birthday history remains unchanged.');return true;
  }catch(e){await refresh().catch(()=>{});setError(e instanceof Error?e.message:'The outcome was not confirmed.');return false;}
  finally{pending.current=false;setBusy(false);}
 };
 const children=Object.values(projectGuestMomentPrivacy(state)).filter(r=>r.celebrationForKey);
 const visibleWork=Boolean(busy||notice||error||selected||projection?.candidates.some(c=>{const r=state[celebrationKey(c.parentKey)];return !privacyDenied(c)&&(!r||!guestMomentIsTerminal(r)&&r.personalizationRetention!=='DO_NOT_RETAIN');})||children.some(r=>r.retentionCleanupPending||!guestMomentIsTerminal(r)&&r.personalizationRetention!=='DO_NOT_RETAIN'));
 const content=<>
  {(!compact||visibleWork)&&<h3>{compact?'Later birthday celebrations':'Celebrate after the birthday'}</h3>}{compact?<details className={styles.panelDetails}><summary>Celebration rules</summary><p>A separate plan during the same confirmed active stay. Actual birthday and original outcome remain unchanged; existing spend authority applies.</p></details>:<p className={styles.rule}>A separate plan during the same confirmed active stay. Actual birthday and original outcome remain unchanged; existing spend authority applies.</p>}
  {notice&&<p role="status" className={styles.notice}>{notice}</p>}{error&&!selected&&<p role="alert" className={styles.error}>{error}</p>}
  {!projection||projection.phase!=='CURRENT'?<p role="status">Later-celebration eligibility unavailable. Saved plans remain visible.</p>:projection.candidates.length===0?<p>No confirmed past birthday in a currently eligible stay. Missing evidence is not a negative finding.</p>:projection.candidates.map(c=>{const r=state[celebrationKey(c.parentKey)],blocked=r&&(guestMomentIsTerminal(r)||r.personalizationRetention==='DO_NOT_RETAIN');return <article key={c.parentKey} className={styles.moment}><b>{c.guestName}</b><p>Actual birthday · {c.birthdayDate} · stay {c.checkIn}–{c.checkOut}</p><small>Confirmed · {compact?<time dateTime={c.confirmedAt}>{guestPanelTime(c.confirmedAt)}</time>:c.confirmedAt}</small><p>Original outcome · {state[c.parentKey]?.status.replaceAll('_',' ')||'No recorded disposition'}</p><button type="button" className="btn" disabled={!fresh(c)||Boolean(blocked)||busy} onClick={()=>{setError('');attempt.current=null;setSelected(c);}}>{r?'Review linked plan':'Prepare linked celebration'}</button></article>;})}
  {children.map(r=><article key={r.key} className={styles.moment}><b>{r.guestName} · celebration {r.celebrationDate}</b><p>Actual birthday · {r.birthdayDate} · {r.personalizationRetention==='DO_NOT_RETAIN'?'PERSONALIZATION WITHDRAWN':r.status.replaceAll('_',' ')}</p><p>Original birthday outcome preserved · {state[r.celebrationForKey!]?.status.replaceAll('_',' ')||'No recorded disposition'}</p>{r.personalizationRetention==='DO_NOT_RETAIN'?<p>{r.retentionCleanupPending?'Personalization is hidden. Canonical removal is not yet confirmed.':'Personalization retention disabled.'}</p>:r.decision&&<details><summary>Saved celebration plan</summary><p>FACT · {r.decision.fact}</p><p>RECOMMENDATION · {r.decision.recommendation}</p><p>PLAN · {r.decision.plan}</p><p>OWNER · {r.decision.owner} · READY BY · {r.decision.readyBy}</p><p>Estimated spend · MXN {r.decision.estimatedSpendMxn} · {r.status==='AWAITING_APPROVAL'?'Execution blocked until approved':'Existing spend authority applies'}</p></details>}{r.retentionCleanupPending&&<form onSubmit={e=>void disposition(e,r.key)}><input type="hidden" name="action" value="OPT_OUT_PERSONALIZATION"/><button type="submit" className="btn" disabled={busy}>Retry personalization removal</button></form>}{!guestMomentIsTerminal(r)&&r.personalizationRetention!=='DO_NOT_RETAIN'&&<details><summary>Record linked celebration outcome</summary><CelebrationOutcome parentKey={r.celebrationForKey!} enabled={enabled} busy={busy} status={r.status} onSave={e=>disposition(e,r.key)}/></details>}</article>)}
  {selected&&!selectedDenied&&<dialog ref={modal} className={styles.modal} aria-labelledby="celebration-title" onCancel={event=>{if(busy)event.preventDefault();else setSelected(null);}}><div className={styles.modalHead}><h2 id="celebration-title">Linked celebration · {selected.guestName}</h2><button type="button" disabled={busy} aria-label="Close celebration plan" onClick={()=>setSelected(null)}>×</button></div><p>Actual birthday · {selected.birthdayDate}. This does not reopen or replace its original outcome.</p>{error&&<p role="alert" className={styles.error}>{error}</p>}<BirthdayDraftForm draft={planDraft} permitted={!selectedDenied} className={styles.form} onSubmit={save}>{(()=>{const existing=state[celebrationKey(selected.parentKey)];return <>
   <label>Celebration date<input name="celebrationDate" type="date" min={projection?.date} max={selected.checkOut} required defaultValue={existing?.celebrationDate||projection?.date}/></label>
   <label>FACT<textarea name="fact" required defaultValue={existing?.decision?.fact}/></label><label>RECOMMENDATION<textarea name="recommendation" required defaultValue={existing?.decision?.recommendation}/></label><label>PLAN<textarea name="plan" required defaultValue={existing?.decision?.plan}/></label>
   <div className={styles.two}><label>OWNER<input name="owner" required defaultValue={existing?.decision?.owner||'Front Desk'}/></label><label>READY BY<input name="readyBy" required defaultValue={existing?.decision?.readyBy||'Before the agreed celebration time'}/></label></div>
   <label>Estimated spend · MXN<input name="estimatedSpendMxn" type="number" min="0" required defaultValue={existing?.decision?.estimatedSpendMxn??0}/></label>
   <p>≤MXN300 staff; MXN301–1000 GM approval; above MXN1000 Owner approval. No automatic Calendar event.</p>
   {functions.map(fn=><div className={styles.workRow} key={fn}><label>{fn} · outcome<input name={`work:${fn}`} defaultValue={existing?.decision?.work.find(w=>w.function===fn)?.outcome}/></label><label>Owner<input name={`owner:${fn}`} defaultValue={existing?.decision?.work.find(w=>w.function===fn)?.owner||fn}/></label></div>)}
   <div className={styles.formActions}><button className="btn" type="button" disabled={busy} onClick={()=>setSelected(null)}>Cancel</button><button className="btn primary" type="submit" disabled={busy||!fresh(selected)}>{busy?'Saving…':'Save linked celebration'}</button></div>
  </>;})()}</BirthdayDraftForm></dialog>}
 </>;
 return <section className={styles.celebrations} aria-label="Later birthday celebrations" data-birthday-celebrations data-celebration-inactive={compact&&!visibleWork||undefined}>{compact&&!visibleWork?<details className={styles.panelDetails}><summary>Later birthday celebrations{children.length?` · ${children.length} saved`:''}</summary>{content}</details>:content}</section>;
}

function CelebrationOutcome({parentKey,enabled,busy,status,onSave}:{parentKey:string;enabled:boolean;busy:boolean;status:string;onSave:(e:FormEvent<HTMLFormElement>)=>Promise<boolean>}){
 const draft=useStaffDraft("birthday-form:"+parentKey+":CELEBRATION-OUTCOME");
 return <BirthdayDraftForm draft={draft} permitted={enabled} className={styles.form} onSubmit={async e=>{if(await onSave(e))draft.clear();}}><label>Outcome<select name="action"><option value="COMPLETE" disabled={status!=='AUTHORIZED'}>Delivered</option><option value="PREFERS_NO_ATTENTION">Prefers no attention</option><option value="MISSED">Missed</option><option value="OPT_OUT_PERSONALIZATION">Do not retain personalization</option></select></label><label>Actual spend · MXN<input name="actualSpendMxn" type="number" min="0"/></label><label>Guest response · optional<textarea name="guestResponse"/></label><label>Reason · required for missed<textarea name="reason"/></label><button type="submit" className="btn" disabled={busy||!enabled}>Record outcome</button></BirthdayDraftForm>;
}
