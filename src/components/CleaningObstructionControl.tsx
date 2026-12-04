'use client';
import {useEffect,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {useCleaningObstructionMutation} from '@/lib/use-cleaning-obstruction';
import {cleaningObstructionReason,type CleaningObstructionView,type CleaningObstructionReason} from '@/domain/cleaning-obstruction';
import styles from './CleaningObstruction.module.css';
export type ObstructionDraft={reason:CleaningObstructionReason;note:string};
export function CleaningObstructionControl({workId,date,issue,enabled,draft,onDraft,onBlocked}:{workId:string;date:string;issue?:CleaningObstructionView;enabled:boolean;draft:ObstructionDraft;onDraft:(v:ObstructionDraft)=>void;onBlocked:()=>void}){
 const {profile}=useAccessSession(),{perform,busy,error,notice,security}=useCleaningObstructionMutation('report:'+date+':'+workId);
 const [open,setOpen]=useState(false),[saved,setSaved]=useState<CleaningObstructionView>();
 useEffect(()=>{setOpen(false);setSaved(undefined);},[security.generation,workId,date]);
 const current=issue&&(!saved||issue.id===saved.id&&issue.version>=saved.version||Date.parse(issue.reportedAt)>Date.parse(saved.reportedAt))?issue:saved;
 const active=current?.status==='OPEN'?current:undefined;
 if(!profile||!hasPermission(profile,'CLEANING_START'))return null;
 if(active)return <div className={styles.block}><b>Paused · Front Desk investigation</b><p>{cleaningObstructionReason(active.reason)}{active.note!==cleaningObstructionReason(active.reason)?' · '+active.note:''}</p><small>Issue {active.id} · {active.reportedAt} · saved on this work cycle</small>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</div>;
 return <section className={styles.control} aria-label="Cannot clean report">
  <button type="button" className="btn" disabled={!enabled||busy} onClick={()=>setOpen(v=>!v)}>Cannot clean</button>
  {open&&<div className={styles.form}><label>Reason<select aria-label="Cannot clean reason" value={draft.reason} disabled={busy} onChange={e=>onDraft({...draft,reason:e.target.value as CleaningObstructionReason})}><option value="GUEST_BELONGINGS">Guest belongings on bed</option><option value="OTHER">Other obstruction</option></select></label><label>Observation<textarea aria-label="Cleaning obstruction observation" maxLength={2000} value={draft.note} disabled={busy} onChange={e=>onDraft({...draft,note:e.target.value})}/></label><p>Front Desk will investigate. This pauses the physical unit; it does not record checkout, completed Cleaning or READY.</p><button type="button" className="btn" disabled={busy||!enabled||draft.reason==='OTHER'&&draft.note.trim().length<4} onClick={()=>void(async()=>{const result=await perform({action:'REPORT',date,workId,reason:draft.reason,note:draft.note});if(result){setSaved(result.obstruction);if(result.obstruction.status==='OPEN')onBlocked();if(!result.duplicate){onDraft({reason:'GUEST_BELONGINGS',note:''});setOpen(false);}}})()}>{busy?'Saving…':'Send to Front Desk'}</button></div>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {issue?.status==='CLEARED'&&<p>Front Desk cleared the obstruction · {issue.clearanceNote}. Start Cleaning again; all normal verification checks remain.</p>}
 </section>;
}

