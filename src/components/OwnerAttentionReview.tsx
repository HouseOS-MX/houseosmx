'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {OWNER_ATTENTION_PROPERTY,validOwnerAttentionList,validOwnerAttentionPreview,validOwnerAttentionReceipt,type OwnerAttentionList,type OwnerAttentionItem,type OwnerAttentionVersion,type OwnerAttentionPreview,type OwnerAttentionCommand,type OwnerAttentionReceipt} from '@/domain/owner-attention-review';
import styles from './OwnerAttentionReview.module.css';

type ReviewAction='load'|'preview'|'commit'|'lookup'|'retry'|'previous';
type ReviewProps={list:OwnerAttentionList|null;selected:string[];reason:string;preview:OwnerAttentionPreview|null;receipt:OwnerAttentionReceipt|null;pending:OwnerAttentionCommand|null;reference?:OwnerAttentionCommand|null;conflictConfirmed?:boolean;busy:boolean;error:string;enabled:boolean;onSelect:(id:string)=>void;onReason:(reason:string)=>void;onRun:(action:ReviewAction)=>void};
const words=(value:string)=>value.replaceAll('_',' ');
/** Same presenter is used in the isolated preview; no synthetic rows live here. */
export function OwnerAttentionReviewPanel(p:ReviewProps){
 const [page,setPage]=useState(0),pageSize=5;
 useEffect(()=>setPage(0),[p.list]);
 const pages=Math.max(1,Math.ceil((p.list?.items.length||0)/pageSize)),safePage=Math.min(page,pages-1);
 const lock=p.busy||!p.enabled||Boolean(p.pending);
 return <div className={styles.panel}>
  <h4>Review and archive selected alerts</h4>
  <p>Review current alerts and their protected work. Only untouched daily-service versions proven ended by the saved source can be archived here. Tasks, evidence, physical holds and statuses stay unchanged.</p>
  <p className={styles.preservation}>Maintenance stays visible. Nothing is selected automatically. Ended versions are already outside current attention: archiving them does not lower the current risk count.</p>
  {!p.enabled&&<p role="alert">Owner session verification is unavailable. Actions are paused.</p>}
  {p.error&&<p role="alert" className={styles.error}>{p.error}</p>}
  {p.receipt?<div className={styles.receipt} role="status"><strong>{p.receipt.archivedCount?`${p.receipt.archivedCount} alert versions archived`:'No archive needed'}</strong><p>{p.receipt.alreadyVerifiedSkipped} already verified, skipped unchanged. No work records removed or completed.</p><p>Recorded by {p.receipt.actor} · <time dateTime={p.receipt.recordedAt}>{p.receipt.recordedAt}</time></p><p>Reason: {p.receipt.reason}</p><details><summary>Receipt</summary><p>Request {p.receipt.requestId}</p><p>{p.receipt.selectedCount} selected · {p.receipt.archivedCount} archived · {p.receipt.alreadyVerifiedSkipped} skipped</p></details><div className={styles.actions}><button type="button" disabled={p.busy||!p.enabled} onClick={()=>p.onRun('load')}>Review current alerts</button></div></div>
  :p.pending?<div><p>Saved request {p.pending.requestId}. Check its recorded receipt before retrying; do not start a replacement.</p><div className={styles.actions}><button type="button" disabled={p.busy||!p.enabled} onClick={()=>p.onRun('lookup')}>Check recorded receipt</button><button type="button" disabled={p.busy||!p.enabled||p.conflictConfirmed} onClick={()=>p.onRun('retry')}>Retry same request</button>{p.conflictConfirmed&&<button type="button" disabled={p.busy||!p.enabled} onClick={()=>p.onRun('load')}>Review current alerts</button>}</div></div>
  :p.list?<>
   <p className={styles.source}>{words(p.list.sourceState)} · saved source {p.list.sourceAsOf||'unavailable'}<br/>Reviewed <time dateTime={p.list.observedAt}>{p.list.observedAt}</time> · {p.list.items.length} versions in this bounded review · {p.list.items.filter(r=>r.reviewState==='CURRENT_PROTECTED').length} current protected · {p.list.items.filter(r=>r.eligible).length} ended versions eligible</p>
   {!p.list.items.some(r=>r.eligible)&&<p>No eligible ended versions in this review. Current or uncertain work cannot be dismissed here; open its original work to resolve it.</p>}
   {!p.list.populationComplete&&<p>Coverage is incomplete. This list cannot establish the whole-house alert population.</p>}
   {p.reference&&<div className={styles.actions}><button type="button" disabled={lock} onClick={()=>p.onRun('previous')}>Check previous request receipt</button><small>Previous request {p.reference.requestId} remains recorded.</small></div>}
   <ul className={styles.list} aria-label="Current alert versions">{p.list.items.slice(safePage*pageSize,(safePage+1)*pageSize).map(item=><li key={item.id}>
    <label className={styles.row} aria-disabled={!item.eligible}><input type="checkbox" aria-label={`Select ${item.title}`} disabled={lock||!item.eligible} checked={p.selected.includes(item.id)} onChange={()=>p.onSelect(item.id)}/><span><b>{item.title}</b><span className={styles.meta}>{words(item.status)} · {item.ownerFunction} · {words(item.priority)} · {words(item.reviewState)}</span><span className={styles.qualification}>{item.qualification}</span></span></label>
    <Link className={styles.recordLink} href={`/operations/requirements/${encodeURIComponent(item.id)}`} prefetch={false}>Open original work</Link>
   </li>)}</ul>{pages>1&&<div className={styles.actions} aria-label="Loaded alert pages"><button type="button" disabled={safePage===0} onClick={()=>setPage(n=>n-1)}>Previous alerts</button><span>Page {safePage+1} of {pages} · {p.selected.length} selected across all pages</span><button type="button" disabled={safePage===pages-1} onClick={()=>setPage(n=>n+1)}>Next alerts</button></div>}
   <label className={styles.reason}>Why archive these alert versions?<textarea rows={2} maxLength={500} value={p.reason} disabled={lock} onChange={e=>p.onReason(e.target.value)}/></label>
   <div className={styles.actions}><button type="button" disabled={lock||!p.selected.length||p.reason.trim().length<8} onClick={()=>p.onRun('preview')}>Preview {p.selected.length||''} selected</button><button type="button" disabled={lock} onClick={()=>p.onRun('load')}>Reload current list</button></div>
   {p.preview&&<div className={styles.preview} role="status"><strong>{p.preview.selectedCount} selected · {p.preview.archiveCount} to archive · {p.preview.alreadyVerifiedSkipped} already verified{!p.preview.available&&` · ${p.preview.selectedCount-p.preview.archiveCount-p.preview.alreadyVerifiedSkipped} ineligible`}</strong><p>{p.preview.available?'Maintenance and unselected alerts stay visible. Original work, statuses, physical holds and history remain.':p.preview.reason||'The selected evidence changed. Nothing can be archived.'}</p>{p.preview.available&&<div className={styles.actions}><button className={styles.commit} type="button" disabled={lock} onClick={()=>p.onRun('commit')}>{p.preview.archiveCount?`Archive ${p.preview.archiveCount} selected alert versions`:'Record no-action receipt'}</button></div>}</div>}
  </>:<div className={styles.actions}><button type="button" disabled={lock} onClick={()=>p.onRun('load')}>Load current alerts</button></div>}
  {p.busy&&<p role="status">Checking the saved result…</p>}
 </div>;
}

const endpoint='/api/system/requirement-attention-review';
function receiptMatches(r:OwnerAttentionReceipt|undefined,c:OwnerAttentionCommand){return Boolean(r&&validOwnerAttentionReceipt(r)&&r.operation===c.operation&&r.requestId===c.requestId&&r.actorUserId===c.expectedActorId&&r.selectionDigest===c.selectionDigest&&r.previewToken===c.previewToken&&r.reason===c.reason&&r.selectedCount===c.versions.length);}
export function OwnerAttentionReview(){
 const {user,profile,verification}=useAccessSession();
 const allowed=Boolean(user.active&&user.role==='Owner'&&profile&&hasPropertyAccess(profile,OWNER_ATTENTION_PROPERTY)&&hasPermission(profile,'SYSTEM_CONFIG_EDIT'));
 const enabled=allowed&&verification==='AUTHENTICATED',scope=user.id+'|'+allowed+'|'+verification,identity=useRef({scope}),flight=useRef(false);
 if(identity.current.scope!==scope)identity.current={scope};
 const [list,setList]=useState<OwnerAttentionList|null>(null),[selected,setSelected]=useState<string[]>([]),[reason,setReason]=useState(''),[preview,setPreview]=useState<OwnerAttentionPreview|null>(null),[pending,setPending]=useState<OwnerAttentionCommand|null>(null),[reference,setReference]=useState<OwnerAttentionCommand|null>(null),[receipt,setReceipt]=useState<OwnerAttentionReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflictConfirmed,setConflictConfirmed]=useState(false);
 const key='houseos-owner-attention-review:'+user.id;
 const [stateScope,setStateScope]=useState(scope);
 useEffect(()=>{flight.current=false;setList(null);setSelected([]);setReason('');setPreview(null);setPending(null);setReference(null);setReceipt(null);setConflictConfirmed(false);setError('');setBusy(false);if(!allowed)return;try{const c=JSON.parse(sessionStorage.getItem(key)||'null');if(c?.operation==='ARCHIVE_SELECTED_ATTENTION'&&c.expectedActorId===user.id){setPending(c);setReference(c);setReason(c.reason);}}catch{setError('The saved request cannot be read. Check its original receipt before creating a replacement.');}},[key,user.id,allowed]);
 useEffect(()=>{flight.current=false;setBusy(false);setPreview(null);setList(null);setSelected([]);setStateScope(scope);},[scope,enabled]);
 async function run(action:ReviewAction){
  if(!enabled||flight.current)return;const owner=identity.current;flight.current=true;setBusy(true);setError('');
  const read=async(c:OwnerAttentionCommand|null)=>{if(!c)throw Error('Original request is unavailable.');const response=await fetch(endpoint+'?requestId='+encodeURIComponent(c.requestId),{cache:'no-store'}),data=await response.json();if(identity.current!==owner)return;if(!response.ok||!data.ok||data.actorId!==user.id||!receiptMatches(data.receipt,c))throw Error(data.error||'No matching receipt was found. Keep the original request.');setReceipt(data.receipt);setPending(null);setPreview(null);setConflictConfirmed(false);};
  try{
   if(action==='lookup'||action==='previous'){await read(action==='previous'?reference:pending);return;}
   if(action==='load'){if(pending&&!conflictConfirmed)return;const response=await fetch(endpoint,{cache:'no-store'}),data=await response.json();if(identity.current!==owner)return;if(!response.ok||!data.ok||data.actorId!==user.id||!validOwnerAttentionList(data.review))throw Error(data.error||'Current alerts are unavailable.');setList(data.review);setSelected([]);setReason('');setPreview(null);setReceipt(null);setPending(null);setConflictConfirmed(false);return;}
   const versions:OwnerAttentionVersion[]=(list?.items||[]).filter((item:OwnerAttentionItem)=>selected.includes(item.id)&&item.eligible).map(({id,updatedAt,rowHash})=>({id,updatedAt,rowHash}));
   if(action==='preview'){if(!versions.length||versions.length>100||reason.trim().length<8)throw Error('Select 1–100 exact alert versions and enter a reason first.');const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({operation:'PREVIEW_ATTENTION_ARCHIVE',expectedActorId:user.id,versions,reason:reason.trim()})}),data=await response.json();if(identity.current!==owner)return;if(!response.ok||!data.ok||data.actorId!==user.id)throw Error(data.error||'The preview is unavailable.');if(!validOwnerAttentionPreview(data.preview,versions))throw Error('Preview counts or selected versions do not reconcile. Nothing can be submitted.');setPreview(data.preview);return;}
   if(action==='commit'&&(!preview?.available||!versions.length||versions.length!==preview.selectedCount))throw Error('Review the selected scope first.');
   const command=action==='retry'?pending:{operation:'ARCHIVE_SELECTED_ATTENTION' as const,expectedActorId:user.id,requestId:crypto.randomUUID(),previewToken:preview!.token,selectionDigest:preview!.selectionDigest,reason:reason.trim(),versions};
   if(!command)throw Error('Original request is unavailable.');
   try{sessionStorage.setItem(key,JSON.stringify(command));}catch{throw Error('This browser cannot retain the request. Nothing was submitted.');}setPending(command);setReference(command);setConflictConfirmed(false);
   const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command)}),data=await response.json();if(identity.current!==owner)return;
   if(response.status===409){setPreview(null);const check=await fetch(endpoint+'?requestId='+encodeURIComponent(command.requestId),{cache:'no-store'}),saved=await check.json();if(identity.current!==owner)return;if(check.ok&&saved.ok&&saved.actorId===user.id&&receiptMatches(saved.receipt,command)){setReceipt(saved.receipt);setPending(null);return;}if(check.ok&&saved.ok&&saved.actorId===user.id&&saved.requestId===command.requestId&&saved.receipt===null&&data.notCommitted===true&&data.requestId===command.requestId){setConflictConfirmed(true);throw Error('Changed versions were not archived. The original request has no receipt; you can review the current list. Its reference is retained.');}throw Error('A conflict was reported, but the original result is not confirmed. Keep this request and check its receipt.');}
   if(!response.ok||!data.ok||data.actorId!==user.id||!receiptMatches(data.receipt,command))throw Error(data.error||'Save confirmation is uncertain. Check the original request receipt.');
   const confirmed=await fetch(endpoint+'?requestId='+encodeURIComponent(command.requestId),{cache:'no-store'}),readback=await confirmed.json();if(identity.current!==owner)return;if(!confirmed.ok||!readback.ok||readback.actorId!==user.id||!receiptMatches(readback.receipt,command))throw Error('Saved result is unconfirmed. Keep the original request and check its receipt.');setReceipt(readback.receipt);setPending(null);setPreview(null);
  }catch(e){if(identity.current===owner)setError(e instanceof Error?e.message:'Canonical result unavailable.');}finally{if(identity.current===owner){flight.current=false;setBusy(false);}}
 }
 if(!allowed)return null;
 if(stateScope!==scope)return null;
 return <details className={styles.review}><summary>Review and archive</summary><OwnerAttentionReviewPanel list={list} selected={selected} reason={reason} preview={preview} pending={pending} reference={reference} conflictConfirmed={conflictConfirmed} receipt={receipt} busy={busy} error={error} enabled={enabled} onSelect={id=>{setSelected(ids=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]);setPreview(null);}} onReason={value=>{setReason(value);setPreview(null);}} onRun={action=>void run(action)}/></details>;
}
