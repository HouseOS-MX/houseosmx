'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {BAR_CHECKLIST_PROPERTY,barChecklistItems,isBarChecklistDate,type BarChecklistCommand,type BarChecklistPhase,type BarChecklistSnapshot} from '@/domain/bar-checklists';
import {linkedBarChecklist} from '@/domain/handover-bar-links';
import styles from './BarChecklists.module.css';

type ViewProps={focusPhase?:BarChecklistPhase;snapshot:BarChecklistSnapshot|null;date:string;onDate:(date:string)=>void;onRefresh:()=>void;onComplete:(phase:BarChecklistPhase,itemId:string)=>void;onRetry:()=>void;canComplete:boolean;pending:string|null;unconfirmed:boolean;error:string;feedback:string};
const clock=(iso:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));
export function BarChecklistView({focusPhase,snapshot,date,onDate,onRefresh,onComplete,onRetry,canComplete,pending,unconfirmed,error,feedback}:ViewProps){
 const linkedList=useRef<HTMLDetailsElement>(null),landed=useRef(false);
 useEffect(()=>{
  const list=linkedList.current;
  if(!list||landed.current||(!snapshot&&!error))return;
  landed.current=true;
  list.open=true;
  const target=(snapshot&&list.querySelector<HTMLElement>('li[data-pending]'))||list.querySelector('summary');
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'center'});
 },[focusPhase,snapshot,error]);
 const current=snapshot&&snapshot.date===snapshot.operatingDate&&snapshot.date===date&&!unconfirmed&&!error;
 const remaining=barChecklistItems.OPENING.filter(item=>!snapshot?.completions.some(c=>c.phase==='OPENING'&&c.itemId===item.id));
 return <section className={`card ${styles.panel}`} aria-label="Bar checklists">
  <div className="cardhead"><h3>Bar checklists</h3><span>{snapshot?`${snapshot.completions.length} / 26 DONE`:'SAVED STATUS UNAVAILABLE'}</span></div>
  {current&&<p className={styles.readiness} role="status"><b>Bar opening</b> · {remaining.length
   ? <>{remaining.length} left · Next unchecked task: {remaining[0].title}</>
   : 'All opening checks recorded'}</p>}
  <div className={styles.toolbar}><label>Operating day<input type="date" value={date} max={snapshot?.operatingDate} disabled={Boolean(pending)||unconfirmed} onChange={e=>onDate(e.target.value)}/></label><button type="button" className="btn" disabled={Boolean(pending)} onClick={onRefresh}>Refresh saved list</button>{unconfirmed&&<button type="button" className="btn" disabled={Boolean(pending)} onClick={onRetry}>Retry same save</button>}</div>
  <p className="policy">07:00–07:00 CDMX · after-midnight closing stays with the previous operating day. {snapshot&&snapshot.date!==snapshot.operatingDate?'Past day · read only.':'Open a list to record completed tasks.'}</p>
  {error&&<p className={styles.error} role="alert">{error}</p>}{feedback&&<p className={styles.feedback} role="status">{feedback}</p>}
  {(['OPENING','CLOSING'] as const).map(phase=><details ref={phase===focusPhase?linkedList:undefined} className={styles.checklist} aria-label={`${phase.toLowerCase()} checklist`} key={phase}><summary><b>{phase==='OPENING'?'Opening':'Closing'}</b><span>{snapshot?`${snapshot.completions.filter(c=>c.phase===phase).length} / ${barChecklistItems[phase].length} done`:'Saved status unavailable'}</span></summary><ol className={styles.list}>{barChecklistItems[phase].map((item,index)=>{const completion=snapshot?.completions.find(c=>c.phase===phase&&c.itemId===item.id);return <li data-pending={completion?undefined:true} tabIndex={-1} className={styles.item} key={item.id}><span className={styles.number}>{String(index+1).padStart(2,'0')}</span><div><b>{item.title}</b><p>{item.instructions}</p>{completion&&<small>Saved · {completion.completedBy} · {clock(completion.completedAt)} CDMX</small>}</div><button type="button" className={`btn ${completion?'':'primary'}`} disabled={Boolean(completion)||!canComplete||Boolean(pending)||unconfirmed} aria-label={`${completion?'Done':'Mark done'}: ${item.title}`} onClick={()=>onComplete(phase,item.id)}>{completion?'✓ Done':pending===phase+':'+item.id?'Saving…':'Mark done'}</button></li>})}</ol></details>)}
  {!canComplete&&snapshot&&snapshot.date===snapshot.operatingDate&&<p className="policy">Read only · completing tasks requires confirmed Bar checklist access.</p>}
 </section>;
}
function snapshotFrom(value:unknown):BarChecklistSnapshot{
 const data=value as BarChecklistSnapshot;
 if(!data||data.version!==1||!isBarChecklistDate(data.date)||!isBarChecklistDate(data.operatingDate)||data.date>data.operatingDate||!Number.isSafeInteger(data.revision)||data.revision<0||!Array.isArray(data.completions)||data.completions.length>26)throw Error('Saved checklist response is unconfirmed. Refresh the saved list.');
 const seen=new Set<string>();for(const row of data.completions){const key=row?.phase+':'+row?.itemId;if(!row||!barChecklistItems[row.phase]?.some(item=>item.id===row.itemId)||!row.operationId||!row.completedBy||!Number.isFinite(Date.parse(row.completedAt))||seen.has(key))throw Error('Saved checklist response is unconfirmed. Refresh the saved list.');seen.add(key);}
 return data;
}
/** Saved-only reads and explicit commands. No provider calls, initialization writes or polling. */
export default function BarChecklists(){
 const {user,profile,verification}=useAccessSession(),identity=user&&profile?clientSecurityIdentity(user,profile):null;
 const [link]=useState(()=>linkedBarChecklist(globalThis.location?.search??''));
 const [date,setDate]=useState(link?.date??''),[saved,setSaved]=useState<{generation:number;data:BarChecklistSnapshot}|null>(null),[pending,setPending]=useState<string|null>(null),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[refresh,setRefresh]=useState(0),[unconfirmed,setUnconfirmed]=useState(false);
 const context=JSON.stringify([identity,verification,date]),boundary=useRef({context,generation:0}),intent=useRef<BarChecklistCommand|null>(null),busy=useRef(false);
 if(boundary.current.context!==context)boundary.current={context,generation:boundary.current.generation+1};
 const generation=boundary.current.generation,snapshot=saved?.generation===generation?saved.data:null;
 const canRead=Boolean(verification==='AUTHENTICATED'&&identity&&profile&&hasPropertyAccess(profile,BAR_CHECKLIST_PROPERTY)&&hasPermission(profile,'BAR_VIEW'));
 const load=useCallback(async(signal:AbortSignal)=>{
  if(!canRead)return;const token=boundary.current.generation;setSaved(null);
  const retry=intent.current,target=retry?.date||date;
  try{const response=await fetch('/api/bar/checklists'+(target?'?date='+encodeURIComponent(target):''),{cache:'no-store',signal}),value=await response.json();if(boundary.current.generation!==token||signal.aborted)return;
   if(!response.ok||!value.ok)throw Error(value.error||'Saved checklist unavailable.');const data=snapshotFrom(value.data);if(target&&data.date!==target)throw Error('Saved checklist date did not match. Nothing was changed.');setSaved({generation:token,data});
   if(retry){const receipt=data.completions.find(c=>c.operationId===retry.operationId&&c.phase===retry.phase&&c.itemId===retry.itemId),already=data.completions.some(c=>c.phase===retry.phase&&c.itemId===retry.itemId);if(receipt||already){intent.current=null;setUnconfirmed(false);setError('');setFeedback(receipt?'Completion confirmed from saved data.':'The task is already completed in the saved list.');}else setError('The earlier save is not confirmed. Retry the same save or refresh; do not record a new action.');}else setError('');
  }catch(e){if(boundary.current.generation!==token||signal.aborted)return;setError(e instanceof Error?e.message:'Saved checklist unavailable.');setSaved(null);}
 },[canRead,date,context]);
 useEffect(()=>{intent.current=null;busy.current=false;setUnconfirmed(false);setPending(null);setFeedback('');setError('');},[context]);
 useEffect(()=>{const abort=new AbortController();void load(abort.signal);return()=>abort.abort();},[load,refresh]);
 const submit=async(command:BarChecklistCommand)=>{
  if(busy.current||!canRead||!profile||!hasPermission(profile,'BAR_CHECKLIST_EXECUTE'))return;
  const token=boundary.current.generation;busy.current=true;intent.current=command;setPending(command.phase+':'+command.itemId);setUnconfirmed(false);setFeedback('');setError('');
  try{const response=await fetch('/api/bar/checklists',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command)}),value=await response.json();if(boundary.current.generation!==token)return;
   if(!response.ok||!value.ok){if(response.status>=400&&response.status<500){intent.current=null;setSaved(null);}throw Error(value.error||'Completion was not confirmed. Refresh saved list before trying again.');}
   const data=snapshotFrom(value.data);if(data.date!==command.date||!data.completions.some(c=>c.operationId===command.operationId&&c.phase===command.phase&&c.itemId===command.itemId))throw Error('Completion receipt is unconfirmed. Refresh saved list before retrying.');
   setSaved({generation:token,data});intent.current=null;setFeedback(value.warning||'Completion saved.');
  }catch(e){if(boundary.current.generation===token){setUnconfirmed(Boolean(intent.current));setError(e instanceof Error?e.message:'Completion outcome unconfirmed. Refresh the saved list before retrying.');}}
  finally{if(boundary.current.generation===token){busy.current=false;setPending(null);}}
 };
 if(!canRead)return null;
 return <BarChecklistView focusPhase={date===link?.date?link.phase:undefined} snapshot={snapshot} date={date||snapshot?.date||''} onDate={value=>{boundary.current.generation++;setSaved(null);setDate(value);setRefresh(v=>v+1);}} onRefresh={()=>{setFeedback('');setRefresh(v=>v+1);}} onComplete={(phase,itemId)=>{if(snapshot&&snapshot.date===snapshot.operatingDate&&!intent.current)void submit({version:1,date:snapshot.date,phase,itemId,expectedRevision:snapshot.revision,operationId:crypto.randomUUID()});}} onRetry={()=>{if(intent.current)void submit(intent.current);}} canComplete={Boolean(snapshot&&snapshot.date===snapshot.operatingDate&&profile&&hasPermission(profile,'BAR_CHECKLIST_EXECUTE'))} pending={pending} unconfirmed={unconfirmed} error={error} feedback={feedback}/>;
}
