'use client';
import {isCommissioningHistoryReceipt} from '@/domain/commissioning-history';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {COMMISSIONING_PROPERTY,type ResetCommand} from '@/domain/commissioning-reset';
import type {CommissioningHistoryPreview as ResetPreview,CommissioningHistoryReceipt as ResetReceipt} from '@/domain/commissioning-history';
import styles from './CommissioningReset.module.css';
const endpoint='/api/system/commissioning-history';
const labels:Record<string,string>={CURRENT_OR_FUTURE:"Current or future service",SOURCE_NOT_CLEARED:"Source remains active or clearance is unconfirmed",SOURCE_LEDGER_UNAVAILABLE:"Source evidence unavailable",SOURCE_DATE_UNKNOWN:"Source date needs review",SOURCE_IDENTITY_UNKNOWN:"Source identity needs review",SOURCE_HUMAN_RESOLUTION:"Recorded human resolution or work",WORK_STARTED:"Work started",WORK_EVIDENCE:"Work evidence or verification",LINKED_RECORD:"Linked operational record",INCOMING_REFERENCE:"Referenced by other work",TASK_REFERENCE:"Saved or archived task reference",ALREADY_HISTORY:"Already retained as commissioning history",ORIGIN_UNPROVEN:"Origin not established",OTHER_POLICY:"Other policy",LIFECYCLE_CONTROL:"Existing human lifecycle control",AUDITED_WORK:"Recorded work or action",CHRONOLOGY:"Timestamp needs review"};
export function CommissioningHistory(){
 const {user,profile,verification}=useAccessSession(),identity=useRef(user.id),epoch=useRef(0),inFlight=useRef(false);identity.current=user.id;
 const allowed=Boolean(profile&&user.role==='Owner'&&hasPermission(profile,'GUEST_VIEW')&&hasPermission(profile,'BED_DISCREPANCY_RECONCILE')&&hasPropertyAccess(profile,COMMISSIONING_PROPERTY)&&hasPermission(profile,'SYSTEM_CONFIG_EDIT'));
 const [preview,setPreview]=useState<ResetPreview|null>(null),[receipt,setReceipt]=useState<ResetReceipt|null>(null),[reason,setReason]=useState(''),[pending,setPending]=useState<ResetCommand|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const key='houseos-commissioning-history:'+user.id;
 useEffect(()=>{epoch.current++;inFlight.current=false;setPreview(null);setReceipt(null);setReason('');setError('');setBusy(false);setPending(null);try{const v=JSON.parse(sessionStorage.getItem(key)||'null');if(v?.expectedActorId===user.id){setPending(v);setReason(v.reason);}}catch{/* No saved request exists. */}},[user.id,key]);
 async function readResult(command?:ResetCommand){
  if(inFlight.current||verification!=='AUTHENTICATED')return;const owner=user.id,version=epoch.current;inFlight.current=true;setBusy(true);setError('');
  try{const response=await fetch(endpoint+(command?'?requestId='+encodeURIComponent(command.requestId):''),{cache:'no-store'}),data=await response.json();if(identity.current!==owner||epoch.current!==version)return;
   if(!response.ok||!data.ok||data.actorId!==owner)throw Error(data.error||'Reset preview is unavailable.');
   if(command){if(data.receipt){if(!isCommissioningHistoryReceipt(data.receipt))throw Error('The recorded result is incomplete; keep this request and check again.');if(data.receipt.requestId!==command.requestId||data.receipt.actorUserId!==owner)throw Error('The recorded result belongs to a different request or account.');setReceipt(data.receipt);setPending(null);sessionStorage.removeItem(key);setPreview(null);}else setError('No recorded result was found for this request. You may retry the same request; do not start a different reset.');}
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
   if(!response.ok||!data.ok||data.receipt?.requestId!==command.requestId||data.receipt?.actorUserId!==owner||!isCommissioningHistoryReceipt(data.receipt))throw Error(data.error||'Reset result is uncertain. Check the recorded result before retrying.');
   setReceipt(data.receipt);setPending(null);setPreview(null);sessionStorage.removeItem(key);
  }catch(e){if(identity.current===owner&&epoch.current===version)setError(e instanceof Error?e.message:'Reset result is uncertain. Check the recorded result before retrying.');}
  finally{if(identity.current===owner&&epoch.current===version){inFlight.current=false;setBusy(false);}}
 }
 if(!allowed)return <p role="alert">Owner access to Apapacho system settings is required. No reset information was loaded.</p>;
 return <section className={styles.card} aria-labelledby="commissioning-capacity-title">
  <div className="eyebrow">Owner · commissioning</div><h2 id="commissioning-capacity-title">Record commissioning history</h2>
  <p>Retire only the reviewed historical automatic controls and room-move alerts from the active commissioning queue. Original cases, capacity records, Requirement backing and source facts remain unchanged.</p>
  <p><strong>Guest and bed facts, real work evidence, manual cases, schedules, People, financial history and audit records stay intact.</strong> Current conditions can still create applicable work. This does not release blocked beds or certify Housekeeping.</p>
  {verification!=='AUTHENTICATED'&&<p role="alert">Session verification is unavailable. Your reason and request are retained; commissioning actions are paused.</p>}
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  <div aria-live="polite">{busy&&<p>Checking the canonical result…</p>}{receipt&&<div role="status" className={styles.receipt}><h3>Commissioning retirement recorded</h3><p><strong>{receipt.retired.toLocaleString()} controls and alerts retained as commissioning history.</strong> This is administrative history, not performed work, guest recovery, Cleaning acceptance or READY capacity.</p><p>Capacity controls: {receipt.classes.capacity.retired.toLocaleString()}. Room-move alerts: {receipt.classes.roomMoves.retired.toLocaleString()} across {receipt.classes.roomMoves.unitCount.toLocaleString()} units. These alerts do not establish that a bed is clean or READY.</p><p>Past service before: {receipt.cutoffDay}. Recorded by {receipt.actor}.</p><time dateTime={receipt.recordedAt}>{receipt.recordedAt}</time><p>Reason: {receipt.reason}</p><details><summary>Registration receipt</summary><p>Request {receipt.requestId}</p><p>Other historical records and sources remain unchanged. Go-live has not been set by this action.</p></details></div>}</div>
  {pending?<div className={styles.actions}><p>A reset request is pending confirmation. Keep the same request ID across retries.</p><p>Reason: {pending.reason}</p><details><summary>Pending request</summary><p>{pending.requestId}</p></details><button className="btn" disabled={busy||verification!=='AUTHENTICATED'} onClick={()=>void readResult(pending)}>Check recorded result</button><button className="btn" disabled={busy||verification!=='AUTHENTICATED'} onClick={()=>void execute(pending)}>Retry same request</button></div>:<>
   <button className="btn" disabled={busy||verification!=='AUTHENTICATED'} onClick={()=>void readResult()}>Review commissioning scope</button>
   {preview&&!preview.available&&<p role="status">{preview.reason||'Reset is disabled outside DEVELOPMENT before go-live.'}</p>}
   {preview?.available&&<div className={styles.preview}><h3>{preview.eligible?.toLocaleString()} eligible historical controls and alerts</h3><p>Past service before <strong>{preview.cutoffDay}</strong>. {preview.candidates?.toLocaleString()} candidates checked.</p><time dateTime={preview.observedAt}>Preview confirmed {preview.observedAt}</time>{preview.classes&&<ul><li>Past capacity controls: {preview.classes.capacity.eligible.toLocaleString()} eligible / {preview.classes.capacity.candidates.toLocaleString()} checked.</li><li>Historical automatic room-move alerts: {preview.classes.roomMoves.eligible.toLocaleString()} eligible / {preview.classes.roomMoves.candidates.toLocaleString()} checked, affecting {preview.classes.roomMoves.affectedUnits.toLocaleString()} units. Independent physical readiness remains unconfirmed.</li></ul>}
    <details><summary>Excluded records and safeguards</summary><ul>{Object.entries(preview.exclusions||{}).map(([name,count])=><li key={name}>{labels[name]||name}: {count.toLocaleString()}</li>)}</ul><p>Only the reviewed eligible classes are retired. Current/future controls, human work, linked evidence and independent safety holds stay protected. Missing physical readiness remains UNCONFIRMED. All original cases, Requirement identities, references and history remain intact.</p></details>
    <label htmlFor="commissioning-capacity-reason">Reason for this commissioning disposition</label><textarea id="commissioning-capacity-reason" value={reason} maxLength={500} rows={3} onChange={e=>setReason(e.target.value)}/>
    <button className="btn primary" disabled={busy||verification!=='AUTHENTICATED'||reason.trim().length<8||!preview.complete||!preview.eligible} onClick={()=>void execute()}>Record {preview.eligible?.toLocaleString()} commissioning dispositions</button>
   </div>}
  </>}
 </section>;
}
