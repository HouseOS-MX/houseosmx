'use client';
import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import {useState} from 'react';
import {useHouseRuntime} from './HouseRuntime';
import {useAccessSession} from './AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {useCleaningObstructionMutation} from '@/lib/use-cleaning-obstruction';
import {cleaningObstructionReason,type CleaningObstructionView} from '@/domain/cleaning-obstruction';
import styles from './CleaningObstruction.module.css';
function Investigation({issue,onCleared}:{issue:CleaningObstructionView;onCleared:()=>void}){
 const {profile}=useAccessSession();
 const draft=useStaffDraft('clearance-note:'+issue.id),[note,setNote]=staffDraftField(draft,'note','');
 const {perform,busy,error,notice}=useCleaningObstructionMutation('clear:'+issue.id);
 return <article className={styles.block}><h4>{issue.location} · Cleaning paused</h4><b>{cleaningObstructionReason(issue.reason)}</b><p>{issue.note}</p><small>Issue {issue.id} · work {issue.workId} · {issue.reportedAt} · {issue.reportedBy}</small>
 {profile&&hasPermission(profile,'BED_DISCREPANCY_RECONCILE')&&<div className={styles.form}><label>Investigation and physical clearance<textarea aria-label={'Clearance note '+issue.id} maxLength={2000} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label><p>Confirm belongings or obstruction were removed and inspect the exact physical unit. House OS also requires fresh saved source confirming vacancy and release. This does not check out a guest, finish Cleaning or mark READY.</p><button type="button" className="btn" disabled={busy||note.trim().length<5} onClick={()=>void(async()=>{const saved=await perform({action:'CLEAR',date:issue.date,workId:issue.workId,caseId:issue.id,expectedVersion:issue.version,note});if(saved){draft.clear();onCleared();}})()}>{busy?'Checking and saving…':'Clear obstruction for Cleaning'}</button></div>}
 {(error||draft.error)&&<p role="alert">{error||draft.error}</p>}{notice&&<p role="status">{notice}</p>}</article>;
}
export function FrontDeskCleaningObstructions(){
 const {state}=useHouseRuntime(),{profile}=useAccessSession(),[history,setHistory]=useState(false),[notice,setNotice]=useState('');
 if(!profile||!hasPermission(profile,'FRONT_DESK_VIEW'))return null;
 if(!Array.isArray(state.cleaningObstructions))return <section className="card" aria-label="Cleaning investigations"><div className="cardhead"><h3>Cleaning investigations</h3><span>Unavailable</span></div><p>Saved Cleaning investigations are not confirmed. No empty queue or physical clearance was inferred.</p></section>;
 const rows=state.cleaningObstructions||[],active=rows.filter(r=>r.status==='OPEN'),retained=rows.filter(r=>r.status==='CLEARED');
 const savedHistory=!!retained.length&&<><button type="button" className="btn" aria-expanded={history} onClick={()=>setHistory(v=>!v)}>Cleared obstruction history ({retained.length})</button>{history&&retained.map(r=><p key={r.id}>{r.location} · {cleaningObstructionReason(r.reason)} · Cleared {r.clearedAt} by {r.clearedBy} · {r.clearanceNote} · Issue {r.id}</p>)}</>;
 // Quiet on ordinary empty/history-only reads, while preserving feedback for a
 // clearance the operator has just completed in this mounted view.
 if(!active.length)return notice?<div className={styles.confirmation}><p role="status">{notice}</p>{savedHistory}<button type="button" className="btn" onClick={()=>{setNotice('');setHistory(false);}}>Dismiss saved clearance</button></div>:null;
 return <section className="card" aria-label="Cleaning investigations"><div className="cardhead"><h3>Cleaning investigations</h3><span>{active.length} awaiting Front Desk</span></div>{notice&&<p role="status">{notice}</p>}{active.map(r=><Investigation key={r.id} issue={r} onCleared={()=>{setNotice(r.location+' · obstruction cleared. Normal Cleaning and independent verification remain required before READY. Saved result remains in history below.');setHistory(true);}}/>)}{savedHistory}</section>;
}

