'use client';
import {useEffect,useState} from 'react';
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
 const {user,profile,verification}=useAccessSession(),[failed,setFailed]=useState(''),[refresh,setRefresh]=useState<{personId:string;identity:string;revision:number}|null>(null);
 const identity=`${user?.id}:${JSON.stringify(profile)}`;
 useEffect(()=>{if(typeof window==='undefined')return;const saved=(event:Event)=>{const value=(event as CustomEvent).detail;if(value?.personId===personId&&value.identity===identity&&Number.isSafeInteger(value.revision)&&value.revision>=0)setRefresh(current=>current&&current.personId===personId&&current.identity===identity&&current.revision>=value.revision?current:value);};window.addEventListener(PHOTO_SAVED,saved);return()=>window.removeEventListener(PHOTO_SAVED,saved);},[personId,identity]);
 const allowed=canShowStaffPhoto(profile,surface);
 const safeVersion=typeof version==='number'?String(version):photoVersion(version);
 const refreshed=refresh&&refresh.personId===personId&&refresh.identity===identity?refresh.revision:undefined;
 const src=personId&&validStaffIdentifier(personId)?`/api/staff-photos/${encodeURIComponent(personId)}?${new URLSearchParams({surface,...(context?{context}:{}),...(safeVersion?{v:safeVersion}:{}),...(refreshed!==undefined?{r:String(refreshed)}:{})})}`:'';
 const key=`${src}:${user?.id}:${JSON.stringify(profile)}:${verification}`;
 const image=src&&allowed&&verification==='AUTHENTICATED'&&(hasPhoto!==false||refreshed!==undefined)&&failed!==key;
 return <span className={styles.avatar} role="img" aria-label={`${image?'Photo':'Initials'} for ${name}`}>{image?<img key={key} src={src} width={34} height={34} alt="" loading="lazy" referrerPolicy="same-origin" onError={()=>setFailed(key)}/>:<span aria-hidden="true">{staffInitials(name)||'—'}</span>}</span>;
}
