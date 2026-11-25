'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {BAR_CHECKLIST_PROPERTY,barChecklistItems,type BarChecklistPhase,type BarChecklistSnapshot} from '@/domain/bar-checklists';
import styles from './BarChecklists.module.css';

type ViewProps={snapshot:BarChecklistSnapshot|null;phase:BarChecklistPhase;onPhase:(phase:BarChecklistPhase)=>void;date:string;onDate:(date:string)=>void;onRefresh:()=>void;onComplete:(itemId:string)=>void;canComplete:boolean;pending:string|null;error:string;feedback:string};
const clock=(iso:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));
export function BarChecklistView({snapshot,phase,onPhase,date,onDate,onRefresh,onComplete,canComplete,pending,error,feedback}:ViewProps){
 const rows=barChecklistItems[phase],done=snapshot?.completions.filter(c=>c.phase===phase).length;
 return <section className={`card ${styles.panel}`} aria-label="Bar checklists">
  <div className="cardhead"><h3>Bar checklists</h3><span>{done===undefined?'SAVED STATUS UNAVAILABLE':`${done} / ${rows.length} DONE`}</span></div>
  <div className={styles.toolbar}><div className={styles.phases} role="group" aria-label="Choose checklist">{(['OPENING','CLOSING'] as const).map(value=><button type="button" className={`btn ${phase===value?'primary':''}`} aria-pressed={phase===value} disabled={Boolean(pending)} onClick={()=>onPhase(value)} key={value}>{value==='OPENING'?'Opening':'Closing'}</button>)}</div><label>Operating day<input type="date" value={date} max={snapshot?.operatingDate} disabled={Boolean(pending)} onChange={e=>onDate(e.target.value)}/></label><button type="button" className="btn" disabled={Boolean(pending)} onClick={onRefresh}>Refresh saved list</button></div>
  <p className="policy">07:00–07:00 CDMX · after-midnight closing stays with the previous operating day. {snapshot&&snapshot.date!==snapshot.operatingDate?'Past day · read only.':'Record each completed task for this operating day.'}</p>
  {error&&<p className={styles.error} role="alert">{error}</p>}{feedback&&<p className={styles.feedback} role="status">{feedback}</p>}
  <ol className={styles.list}>{rows.map((item,index)=>{const completion=snapshot?.completions.find(c=>c.phase===phase&&c.itemId===item.id);return <li className={styles.item} key={item.id}><span className={styles.number}>{String(index+1).padStart(2,'0')}</span><div><b>{item.title}</b><p>{item.instructions}</p>{completion&&<small>Saved · {completion.completedBy} · {clock(completion.completedAt)} CDMX</small>}</div><button type="button" className={`btn ${completion?'': 'primary'}`} disabled={Boolean(completion)||!canComplete||Boolean(pending)} aria-label={`${completion?'Done':'Mark done'}: ${item.title}`} onClick={()=>onComplete(item.id)}>{completion?'✓ Done':pending===item.id?'Saving…':'Mark done'}</button></li>})}</ol>
  {!canComplete&&snapshot&&snapshot.date===snapshot.operatingDate&&<p className="policy">Read only · completing tasks requires Bar checklist access.</p>}
 </section>;
}

/** Saved-only, user-triggered commands. No provider calls, automatic initialization writes or polling. */
export default function BarChecklists(){
 const {user,profile,verification}=useAccessSession(),identity=user&&profile?clientSecurityIdentity(user,profile):null;
 const [snapshot,setSnapshot]=useState<BarChecklistSnapshot|null>(null),[date,setDate]=useState(''),[phase,setPhase]=useState<BarChecklistPhase>('OPENING'),[pending,setPending]=useState<string|null>(null),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[refresh,setRefresh]=useState(0);
 const scope=useRef(identity);scope.current=identity;
 const canRead=Boolean(identity&&profile&&hasPropertyAccess(profile,BAR_CHECKLIST_PROPERTY)&&hasPermission(profile,'BAR_VIEW'));
 const load=useCallback(async(signal?:AbortSignal)=>{if(!canRead)return;const key=identity;try{const response=await fetch('/api/bar/checklists'+(date?'?date='+encodeURIComponent(date):''),{cache:'no-store',signal});const value=await response.json();if(scope.current!==key||signal?.aborted)return;if(!response.ok||!value.ok)throw Error(value.error||'Saved checklist unavailable.');setSnapshot(value.data);setError('');}catch(e){if(scope.current!==key||signal?.aborted)return;setError(e instanceof Error?e.message:'Saved checklist unavailable.');setSnapshot(null);}},[canRead,identity,date]);
 useEffect(()=>{setSnapshot(null);setFeedback('');setError('');setPending(null);const abort=new AbortController();void load(abort.signal);return()=>abort.abort();},[load,refresh]);
 if(!canRead||verification==='UNAUTHENTICATED')return null;
 const complete=async(itemId:string)=>{if(!snapshot||pending||!profile)return;const key=identity;setPending(itemId);setFeedback('');setError('');try{const response=await fetch('/api/bar/checklists',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({date:snapshot.date,phase,itemId,expectedRevision:snapshot.revision,operationId:crypto.randomUUID()})});const value=await response.json();if(scope.current!==key)return;if(!response.ok||!value.ok)throw Error(value.error||'Completion was not confirmed. Refresh saved list before trying again.');setSnapshot(value.data);setFeedback('Completion saved.');}catch(e){if(scope.current===key)setError(e instanceof Error?e.message:'Completion outcome unconfirmed. Refresh saved list before trying again.');}finally{if(scope.current===key)setPending(null);}};
 return <BarChecklistView snapshot={snapshot} phase={phase} onPhase={setPhase} date={date||snapshot?.date||''} onDate={value=>{setSnapshot(null);setDate(value);}} onRefresh={()=>setRefresh(v=>v+1)} onComplete={complete} canComplete={Boolean(snapshot&&snapshot.date===snapshot.operatingDate&&profile&&hasPermission(profile,'BAR_CHECKLIST_EXECUTE'))} pending={pending} error={error} feedback={feedback}/>;
}
