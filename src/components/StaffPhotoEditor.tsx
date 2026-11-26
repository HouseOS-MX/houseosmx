'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {STAFF_PHOTO_MAX_BYTES,photoReference,photoVersion,type StaffIdentitySurface} from '@/domain/staff-identity';
import {StaffAvatar,canShowStaffPhoto,announceStaffPhotoSaved} from './StaffAvatar';
import styles from './StaffIdentity.module.css';
type Snapshot={revision:number;version?:string|null;hasPhoto:boolean;cleanupPending:boolean;uploadPending?:boolean};
export function StaffPhotoEditor({personId,name,surface='PEOPLE',context,onSaved}:{personId:string;name:string;surface?:StaffIdentitySurface;context?:string;onSaved?:(snapshot:Snapshot)=>void}){
 const {profile,user,verification}=useAccessSession(),inputId=useId(),busyRef=useRef(false),identityRef=useRef(''),inputRef=useRef<HTMLInputElement>(null);
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[needsReview,setNeedsReview]=useState(false);
 const authorized=Boolean(user&&canShowStaffPhoto(profile,surface)),canEdit=authorized&&verification==='AUTHENTICATED',scope=`${user?.id}:${personId}:${surface}:${context??''}:${JSON.stringify(profile)}`;
 const read=async()=>{const response=await fetch(`/api/staff-photos/${encodeURIComponent(personId)}?${new URLSearchParams({surface,metadata:'1',...(context?{context}:{})})}`,{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data?.error||'Photo details are unavailable.');if(!data||!Number.isSafeInteger(data.revision)||data.revision<0||typeof data.hasPhoto!=='boolean'||typeof data.cleanupPending!=='boolean'||data.uploadPending!==undefined&&typeof data.uploadPending!=='boolean'||(data.hasPhoto?typeof data.version!=='string'||photoVersion(photoReference(data.version))!==data.version:data.version!==undefined&&data.version!==null))throw Error('Photo details are unavailable.');return data as Snapshot;};
 useEffect(()=>{let current=true;if(identityRef.current!==scope){identityRef.current=scope;setSnapshot(null);setFile(null);setMessage('');setError('');setNeedsReview(false);}if(canEdit)void read().then(data=>{if(current)setSnapshot(data)}).catch(()=>{if(current){setNeedsReview(true);setError('Photo details are unavailable. Refresh before editing.');}});return()=>{current=false;};},[scope,canEdit]);
 const canUpload=canEdit&&!needsReview&&Boolean(snapshot&&!(snapshot.uploadPending??snapshot.cleanupPending));
 const change=async()=>{
  if(busyRef.current||!canUpload||!snapshot||!file)return;
  const startedScope=scope;busyRef.current=true;setBusy(true);setError('');setMessage('');
  try{
   if(file.size>STAFF_PHOTO_MAX_BYTES)throw Error('Choose an image no larger than 2 MiB.');
   const form=new FormData();if(file)form.set('photo',file);form.set('expectedRevision',String(snapshot.revision));form.set('surface',surface);if(context)form.set('context',context);
   const response=await fetch(`/api/staff-photos/${encodeURIComponent(personId)}`,{method:'POST',body:form}),data=await response.json();
   if(!response.ok||!data.ok)throw Error(data.error||'The photo was not saved.');
   if(!Number.isSafeInteger(data.revision)||typeof data.version!=='string'||photoVersion(photoReference(data.version))!==data.version)throw Error('Photo save is unconfirmed. Refresh photo details before retrying.');
   const fresh=await read();if(identityRef.current!==startedScope)return;
   if(fresh.hasPhoto!==true||fresh.version!==data.version||!Number.isSafeInteger(fresh.revision)||fresh.revision<data.revision)throw Error('Photo save is unconfirmed. Refresh photo details before retrying.');
   setFile(null);if(inputRef.current)inputRef.current.value='';setSnapshot(fresh);onSaved?.(fresh);
   announceStaffPhotoSaved(personId,fresh.revision,`${user?.id}:${JSON.stringify(profile)}`);
   setMessage('Photo saved. Confirmed from the saved profile.');
  }catch(e){if(identityRef.current===startedScope){setError(e instanceof Error?e.message:'Photo was not saved.');setNeedsReview(true);}}finally{busyRef.current=false;setBusy(false);}
 };
 if(!authorized)return null;
 const currentSnapshot=identityRef.current===scope?snapshot:null;
 const photoStatus=!canEdit||needsReview?'Photo status unavailable; whether a photo is missing is unconfirmed.':currentSnapshot?.uploadPending?'Photo recovery pending; confirmation required.':currentSnapshot?currentSnapshot.hasPhoto?'Saved profile photo.':'Photo required · profile incomplete.':'Checking saved photo…';
 return <section className={styles.editor} aria-label={`Profile photo for ${name}`}><div><StaffAvatar personId={personId} name={name} surface={surface} context={context} hasPhoto={currentSnapshot?.hasPhoto??false} version={currentSnapshot?.revision}/></div><p>Profile photos are required for staff identification. Use an authorized photo shared voluntarily by this person. Removal remains disabled.</p><p role="status">{photoStatus}</p><p>Person ID: {personId}</p><label htmlFor={inputId}>Profile photo · JPEG, PNG or WebP · up to 2 MiB<input ref={inputRef} id={inputId} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||!canUpload} onChange={e=>setFile(e.target.files?.[0]||null)}/></label><div className={styles.actions}><button type="button" className="btn" disabled={busy||!file||!canUpload} onClick={()=>void change()}>{busy?'Saving…':snapshot?.hasPhoto?'Change photo':'Upload photo'}</button>{(!snapshot||error)&&<button type="button" className="btn" disabled={busy||!canEdit} onClick={()=>{const startedScope=scope;setError('');void read().then(data=>{if(identityRef.current===startedScope){setSnapshot(data);setNeedsReview(false);}}).catch(()=>{if(identityRef.current===startedScope){setNeedsReview(true);setError('Photo details are unavailable.');}});}}>Refresh photo details</button>}</div>{snapshot?.hasPhoto&&<p>The saved photo stays visible until a replacement is saved and confirmed.</p>}{(snapshot?.uploadPending??snapshot?.cleanupPending)&&<p role="alert">Photo recovery is pending. Further uploads are disabled; the saved photo and pending jobs are preserved.</p>}{snapshot?.cleanupPending&&snapshot.uploadPending===false&&<p>Earlier private photo files are retained. Removal remains disabled.</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}</section>;
}
