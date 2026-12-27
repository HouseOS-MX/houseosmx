'use client';
import {useEffect,useRef,useState} from 'react';
import {usePathname} from 'next/navigation';
import {useAccessSession} from './AccessGate';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {photoVersion,staffInitials,validStaffIdentifier,type StaffIdentitySurface} from '@/domain/staff-identity';
import styles from './StaffIdentity.module.css';

const PHOTO_SAVED='houseos-staff-photo-saved';
export function announceStaffPhotoSaved(personId:string,revision:number,identity:string){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(PHOTO_SAVED,{detail:{personId,revision,identity}}));}

export function canShowStaffPhoto(profile:AccessProfile|null|undefined,surface:StaffIdentitySurface){
 return Boolean(profile&&(surface==='PEOPLE'?hasPermission(profile,'USER_VIEW'):surface==='COVERAGE'?(hasPermission(profile,'HOUSE_COVERAGE_VIEW')||hasPermission(profile,'STAFF_OVERVIEW_VIEW')):(['TOOLS','TOOLS_SCHEDULE','SCHEDULE_OWN_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_PROPERTY_VIEW'] as const).some(p=>hasPermission(profile,p))));
}
export function StaffAvatar({personId,name,surface,context,hasPhoto,version}:{personId?:string|null;name:string;surface:StaffIdentitySurface;context?:string;hasPhoto?:boolean;version?:string|number}){
 const {user,profile,verification}=useAccessSession(),[failed,setFailed]=useState(''),[retry,setRetry]=useState(''),[refresh,setRefresh]=useState<{personId:string;identity:string;revision:number}|null>(null);
 const identity=`${user?.id}:${JSON.stringify(profile)}`;
 const allowed=canShowStaffPhoto(profile,surface);
 const safeVersion=typeof version==='number'?String(version):photoVersion(version);
 const refreshed=refresh&&refresh.personId===personId&&refresh.identity===identity?refresh.revision:undefined;
 const src=personId&&validStaffIdentifier(personId)?`/api/staff-photos/${encodeURIComponent(personId)}?${new URLSearchParams({surface,...(context?{context}:{}),...(safeVersion?{v:safeVersion}:{}),...(refreshed!==undefined?{r:String(refreshed)}:{})})}`:'';
 // Retry a known saved portrait once per source/session key; never poll missing or unknown photos.
 const sourceKey=`${src}:${identity}:${verification}`,retrying=retry===sourceKey;
 const imageSrc=retrying?`${src}&retry=1`:src,key=`${imageSrc}:${identity}:${verification}`;
 const knownPhoto=hasPhoto===true||Boolean(photoVersion(version));
 // A displayed authorized copy refreshes only a failed matching view, once per confirmed revision; it records no save.
 useEffect(()=>{if(typeof window==='undefined')return;const saved=(event:Event)=>{const value=(event as CustomEvent).detail;if(value?.personId!==personId||value.identity!==identity||!Number.isSafeInteger(value.revision)||value.revision<0)return;if(value.displayConfirmed===true&&(value.surface!==surface||(value.context??'')!==(context??'')||hasPhoto===false||failed!==key))return;setRefresh(current=>current&&current.personId===personId&&current.identity===identity&&current.revision>=value.revision?current:value);};window.addEventListener(PHOTO_SAVED,saved);return()=>window.removeEventListener(PHOTO_SAVED,saved);},[personId,identity,surface,context,hasPhoto,failed,key]);
 // Native lazy loading can request the entire roster several screens ahead.
 const overview=usePathname()==='/operations/overview';
 const avatar=useRef<HTMLSpanElement>(null);
 const [visible,setVisible]=useState(false);
 useEffect(()=>{
  if(!overview||visible||!avatar.current)return;
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}
  });
  observer.observe(avatar.current);
  return()=>observer.disconnect();
 },[overview,visible]);
 const image=(!overview||visible)&&src&&allowed&&verification==='AUTHENTICATED'&&(hasPhoto!==false||refreshed!==undefined)&&failed!==key;
 const unavailable=allowed&&verification==='AUTHENTICATED'&&knownPhoto&&failed===key;
 return <span ref={avatar} className={styles.avatar} role="img" aria-label={`${image?'Photo':unavailable?'Photo unavailable':'Initials'} for ${name}`} title={unavailable?'Saved photo unavailable':undefined}>{image?<img key={key} src={imageSrc} width={34} height={34} alt="" loading="lazy" referrerPolicy="same-origin" onError={()=>{if(knownPhoto&&!retrying)setRetry(sourceKey);else setFailed(key);}} onLoad={()=>{if(personId&&hasPhoto===true&&typeof version==='number'&&Number.isSafeInteger(version)&&version>=0&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent(PHOTO_SAVED,{detail:{personId,revision:version,identity,displayConfirmed:true,surface,context}}));}}/>:<span aria-hidden="true">{staffInitials(name)||'—'}</span>}</span>;
}
