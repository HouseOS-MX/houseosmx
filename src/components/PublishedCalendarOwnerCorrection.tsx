"use client";
import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import {useRef,useState} from 'react';
import type {calendarOwnerView} from '@/server/calendar-owner-correction';
type OwnerView=ReturnType<typeof calendarOwnerView>;
const PROPERTY='8335835769864192';
export function PublishedCalendarOwnerCorrection({eventId,owner,onConfirmed}:{eventId:string;owner:string;onConfirmed:()=>Promise<void>}){
 const saving=useRef(false),draft=useStaffDraft('calendar-owner:'+eventId);
 const [saved,setSaved]=useState<OwnerView|null>(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[review,setReview]=useState(false);
 const [replacement,setReplacement]=staffDraftField(draft,'replacement',''),[reason,setReason]=staffDraftField(draft,'reason',''),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const endpoint=`/api/events/${encodeURIComponent(eventId)}/calendar-owner`;
 async function read(){
  const response=await fetch(endpoint,{cache:'no-store'}),body=await response.json();
  if(!response.ok||!body.ok||body.eventId!==eventId||body.status!=='PUBLISHED'||body.planStatus!=='PUBLISHED')throw new Error(body.error||'Saved Calendar Owner is unavailable.');
  return body as OwnerView;
 }
 async function load(){
  setBusy(true);setError('');setNotice('');setConfirmed(false);
  try{
   const fresh=await read();setSaved(fresh);
   const fields=draft.read();
   if(fields.pendingRevision && fresh.correction?.beforeRevision===Number(fields.pendingRevision) &&
      fresh.owner===fields.pendingOwner && fresh.correction.reason===fields.pendingReason && fresh.correction.oldOwner===fields.originalOwner){
     draft.clear();setNotice('Calendar Owner correction confirmed in saved history.');setOpen(false);setReview(false);return;
   }
   setReview(false);setOpen(true)
  }catch(e){setError(e instanceof Error?e.message:'Calendar Owner could not be loaded.');setReview(true)}finally{setBusy(false)}
 }
 async function save(){
  if(saving.current||busy||!saved||!confirmed||review)return;
  saving.current=true;
  setBusy(true);setError('');setNotice('');
  try{
   draft.update({pendingRevision:String(saved.revision),originalOwner:saved.owner,pendingOwner:replacement.trim(),pendingReason:reason.trim()});
   const response=await fetch(endpoint,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({eventId,propertyId:PROPERTY,expectedRevision:saved.revision,expectedOwner:saved.owner,replacementOwner:replacement,reason})}),body=await response.json();
   if(!response.ok||!body.ok||!body.confirmed)throw new Error(body.error||'Save was not confirmed. Review the saved state before retrying.');
   const fresh=await read();
   if(fresh.owner!==body.owner||fresh.revision<body.revision||fresh.correction?.id!==body.correction?.id||fresh.planId!==saved.planId)throw new Error('The save response and fresh Calendar readback differ. Review the saved state before retrying.');
   draft.clear();setSaved(fresh);setOpen(false);setConfirmed(false);
   setNotice(`Calendar Owner saved as ${fresh.owner}. Event and EventPlan remain published. Canonical readback confirmed.`);
   try{await onConfirmed()}catch{setError('The owner is saved and confirmed, but the wider Calendar refresh is unavailable. Reload to update all Calendar views.');}
  }catch(e){setError(e instanceof Error?e.message:'Save was not confirmed.');setReview(true);setConfirmed(false)}finally{saving.current=false;setBusy(false)}
 }
 return <div className="rule" style={{marginTop:12}}><span>Calendar Owner correction</span><b style={{display:'block'}}>{saved?.owner??owner}</b>
  {!open&&<button type="button" className="btn" disabled={busy} onClick={()=>void load()}>Correct Calendar Owner</button>}
  {open&&<div className="field"><p>{saved?.title} · {saved?.date}<br/>Event ID: {eventId}<br/>Saved owner: {saved?.owner}</p>
   <label>Replacement Calendar Owner<input aria-label="Replacement Calendar Owner" value={replacement} maxLength={160} disabled={busy} onChange={e=>setReplacement(e.target.value)}/></label>
   <label>Correction reason<textarea aria-label="Calendar Owner correction reason" value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
   <label><input type="checkbox" checked={confirmed} disabled={busy||review} onChange={e=>setConfirmed(e.target.checked)}/> Confirm this owner-only correction. Keep the Event and EventPlan published; leave Event Lead and all plan details unchanged.</label>
   <button type="button" className="btn primary" disabled={busy||review||!confirmed||!replacement.trim()||!reason.trim()} onClick={()=>void save()}>{busy?'Saving…':'Save owner correction'}</button>
   <button type="button" className="btn" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button>
  </div>}
  {review&&<button type="button" className="btn" disabled={busy} onClick={()=>void load()}>Reload saved state for review</button>}
  {(error||draft.error)&&<p role="alert">{error||draft.error}{open?' Your entered owner and reason remain here.':''}</p>}
  {notice&&<p role="status">{notice}</p>}
  {saved?.correction&&<small>Last owner correction: {saved.correction.actor} · {saved.correction.occurredAt}<br/>{String(saved.correction.reason)}</small>}
 </div>;
}
