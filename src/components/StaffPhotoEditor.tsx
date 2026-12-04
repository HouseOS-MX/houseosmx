'use client';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {readDraftPhoto,removeDraftPhoto,saveDraftPhoto} from '@/lib/staff-draft-photo';
import {useEffect,useId,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {STAFF_PHOTO_MAX_BYTES,photoReference,photoVersion,type StaffIdentitySurface} from '@/domain/staff-identity';
import {StaffAvatar,canShowStaffPhoto,announceStaffPhotoSaved} from './StaffAvatar';
import styles from './StaffIdentity.module.css';
import {useTeamExperienceAction} from '@/lib/use-team-experience-action';
import type {ExperienceToken} from '@/lib/team-experience';

type Snapshot={receipt?:Receipt;revision:number;version?:string|null;hasPhoto:boolean;cleanupPending:boolean;uploadPending?:boolean};
type Receipt={revision:number;version:string};
type Attempt={scope:string;receipt:Receipt|null};
const matchesReceipt=(fresh:Snapshot,receipt:Receipt)=>fresh.hasPhoto&&fresh.version===receipt.version&&fresh.revision>=receipt.revision&&!(fresh.uploadPending??fresh.cleanupPending);

export function StaffPhotoEditor({personId,name,surface='PEOPLE',context,onSaved,onReady}:{personId:string;name:string;surface?:StaffIdentitySurface;context?:string;onSaved?:(snapshot:Snapshot)=>void;onReady?:(ready:boolean,unavailable:boolean)=>void}){
 const timing=useTeamExperienceAction('PHOTO'),timingToken=useRef<ExperienceToken|null>(null),shown=useRef({message:'',error:''});
 const {profile,user,verification}=useAccessSession(),inputId=useId(),inputRef=useRef<HTMLInputElement>(null);
 const authorized=Boolean(user&&canShowStaffPhoto(profile,surface)),canEdit=authorized&&verification==='AUTHENTICATED',scope=`${user?.id}:${personId}:${surface}:${context??''}:${JSON.stringify(profile)}`;
 const recovery=useStaffDraft('staff-profile-photo:'+personId+':'+surface+':'+(context??''));
 const photoKey=recovery.fields.ownerScope===scope?recovery.fields.photoId:undefined;
 const identityRef=useRef(scope),editableRef=useRef(canEdit),operationRef=useRef(0),busyRef=useRef<string|null>(null),resetScopeRef=useRef<string|null>(null),attemptRef=useRef<Attempt|null>(null),draftRef=useRef<{scope:string;file:File}|null>(null);
 identityRef.current=scope;editableRef.current=canEdit;
 const [loaded,setLoaded]=useState<{scope:string;value:Snapshot}|null>(null),[draft,setDraft]=useState<{scope:string;file:File}|null>(null),[pending,setPending]=useState<Attempt|null>(null);
 const setAttempt=(value:Attempt|null)=>{attemptRef.current=value;setPending(value);};
 const chooseFile=(value:{scope:string;file:File}|null)=>{draftRef.current=value;setDraft(value);};
 const [busyScope,setBusyScope]=useState<string|null>(null),[checkingScope,setCheckingScope]=useState<string|null>(null),[reviewScope,setReviewScope]=useState<string|null>(null),[feedback,setFeedback]=useState<{scope:string;message:string;error:string}|null>(null);
 const snapshot=loaded?.scope===scope?loaded.value:null,file=draft?.scope===scope?draft.file:null,attempt=pending?.scope===scope?pending:null,busy=busyScope===scope,needsReview=reviewScope===scope;
 const message=feedback?.scope===scope?feedback.message:'',error=feedback?.scope===scope?feedback.error:'';
 shown.current={message,error};
 const report=(outcome:'CONFIRMED'|'UNCONFIRMED'|'FAILED')=>timing.visible(timingToken.current,outcome,()=>outcome==='CONFIRMED'?shown.current.message.startsWith('Photo saved.'):Boolean(shown.current.error));
 useEffect(()=>{onReady?.(Boolean(canEdit&&snapshot&&!needsReview),!canEdit||needsReview);},[onReady,canEdit,snapshot,needsReview]);
 const current=(startedScope:string,operation:number)=>identityRef.current===startedScope&&editableRef.current&&operationRef.current===operation;
 const read=async()=>{
  const stored=recovery.read(),submission=stored.ownerScope===scope&&stored.attempt==='pending'?stored.photoId:undefined;
  const response=await fetch(`/api/staff-photos/${encodeURIComponent(personId)}?${new URLSearchParams({surface,metadata:'1',...(context?{context}:{}),...(submission?{submission}:{})})}`,{cache:'no-store'}),data=await response.json();
  if(!response.ok)throw Error(data?.error||'Photo details are unavailable.');
  if(!data||!Number.isSafeInteger(data.revision)||data.revision<0||typeof data.hasPhoto!=='boolean'||typeof data.cleanupPending!=='boolean'||data.uploadPending!==undefined&&typeof data.uploadPending!=='boolean'||(data.hasPhoto?typeof data.version!=='string'||photoVersion(photoReference(data.version))!==data.version:data.version!==undefined&&data.version!==null))throw Error('Photo details are unavailable.');
  return data as Snapshot;
 };
 useEffect(()=>{
  const operation=++operationRef.current;busyRef.current=null;setBusyScope(null);setCheckingScope(null);
  if(resetScopeRef.current!==scope){resetScopeRef.current=scope;timingToken.current=null;setLoaded(null);chooseFile(null);setAttempt(null);setFeedback(null);setReviewScope(null);if(inputRef.current)inputRef.current.value='';}
  if(canEdit)void read().then(value=>{if(current(scope,operation))setLoaded({scope,value});}).catch(()=>{if(current(scope,operation)){setReviewScope(scope);setFeedback({scope,message:'',error:'Photo details are unavailable. Refresh before editing.'});}});
  return()=>{operationRef.current++;};
 },[scope,canEdit]);
 useEffect(()=>{
  let active=true;
  if(!photoKey||!canEdit)return;
  const stored=recovery.read();
  if(stored.attempt==='pending'){
   const receipt=stored.version&&stored.revision?{version:stored.version,revision:Number(stored.revision)}:null;
   setAttempt({scope,receipt});
  }
  void readDraftPhoto(photoKey).then(file=>{
   if(active&&file&&!draftRef.current)chooseFile({scope,file});
  }).catch(()=>{if(active)setFeedback({scope,message:'',error:'The selected image could not be recovered in this browser.'});});
  return ()=>{active=false;};
 },[scope,canEdit,photoKey]);
 const [retaining,setRetaining]=useState<string|null>(null);
 useEffect(()=>{
  if(!retaining)return;
  const waitForPhoto=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',waitForPhoto);
  return ()=>window.removeEventListener('beforeunload',waitForPhoto);
 },[retaining]);
 const selectPhoto=async(file:File|undefined)=>{
  const prior=recovery.read().photoId;
  chooseFile(file?{scope,file}:null);
  if(!file){recovery.clear();if(prior)void removeDraftPhoto(prior).catch(()=>{});return;}
  if(file.size>STAFF_PHOTO_MAX_BYTES){recovery.clear();if(prior)void removeDraftPhoto(prior).catch(()=>{});setFeedback({scope,message:'',error:'Choose an image no larger than 2 MiB.'});return;}
  const id=crypto.randomUUID();
  setRetaining(id);
  recovery.update({ownerScope:scope,photoId:id,attempt:'',version:'',revision:''});
  try{
   await saveDraftPhoto(id,file);
   if(identityRef.current!==scope||!editableRef.current||recovery.read().photoId!==id)await removeDraftPhoto(id);
   if(prior)await removeDraftPhoto(prior);
  }
  catch{if(identityRef.current===scope)setFeedback({scope,message:'',error:'The browser could not retain this file through a refresh. Keep this tab open until the upload is confirmed.'});}
  finally{setRetaining(value=>value===id?null:value);}
 };
 const canUpload=canEdit&&!needsReview&&!attempt&&Boolean(snapshot&&!(snapshot.uploadPending??snapshot.cleanupPending));
 const confirm=(fresh:Snapshot)=>{
  const id=recovery.read().photoId;
  recovery.clear();if(id)void removeDraftPhoto(id).catch(()=>{});
  chooseFile(null);if(inputRef.current)inputRef.current.value='';setAttempt(null);setReviewScope(null);setLoaded({scope,value:fresh});
  onSaved?.(fresh);announceStaffPhotoSaved(personId,fresh.revision,`${user?.id}:${JSON.stringify(profile)}`);
  setFeedback({scope,message:'Photo saved. Confirmed from the saved profile.',error:''});report('CONFIRMED');
 };
 const change=async()=>{
  if(identityRef.current!==scope||!editableRef.current||busyRef.current===scope||attemptRef.current?.scope===scope||draftRef.current?.scope!==scope||draftRef.current.file!==file||!canUpload||!snapshot||!file)return;
  timingToken.current=timing.begin();
  const startedScope=scope,operation=++operationRef.current;busyRef.current=scope;setBusyScope(scope);setCheckingScope(null);setFeedback({scope,message:'Saving photo…',error:''});
  let sent=false,rejected=false,receipt:Receipt|null=null;
  try{
   if(file.size>STAFF_PHOTO_MAX_BYTES)throw Error('Choose an image no larger than 2 MiB.');
   const form=new FormData();const submission=recovery.read().photoId;if(submission)form.set('submission',submission);form.set('photo',file);form.set('expectedRevision',String(snapshot.revision));form.set('surface',surface);if(context)form.set('context',context);
   recovery.change('attempt','pending');setAttempt({scope,receipt:null});sent=true;
   const response=await fetch(`/api/staff-photos/${encodeURIComponent(personId)}`,{method:'POST',body:form}),data=await response.json().catch(()=>null);
   if(!current(startedScope,operation))return;
   rejected=!response.ok&&[400,401,403,404,409,413,415,422].includes(response.status)&&data?.committed!==true&&data?.committed!=='UNKNOWN';
   if((response.ok&&data?.ok||data?.committed===true)&&Number.isSafeInteger(data?.revision)&&data.revision>snapshot.revision&&typeof data?.version==='string'&&data.version!==snapshot.version&&photoVersion(photoReference(data.version))===data.version){receipt={revision:data.revision,version:data.version};recovery.update({revision:String(receipt.revision),version:receipt.version});setAttempt({scope,receipt});}
   if(!response.ok||!data?.ok)throw Error(data?.error||'Photo save confirmation is unavailable.');
   if(!receipt)throw Error('Photo save is unconfirmed. No valid save receipt was observed.');
   setCheckingScope(scope);setFeedback({scope,message:'Checking saved photo…',error:''});
   const fresh=await read();if(!current(startedScope,operation))return;
   if(!matchesReceipt(fresh,receipt))throw Error('Photo save is unconfirmed. The saved profile does not confirm this exact photo version.');
   confirm(fresh);
  }catch(e){if(current(startedScope,operation)){
   if(rejected)recovery.change('attempt','');
   setAttempt(sent&&!rejected?{scope,receipt}:null);setReviewScope(sent?scope:null);
   setFeedback({scope,message:sent&&!rejected?'Save outcome unconfirmed. Your selected file is retained; check whether it saved before doing anything else.':'',error:e instanceof Error?e.message:'Photo save is unconfirmed.'});report(sent&&!rejected?'UNCONFIRMED':'FAILED');
  }}finally{if(current(startedScope,operation)){busyRef.current=null;setBusyScope(null);}}
 };
 const check=async()=>{
  if(identityRef.current!==scope||!editableRef.current||busyRef.current===scope||!canEdit)return;
  const startedScope=scope,operation=++operationRef.current;busyRef.current=scope;setBusyScope(scope);setCheckingScope(scope);setFeedback({scope,message:attempt?'Checking whether it saved…':'Checking saved photo…',error:''});
  try{
   const fresh=await read();if(!current(startedScope,operation))return;
   const receipt=attempt?.receipt||fresh.receipt;
   if(attempt&&receipt&&matchesReceipt(fresh,receipt)){confirm(fresh);return;}
   if(attempt&&fresh.receipt&&fresh.hasPhoto&&fresh.revision>fresh.receipt.revision&&fresh.version!==fresh.receipt.version){
    confirm(fresh);setFeedback({scope,message:"Your photo was saved. A later change is now the current profile photo.",error:""});return;
   }
   setLoaded({scope,value:fresh});
   if(attempt){setReviewScope(scope);setFeedback({scope,message:'Saved photo details checked. Your selected file is retained.',error:attempt.receipt?'Photo save is unconfirmed. The current photo does not match this attempt’s exact saved version. No upload was repeated.':'No save receipt was observed. The current profile cannot establish whether this upload saved. Do not upload it again.'});report('UNCONFIRMED');}
   else{setReviewScope(null);setFeedback(null);}
  }catch(e){if(current(startedScope,operation)){setReviewScope(scope);setFeedback({scope,message:attempt?'Your selected file is retained; no upload was repeated.':'',error:e instanceof Error?e.message:'Photo details are unavailable.'});if(attempt)report('UNCONFIRMED');}}
  finally{if(current(startedScope,operation)){busyRef.current=null;setBusyScope(null);setCheckingScope(null);}}
 };
 if(!authorized)return null;
 const photoStatus=!canEdit||needsReview?'Photo status unavailable; whether a photo is missing is unconfirmed.':snapshot?.uploadPending?'Photo recovery pending; confirmation required.':snapshot?snapshot.hasPhoto?'Saved profile photo.':'Photo required · profile incomplete.':'Checking saved photo…';
 return <section className={styles.editor} aria-label={`Profile photo for ${name}`} aria-busy={busy}>
  <div><StaffAvatar personId={personId} name={name} surface={surface} context={context} hasPhoto={snapshot?.hasPhoto??false} version={snapshot?.revision}/></div>
  <p>Profile photos are required for staff identification. Use an authorized photo shared voluntarily by this person. Removal remains disabled.</p><p role="status">{photoStatus}</p><p>Person ID: {personId}</p>
  <label htmlFor={inputId}>Profile photo · JPEG, PNG or WebP · up to 2 MiB<input ref={inputRef} id={inputId} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||!canUpload} onChange={e=>void selectPhoto(e.target.files?.[0])}/></label>
  {file&&<p>{retaining?'Retaining image for refresh…':'Selected image · '+file.name}{attempt?' · check the saved photo before retrying.':''}</p>}
  <div className={styles.actions}><button type="button" className="btn" disabled={busy||!file||!canUpload} onClick={()=>void change()}>{busy?checkingScope===scope?'Checking…':'Saving…':snapshot?.hasPhoto?'Change photo':'Upload photo'}</button>{(!snapshot||error||attempt)&&<button type="button" className="btn" disabled={busy||!canEdit} onClick={()=>void check()}>{attempt?'Check whether it saved':'Refresh photo details'}</button>}</div>
  {snapshot?.hasPhoto&&<p>The saved photo stays visible until a replacement is saved and confirmed.</p>}
  {(snapshot?.uploadPending??snapshot?.cleanupPending)&&<p role="alert">Photo recovery is pending. Further uploads are disabled; the saved photo and pending jobs are preserved.</p>}
  {snapshot?.cleanupPending&&snapshot.uploadPending===false&&<p>Earlier private photo files are retained. Removal remains disabled.</p>}
  {recovery.error&&<p role="status">{recovery.error}</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
 </section>;
}
