'use client';
import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {useAccessSession} from './AccessGate';
import {validStaffIdentifier,type StaffIdentitySurface} from '@/domain/staff-identity';
import {StaffAvatar,canShowStaffPhoto} from './StaffAvatar';
import {StaffPhotoEditor} from './StaffPhotoEditor';
import styles from './StaffIdentity.module.css';
export {StaffAvatar} from './StaffAvatar';

function StaffPhotoDialog({onClose,...props}:{personId:string;name:string;surface:StaffIdentitySurface;context?:string;onSaved:(snapshot:{revision:number;hasPhoto:boolean})=>void;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),title=useId();
 useEffect(()=>{const node=dialog.current;node?.showModal();return()=>{if(node?.open)node.close();};},[]);
 if(typeof document==='undefined')return null;
 return createPortal(<dialog ref={dialog} className={`card ${styles.photoDialog}`} aria-labelledby={title} onClose={event=>{if(!event.currentTarget.open)onClose();}}><div className="cardhead"><h3 id={title}>Staff photo</h3><button type="button" className="btn" onClick={onClose}>Close</button></div><StaffPhotoEditor {...props}/></dialog>,document.body);
}
export function StaffIdentity({personId,name,unassigned=false,nameSuffix,...props}:{personId?:string|null;name:string;unassigned?:boolean;nameSuffix?:ReactNode;surface:StaffIdentitySurface;context?:string;hasPhoto?:boolean;version?:string|number}){
 const {user,profile,verification}=useAccessSession(),[opened,setOpened]=useState(''),[saved,setSaved]=useState<{scope:string;revision:number}|null>(null);
 const scope=`${user?.id}:${personId}:${props.surface}:${props.context??''}:${JSON.stringify(profile)}`;
 const permitted=Boolean(personId&&validStaffIdentifier(personId)&&user&&canShowStaffPhoto(profile,props.surface));
 if(unassigned)return <>Not assigned</>;
 const photo=<StaffAvatar personId={personId} name={name} {...props} {...(saved?.scope===scope?{hasPhoto:true,version:saved.revision}:{})}/>;
 return <><span className={styles.identity}>{permitted?<button type="button" disabled={verification!=='AUTHENTICATED'} className={styles.photoTrigger} aria-label={`Staff photo for ${name}`} title="Staff photo" onClick={event=>{event.preventDefault();event.stopPropagation();setOpened(scope);}}>{photo}</button>:photo}<span className={styles.name}>{name}{nameSuffix}</span></span>{permitted&&opened===scope&&<StaffPhotoDialog personId={personId!} name={name} surface={props.surface} context={props.context} onClose={()=>setOpened('')} onSaved={snapshot=>setSaved({scope,revision:snapshot.revision})}/>}</>;
}
