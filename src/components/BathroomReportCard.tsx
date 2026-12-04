'use client';
import {readDraftPhoto,removeDraftPhoto,saveDraftPhoto} from '@/lib/staff-draft-photo';
import type {useStaffDraft} from '@/lib/use-staff-draft';
import {useEffect,useRef,useState} from 'react';
import type {Requirement} from '@/domain/requirement';
import type {BathroomFollowup} from '@/domain/bathroom-followup';

const label=(value:string)=>value.replaceAll('_',' ');
const photoUrl=(requirementId:string,uploadId:string)=>`/api/housekeeping/condition/photos?requirementId=${encodeURIComponent(requirementId)}&uploadId=${encodeURIComponent(uploadId)}`;
export function BathroomReportCard({requirement:r,followup:f,note,setNote,verify,onChanged,busy,recovery,readerKey}:{recovery:ReturnType<typeof useStaffDraft>;readerKey:string;requirement:Requirement;followup:BathroomFollowup;note:string;setNote:(value:string)=>void;verify:()=>void;onChanged:()=>Promise<void>;busy:boolean}){
 const [pending,setPending]=useState<{file:File;id:string}|null>(null),[fileKey,setFileKey]=useState(0),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[unavailablePhotos,setUnavailablePhotos]=useState<string[]>([]);
 const field='photoId:'+readerKey+':'+r.id,requestField='request:'+readerKey+':'+r.id;
 const photoId=recovery.fields[field],requestId=recovery.fields[requestField]||'';
 const selection=useRef(0);
 useEffect(()=>()=>{selection.current++;},[]);
 useEffect(()=>{let mounted=true;if(photoId&&f.canAttachPhoto)void readDraftPhoto(photoId).then(file=>{if(mounted&&file)setPending({file,id:photoId});}).catch(()=>{});return()=>{mounted=false;};},[photoId,f.canAttachPhoto]);
 async function selectPhoto(file:File|undefined){
  const sequence=++selection.current,previous=photoId;
  if(!file){setPending(null);recovery.forget([field]);if(previous)void removeDraftPhoto(previous).catch(()=>{});return;}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>3*1024*1024){setError('Select a JPEG, PNG or WebP up to 3 MB.');return;}
  const id=crypto.randomUUID();setPending({file,id});setError('');
  recovery.forget([field]);if(previous)void removeDraftPhoto(previous).catch(()=>{});
  try{await saveDraftPhoto(id,file);if(sequence!==selection.current){await removeDraftPhoto(id);return;}recovery.change(field,id);}catch{if(sequence===selection.current)setError('Photo recovery is unavailable in this tab. Keep the tab open until the upload is confirmed.');}
 }
 const active=!['VERIFIED','CANCELLED','SUPERSEDED'].includes(r.status),disabled=busy||saving;
 async function upload(){
  if(!pending||saving)return;setSaving(true);setError('');setMessage('');
  try{const data=new FormData();data.set('file',pending.file);data.set('uploadId',pending.id);data.set('requirementId',r.id);
   const response=await fetch('/api/housekeeping/condition/photos',{method:'POST',body:data}),body=await response.json();
   if(!response.ok||!body.ok||body.photo?.uploadId!==pending.id)throw Error(body.error||'Photo save is unconfirmed. Check this report before retrying.');
   selection.current++;recovery.forget([field]);void removeDraftPhoto(pending.id).catch(()=>{});setPending(null);setFileKey(k=>k+1);setMessage('Photo save confirmed. It is attached to this report, not a repair-completion or bathroom-verification receipt.');await onChanged();
  }catch(e){setError(e instanceof Error?e.message:'Photo save is unconfirmed. The selected file has been kept for an explicit retry.');}finally{setSaving(false)}
 }
 async function link(){
  if(!requestId.trim()||saving)return;setSaving(true);setError('');setMessage('');
  try{const response=await fetch('/api/housekeeping/condition',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'LINK_REQUEST',requirementId:r.id,requestId:requestId.trim()})}),body=await response.json();
   if(!response.ok||!body.ok||body.request?.id!==requestId.trim())throw Error(body.error||'Request link could not be confirmed.');
   recovery.forget([requestField]);setMessage('Existing request linked. No request, payment or transfer was created or changed.');await onChanged();
  }catch(e){setError(e instanceof Error?e.message:'Request link could not be confirmed.');}finally{setSaving(false)}
 }
 return <article className="card" data-testid="w35-bathroom-requirement" aria-label={`Bathroom report ${r.id}`}>
  <div className="cardhead"><div><b>{r.roomId||r.subjectId}</b><p className="policy">{r.requiredOutcome}</p></div><span className="status">{label(r.status)}</span></div>
  <p className="policy">{r.observation}</p><p className="policy"><b>Report reference:</b> {r.id}<br/><b>Report owner:</b> {f.owner.name||f.owner.personId||'No named person assigned'} · {f.owner.function}<br/><b>Reported:</b> {f.reportedAt}{f.reportedBy?` · ${f.reportedBy}`:''}</p>
  <p className="policy"><b>Progress:</b> {f.progress||'No progress update recorded.'}{f.blocker&&<><br/><b>Blocker:</b> {f.blocker}</>}</p>
  {f.canOpenRequirement&&<a className="btn" href={`/operations/requirements/${encodeURIComponent(r.id)}`}>Open ownership, progress and blockers</a>}
  <section aria-label="Linked repair work"><h4>Maintenance follow-up</h4>
   {f.blockingRepairs>0&&<p role="status"><b>Final bathroom re-check blocked:</b> {f.blockingRepairs} blocking repair(s) still require VERIFIED / CLOSED status.</p>}
   {f.repairs.map(t=><div className="rule" key={t.id}><b>{t.id} · {t.title}</b><p>{label(t.status)}{t.blocking?' · BLOCKING':' · NON-BLOCKING'}<br/>Repair owner: {t.assignedTo||'No named person assigned'} · {t.owner}<br/>Commitment: {t.due||'Not recorded'}{t.outcome&&<><br/>Required outcome: {t.outcome}</>}{t.blocker&&<><br/>Linked Requirement blocker: {t.blocker}</>}</p>{t.status==='SUBMITTED'&&<p>Repair work submitted; Maintenance verification is still pending.</p>}{active&&['VERIFIED','CLOSED'].includes(t.status)&&<p>Repair verified. The bathroom still requires its own physical re-check.</p>}{t.requirementId&&f.canOpenRequirement&&<a href={`/operations/requirements/${encodeURIComponent(t.requirementId)}`}>Open linked Maintenance Requirement</a>}</div>)}
   {f.repairsVisible&&!f.repairs.length&&<p>No linked Maintenance ticket recorded.</p>}{!f.repairsVisible&&<p>Detailed repair records require existing Maintenance access.</p>}
   {f.repairsVisible&&<a href="/tools/maintenance">Open Maintenance</a>}
  </section>
  <section aria-label="Report photos"><h4>Photos</h4>
   {f.photos.length?<div className="formgrid">{f.photos.map(photo=><figure key={photo.uploadId} style={{margin:0,minWidth:0}}>{!unavailablePhotos.includes(photo.uploadId)?<a href={photoUrl(r.id,photo.uploadId)} target="_blank" rel="noreferrer"><img src={photoUrl(r.id,photo.uploadId)} alt={photo.name} style={{maxWidth:'100%',maxHeight:260,objectFit:'contain'}} onError={()=>setUnavailablePhotos(ids=>[...ids,photo.uploadId])}/></a>:<p role="status">Photo unavailable. Its saved reference remains in the report.</p>}<figcaption>{photo.name} · {photo.uploadedAt||'Upload time unavailable'}{photo.uploadedBy?` · ${photo.uploadedBy}`:''}</figcaption></figure>)}</div>:<p>No photo attached to this report yet.</p>}
   {f.canAttachPhoto&&<><label className="field">Attach a photo<input key={fileKey} type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} onChange={e=>void selectPhoto(e.target.files?.[0])}/></label><p className="policy">{pending&&<>{pending.file.name} · </>}JPEG, PNG or WebP · up to 3 MB. A photo does not complete a repair or verify the bathroom.</p><button className="btn" disabled={disabled||!pending} onClick={()=>void upload()}>{saving?'Saving…':'Save photo to report'}</button></>}
  </section>
  <section aria-label="Linked purchase requests"><h4>Purchase / request follow-up</h4>
   {f.requests.state==='RESTRICTED'?<p>Request details require existing payment access.</p>:f.requests.state==='UNAVAILABLE'?<p role="status">Saved request status is unavailable. No absence or completion is inferred.</p>:<>{f.requests.items.length?<ul>{f.requests.items.map(request=><li key={`${request.kind}:${request.id}`}>{request.id} · {request.kind==='CASH'?'Cash request':'Payment request'} · {label(request.status)}</li>)}</ul>:<p>No existing request is linked here. This does not establish whether an external purchase exists.</p>}{f.canLinkRequest&&<><label className="field">Existing request reference<input value={requestId} disabled={disabled} onChange={e=>recovery.change(requestField,e.target.value)} placeholder="PR-… or CR-…"/></label><button className="btn" disabled={disabled||!requestId.trim()} onClick={()=>void link()}>Link existing request</button></>}{f.canOpenMoney&&<p><a href="/operations/money">Open the existing Money Control request workflow</a></p>}</>}
  </section>
  <section aria-label="Final physical bathroom check"><h4>Final physical re-check</h4>
   {r.status==='VERIFIED'?<p><b>Bathroom condition verified.</b> {r.verification?.verifiedAt}{r.verification?.verifiedBy?` · ${r.verification.verifiedBy}`:''}</p>:<><p>Repair progress or completion is separate from bathroom acceptance. After blocking repair work is verified, physically re-check the bathroom. An authorized reporter may perform this later re-check.</p><label className="field">Physical re-check note<textarea value={note} disabled={disabled||!f.canVerify} onChange={e=>setNote(e.target.value)} placeholder="Specific inspection / functional-test result"/></label><button className="btn primary" disabled={disabled||!f.canVerify||note.trim().length<6} onClick={verify}>Verify bathroom acceptable</button>{!f.canVerify&&<p className="policy">Verification is unavailable while blocked or without the existing Cleaning verification authority.</p>}</>}
  </section>
  {f.historyLimited&&<p className="policy">Showing the latest 250 report updates. Older permanent history remains retained.</p>}
  {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error} The entered file or request reference is retained for review.</p>}
 </article>;
}
