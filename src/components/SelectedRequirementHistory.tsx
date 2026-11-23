'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {COMMISSIONING_PROPERTY} from '@/domain/commissioning-reset';
import {ATTENTION_SELECTION_DIGEST,attentionSelection,validAttentionPartition,type AttentionSelection,type AttentionHistoryCommand,type AttentionHistoryReceipt,type AttentionHistoryPreview} from '@/domain/requirement-attention-history';
import styles from './CommissioningReset.module.css';
const endpoint='/api/system/requirement-attention-history';
const receiptMatches=(r:AttentionHistoryReceipt|undefined,c:AttentionHistoryCommand)=>Boolean(r&&r.operation==='SELECTED_ATTENTION_HISTORY'&&r.requestId===c.requestId&&r.actorUserId===c.expectedActorId&&r.propertyId===COMMISSIONING_PROPERTY&&r.selectionDigest===ATTENTION_SELECTION_DIGEST&&r.previewToken===c.previewToken&&r.reason===c.reason.trim()&&validAttentionPartition(r)&&r.outcome===(r.actualRetired===0?'NO_ACTION_REQUIRED':'HISTORY_RECORDED')&&r.maintenanceKept===1&&r.removed===0);
export function SelectedRequirementHistory(){
 const {user,profile,verification}=useAccessSession();
 const allowed=Boolean(user.active&&user.role==='Owner'&&profile&&hasPropertyAccess(profile,COMMISSIONING_PROPERTY)&&hasPermission(profile,'SYSTEM_CONFIG_EDIT'));
 const scope=user.id+'|'+allowed+'|'+verification,identity=useRef({scope,epoch:0}),flight=useRef(false);
 if(identity.current.scope!==scope)identity.current={scope,epoch:identity.current.epoch+1};
 const [selection,setSelection]=useState<AttentionSelection|null>(null),[preview,setPreview]=useState<AttentionHistoryPreview|null>(null),[reason,setReason]=useState(''),[pending,setPending]=useState<AttentionHistoryCommand|null>(null),[receipt,setReceipt]=useState<AttentionHistoryReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const key='houseos-selected-requirement-history:'+user.id;
 useEffect(()=>{flight.current=false;setSelection(null);setPreview(null);setReason('');setPending(null);setReceipt(null);setError('');setBusy(false);
  if(!allowed||verification!=='AUTHENTICATED')return;
  try{const saved=JSON.parse(sessionStorage.getItem(key)||'null');if(saved?.operation==='SELECTED_ATTENTION_HISTORY'&&saved.expectedActorId===user.id){setPending(saved);setReason(saved.reason);setSelection(attentionSelection(saved.selection));}}catch{setError('The saved request cannot be read. Do not submit a replacement until its original receipt is checked.');}
 // Account changes discard private form state. A temporary verification pause
 // only invalidates in-flight responses; it must not discard a pending identity.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key,user.id]);
 useEffect(()=>{flight.current=false;setBusy(false);if(!allowed||verification!=='AUTHENTICATED')setPreview(null);},[scope,allowed,verification]);
 const enabled=allowed&&verification==='AUTHENTICATED';
 async function loadFile(file:File|undefined){if(!file||!enabled||flight.current||pending)return;const owner=identity.current;setError('');setPreview(null);setSelection(null);try{if(file.size>32768)throw Error('The reviewed selection file is too large.');const s=attentionSelection(JSON.parse(await file.text()));if(identity.current===owner)setSelection(s);}catch(e){if(identity.current===owner)setError(e instanceof Error?e.message:'Selection unavailable.');}}
 async function lookup(c:AttentionHistoryCommand,owner:{scope:string;epoch:number}){
  const response=await fetch(endpoint+'?requestId='+encodeURIComponent(c.requestId),{cache:'no-store'}),data=await response.json();
  if(identity.current!==owner)return;
  if(!response.ok||!data.ok||data.actorId!==c.expectedActorId||!receiptMatches(data.receipt,c))throw Error(data.error||'No matching confirmed receipt was found. Keep this request; do not start a replacement.');
  setReceipt(data.receipt);setPreview(null);setPending(null);
 }
 async function run(action:'preview'|'commit'|'lookup',retry?:AttentionHistoryCommand){
  if(!enabled||flight.current)return;const owner=identity.current;flight.current=true;setBusy(true);setError('');
  try{
   if(action==='lookup'){if(retry)await lookup(retry,owner);return;}
   if(!selection)throw Error('Load the exact reviewed selection first.');
   if(action==='preview'){
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({operation:'PREVIEW_SELECTED_ATTENTION',expectedActorId:user.id,selection})}),data=await response.json();
    if(identity.current!==owner)return;if(!response.ok||!data.ok||data.actorId!==user.id)throw Error(data.error||'The selection preview is unavailable.');if(data.available&&data.complete&&!validAttentionPartition(data))throw Error('The approved target counts do not reconcile. Nothing may be submitted.');setPreview(data);return;
   }
   if(!retry&&(!preview?.available||!preview.complete||reason.trim().length<8))throw Error('Review the exact scope and enter a reason first.');
   const c:AttentionHistoryCommand=retry||{operation:'SELECTED_ATTENTION_HISTORY',expectedActorId:user.id,requestId:crypto.randomUUID(),previewToken:preview?.token||'',reason:reason.trim(),selection};
   // Retain the original identity before sending; no success before independent readback.
   try{sessionStorage.setItem(key,JSON.stringify(c));}catch{throw Error('This browser cannot safely retain the request. Nothing was submitted.');}setPending(c);
   const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(c)}),data=await response.json();
   if(identity.current!==owner)return;
   if(response.status===409){sessionStorage.removeItem(key);setPending(null);setPreview(null);throw Error('The selected versions or evidence changed. Nothing was retired. Keep the reviewed selection unchanged and return for review.');}
   if(!response.ok||!data.ok||data.actorId!==user.id||!receiptMatches(data.receipt,c))throw Error(data.error||'Save confirmation is uncertain. Check the original request receipt before retrying.');
   await lookup(c,owner);
  }catch(e){if(identity.current===owner)setError(e instanceof Error?e.message:'Canonical result unavailable.');}
  finally{if(identity.current===owner){flight.current=false;setBusy(false);}}
 }
 if(!allowed)return null;
 return <section className={styles.card} aria-labelledby="selected-history-title">
  <div className="eyebrow">Owner · exact reviewed selection</div><h2 id="selected-history-title">Retain selected attention versions as history</h2>
  <p>This action covers only the 51 reviewed alert versions. Targets already VERIFIED are skipped without changes. Keep the Maintenance ticket and every new, changed or unselected item. Original work, evidence, physical holds and statuses remain unchanged; this records no completion, verification or READY result.</p>
  {!enabled&&<p role="alert">Owner session verification is unavailable. Actions are paused.</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}
  {receipt?<div role="status" className={styles.receipt}><h3>{receipt.actualRetired===0?'No retirement needed':'Administrative history confirmed'}</h3><p>{receipt.actualRetired} selected versions retained as history; {receipt.alreadyVerifiedSkipped} already VERIFIED targets skipped unchanged. Maintenance kept. No Requirement or work record removed.</p><p>Recorded by {receipt.actor} · <time dateTime={receipt.recordedAt}>{receipt.recordedAt}</time></p><p>Reason: {receipt.reason}</p><details><summary>Receipt and preservation</summary><p>Request {receipt.requestId} · {receipt.approvedTargets} approved targets</p><p>Global baseline and source clocks unchanged. Meaningful new work or source changes can bring a Requirement back into attention.</p></details></div>:pending?<div className={styles.actions}><p>Saved request {pending.requestId}. Check its recorded receipt before retrying; do not start a replacement.</p><button className="btn" disabled={!enabled||busy} onClick={()=>void run('lookup',pending)}>Check recorded receipt</button><button className="btn" disabled={!enabled||busy} onClick={()=>void run('commit',pending)}>Retry same request</button></div>:<>
   <label htmlFor="selected-history-file">Reviewed selection file</label><input id="selected-history-file" type="file" accept="application/json,.json" disabled={!enabled||busy} onChange={e=>void loadFile(e.target.files?.[0])}/>
   {selection&&<><p>51 exact saved versions · 1 Maintenance version excluded · reviewed <time dateTime={selection.reviewedAt}>{selection.reviewedAt}</time></p><button className="btn" disabled={!enabled||busy} onClick={()=>void run('preview')}>Review selected versions</button></>}
   {preview&&<div className={styles.preview}><p role="status">{preview.available&&preview.complete?`${preview.approvedTargets} approved targets: ${preview.actualRetired} exact versions to retain as history; ${preview.alreadyVerifiedSkipped} already VERIFIED to skip unchanged. Maintenance is excluded.`:preview.reason||'The selected versions or authority changed. Nothing may be retired.'}</p>{preview.available&&preview.complete&&<><label htmlFor="selected-history-reason">Administrative reason</label><textarea id="selected-history-reason" rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/><button className="btn primary" disabled={!enabled||busy||reason.trim().length<8} onClick={()=>void run('commit')}>{preview.actualRetired===0?'Record no-action receipt':`Retain ${preview.actualRetired} selected alert versions as history`}</button></>}</div>}
  </>}{busy&&<p role="status">Checking the canonical result…</p>}
 </section>;
}
