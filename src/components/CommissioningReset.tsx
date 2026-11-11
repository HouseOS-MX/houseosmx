'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {COMMISSIONING_PROPERTY,type ResetCommand,type ResetPreview,type ResetReceipt} from '@/domain/commissioning-reset';
import styles from './CommissioningReset.module.css';
const endpoint='/api/system/commissioning-reset';
const labels:Record<string,string>={ORIGIN_UNPROVEN:'Origin not established',OTHER_POLICY:'Other policy',STARTED_OR_ASSIGNED:'Started or assigned work',EVIDENCE_OR_VERIFICATION:'Evidence or verification recorded',LINKED_CONSEQUENCE:'Linked consequence',INCOMING_REFERENCE:'Referenced by another Requirement',SAVED_TASK_REFERENCE:'Saved or historical work reference',LIFECYCLE_CONTROL:'Human lifecycle control',ROOM_SAFETY:'Room safety state',AUDITED_WORK_OR_HUMAN_ACTION:'Audited work or human action',UNRESOLVED_CHRONOLOGY:'Timestamp needs review'};
export function CommissioningReset(){
 const {user,profile,verification}=useAccessSession(),identity=useRef(user.id),epoch=useRef(0),inFlight=useRef(false);identity.current=user.id;
 const allowed=Boolean(profile&&user.role==='Owner'&&hasPropertyAccess(profile,COMMISSIONING_PROPERTY)&&hasPermission(profile,'SYSTEM_CONFIG_EDIT'));
 const [preview,setPreview]=useState<ResetPreview|null>(null),[receipt,setReceipt]=useState<ResetReceipt|null>(null),[reason,setReason]=useState(''),[pending,setPending]=useState<ResetCommand|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const key='houseos-commissioning-reset:'+user.id;
 useEffect(()=>{epoch.current++;inFlight.current=false;setPreview(null);setReceipt(null);setReason('');setError('');setBusy(false);setPending(null);try{const v=JSON.parse(sessionStorage.getItem(key)||'null');if(v?.expectedActorId===user.id){setPending(v);setReason(v.reason);}}catch{/* No saved request exists. */}},[user.id,key]);
 async function readResult(command?:ResetCommand){
  if(inFlight.current||verification!=='AUTHENTICATED')return;const owner=user.id,version=epoch.current;inFlight.current=true;setBusy(true);setError('');
  try{const response=await fetch(endpoint+(command?'?requestId='+encodeURIComponent(command.requestId):''),{cache:'no-store'}),data=await response.json();if(identity.current!==owner||epoch.current!==version)return;
   if(!response.ok||!data.ok||data.actorId!==owner)throw Error(data.error||'Reset preview is unavailable.');
   if(command){if(data.receipt){if(data.receipt.requestId!==command.requestId||data.receipt.actorUserId!==owner)throw Error('The recorded result belongs to a different request or account.');setReceipt(data.receipt);setPending(null);sessionStorage.removeItem(key);setPreview(null);}else setError('No recorded result was found for this request. You may retry the same request; do not start a different reset.');}
   else{setPreview(data);setReceipt(data.lastReceipt||null);}
  }catch(e){if(identity.current===owner&&epoch.current===version)setError(e instanceof Error?e.message:'Reset preview is unavailable.');}
  finally{if(identity.current===owner&&epoch.current===version){inFlight.current=false;setBusy(false);}}
 }
 async function execute(retry?:ResetCommand){
  if(inFlight.current||verification!=='AUTHENTICATED'||!allowed)return;
  const command=retry||{requestId:crypto.randomUUID(),previewToken:preview?.token||'',reason:reason.trim(),expectedActorId:user.id};
  if(!retry&&(!preview?.available||!preview.complete||!preview.token||reason.trim().length<8))return;
  const owner=user.id,version=epoch.current;inFlight.current=true;setBusy(true);setError('');setPending(command);
  // If local persistence fails, do not submit an action whose retry identity would be lost.
  try{sessionStorage.setItem(key,JSON.stringify(command));}catch{setError('This browser cannot retain the request safely. Nothing was submitted.');setPending(null);inFlight.current=false;setBusy(false);return;}
  try{const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command)}),data=await response.json();if(identity.current!==owner||epoch.current!==version)return;
   if(response.status===409){sessionStorage.removeItem(key);setPending(null);setPreview(null);throw Error('Sources changed. Your reason is retained; review a fresh preview.');}
   if(!response.ok||!data.ok||data.receipt?.requestId!==command.requestId||data.receipt?.actorUserId!==owner)throw Error(data.error||'Reset result is uncertain. Check the recorded result before retrying.');
   setReceipt(data.receipt);setPending(null);setPreview(null);sessionStorage.removeItem(key);
  }catch(e){if(identity.current===owner&&epoch.current===version)setError(e instanceof Error?e.message:'Reset result is uncertain. Check the recorded result before retrying.');}
  finally{if(identity.current===owner&&epoch.current===version){inFlight.current=false;setBusy(false);}}
 }
 if(!allowed)return <p role="alert">Owner access to Apapacho system settings is required. No reset information was loaded.</p>;
 return <section className={styles.card} aria-labelledby="commissioning-reset-title">
  <div className="eyebrow">Owner · commissioning</div><h1 id="commissioning-reset-title">Reset commissioning backlog</h1>
  <p>Remove obsolete, automatically generated daily stayover Requirements from before the current House operating day. This is not completed work and does not make pre-launch performance valid.</p>
  <p><strong>Guest and bed facts, real work evidence, manual cases, schedules, People, financial history and audit records stay intact.</strong> Current conditions can still create applicable work. This does not release blocked beds or certify Housekeeping.</p>
  {verification!=='AUTHENTICATED'&&<p role="alert">Session verification is unavailable. Your reason and request are retained; reset actions are paused.</p>}
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  <div aria-live="polite">{busy&&<p>Checking the canonical result…</p>}{receipt&&<div role="status" className={styles.receipt}><h2>Reset recorded</h2><p><strong>{receipt.removed.toLocaleString()} commissioning Requirements removed.</strong> No performed, VERIFIED or READY result was recorded.</p><p>Historical generation cutoff: {receipt.cutoffDay}. Recorded by {receipt.actor}.</p><time dateTime={receipt.recordedAt}>{receipt.recordedAt}</time><p>Reason: {receipt.reason}</p><details><summary>Registration receipt</summary><p>Request {receipt.requestId}</p><p>Other historical records and sources remain unchanged. Go-live has not been set by this action.</p></details></div>}</div>
  {pending?<div className={styles.actions}><p>A reset request is pending confirmation. Keep the same request ID across retries.</p><p>Reason: {pending.reason}</p><details><summary>Pending request</summary><p>{pending.requestId}</p></details><button className="btn" disabled={busy||verification!=='AUTHENTICATED'} onClick={()=>void readResult(pending)}>Check recorded result</button><button className="btn" disabled={busy||verification!=='AUTHENTICATED'} onClick={()=>void execute(pending)}>Retry same request</button></div>:<>
   <button className="btn" disabled={busy||verification!=='AUTHENTICATED'} onClick={()=>void readResult()}>Review reset scope</button>
   {preview&&!preview.available&&<p role="status">{preview.reason||'Reset is disabled outside DEVELOPMENT before go-live.'}</p>}
   {preview?.available&&<div className={styles.preview}><h2>{preview.eligible?.toLocaleString()} eligible commissioning Requirements</h2><p>Daily stayover service dated before <strong>{preview.cutoffDay}</strong>. {preview.candidates?.toLocaleString()} historical candidates checked.</p><time dateTime={preview.observedAt}>Preview confirmed {preview.observedAt}</time>
    <details><summary>Excluded records and safeguards</summary><ul>{Object.entries(preview.exclusions||{}).map(([name,count])=><li key={name}>{labels[name]||name}: {count.toLocaleString()}</li>)}</ul><p>Only the reviewed obsolete daily-service class is reset. Other Requirements and actual conditions are not a clearable queue. Earlier generated daily service cannot be recreated behind the cutoff.</p></details>
    <label htmlFor="commissioning-reset-reason">Reason for this commissioning reset</label><textarea id="commissioning-reset-reason" value={reason} maxLength={500} rows={3} onChange={e=>setReason(e.target.value)}/>
    <button className="btn primary" disabled={busy||verification!=='AUTHENTICATED'||reason.trim().length<8||!preview.complete} onClick={()=>void execute()}>Reset {preview.eligible?.toLocaleString()} commissioning Requirements</button>
   </div>}
  </>}
 </section>;
}
