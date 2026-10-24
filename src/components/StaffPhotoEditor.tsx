'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {useToolsRuntime} from './ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import {STAFF_PHOTO_MAX_BYTES} from '@/domain/staff-identity';
import {StaffAvatar} from './StaffIdentity';
import styles from './StaffIdentity.module.css';
type Snapshot={revision:number;hasPhoto:boolean;cleanupPending:boolean};
export function StaffPhotoEditor({personId,name}:{personId:string;name:string}){
 const {profile,user,verification}=useAccessSession(),{refreshToolsConfirmed}=useToolsRuntime(),inputId=useId(),busyRef=useRef(false),identityRef=useRef(''),inputRef=useRef<HTMLInputElement>(null);
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const authorized=Boolean(user?.role==='Owner'&&profile&&hasPermission(profile,'USER_EDIT')),canEdit=authorized&&verification==='AUTHENTICATED',scope=`${user?.id}:${personId}:${JSON.stringify(profile)}`;
 const read=async()=>{const response=await fetch(`/api/staff-photos/${encodeURIComponent(personId)}?surface=PEOPLE&metadata=1`,{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'Photo details are unavailable.');return data as Snapshot;};
 useEffect(()=>{let current=true;if(identityRef.current!==scope){identityRef.current=scope;setSnapshot(null);setFile(null);setMessage('');setError('');}if(canEdit)void read().then(data=>{if(current)setSnapshot(data)}).catch(()=>{if(current){setSnapshot(null);setError('Photo details are unavailable. Refresh before editing.');}});return()=>{current=false;};},[scope,canEdit]);
 const canUpload=canEdit&&Boolean(snapshot&&!snapshot.hasPhoto&&!snapshot.cleanupPending);
 const change=async()=>{
  if(busyRef.current||!canUpload||!snapshot||!file)return;
  const startedScope=scope;busyRef.current=true;setBusy(true);setError('');setMessage('');
  try{
   if(file.size>STAFF_PHOTO_MAX_BYTES)throw Error('Choose an image no larger than 2 MiB.');
   const form=new FormData();if(file)form.set('photo',file);form.set('expectedRevision',String(snapshot.revision));
   const response=await fetch(`/api/staff-photos/${encodeURIComponent(personId)}`,{method:'POST',body:form}),data=await response.json();
   if(!response.ok||!data.ok)throw Error(data.error||'The photo was not saved.');
   const fresh=await read();if(identityRef.current!==startedScope)return;setFile(null);if(inputRef.current)inputRef.current.value='';setSnapshot(fresh);await refreshToolsConfirmed();
   setMessage(`Photo saved. ${fresh.cleanupPending?'Photo recovery is pending; ask the Owner before any further action.':'Confirmed from the saved profile.'}`);
  }catch(e){setError(e instanceof Error?e.message:'Photo was not saved.');setSnapshot(null);}finally{busyRef.current=false;setBusy(false);}
 };
 if(!authorized)return null;
 return <section className={styles.editor} aria-label={`Optional photo for ${name}`}><div><StaffAvatar personId={personId} name={name} surface="PEOPLE" hasPhoto={snapshot?.hasPhoto??false} version={snapshot?.revision}/></div><p>Photo is optional. Use an authorized photo shared voluntarily by this person. Owner upload-only pilot; replacement and removal are disabled.</p><p>Person ID: {personId}</p><label htmlFor={inputId}>Profile photo · JPEG, PNG or WebP · up to 2 MiB<input ref={inputRef} id={inputId} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||!canUpload} onChange={e=>setFile(e.target.files?.[0]||null)}/></label><div className={styles.actions}><button type="button" className="btn" disabled={busy||!file||!canUpload} onClick={()=>void change()}>{busy?'Saving…':'Upload photo'}</button>{!snapshot&&<button type="button" className="btn" disabled={busy||!canEdit} onClick={()=>{setError('');void read().then(setSnapshot).catch(()=>setError('Photo details are unavailable.'));}}>Refresh photo details</button>}</div>{snapshot?.hasPhoto&&<p>Photo already saved. Replacement and removal are disabled during the pilot.</p>}{snapshot?.cleanupPending&&<p role="alert">Photo recovery is pending. Further uploads are disabled; existing Person data and pending jobs are preserved.</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}</section>;
}
