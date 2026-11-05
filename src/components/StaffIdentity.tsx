'use client';
import {useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {photoVersion,staffInitials,validStaffIdentifier,type StaffIdentitySurface} from '@/domain/staff-identity';
import styles from './StaffIdentity.module.css';

export function StaffAvatar({personId,name,surface,context,hasPhoto,version}:{personId?:string|null;name:string;surface:StaffIdentitySurface;context?:string;hasPhoto?:boolean;version?:string|number}){
 const {user,profile,verification}=useAccessSession(),[failed,setFailed]=useState('');
 const allowed=Boolean(profile&&(surface==='PEOPLE'?hasPermission(profile,'USER_VIEW'):surface==='COVERAGE'?(hasPermission(profile,'HOUSE_COVERAGE_VIEW')||hasPermission(profile,'STAFF_OVERVIEW_VIEW')):(['TOOLS','TOOLS_SCHEDULE','SCHEDULE_OWN_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_PROPERTY_VIEW'] as const).some(p=>hasPermission(profile,p))));
 const safeVersion=typeof version==='number'?String(version):photoVersion(version);
 const src=personId&&validStaffIdentifier(personId)?`/api/staff-photos/${encodeURIComponent(personId)}?${new URLSearchParams({surface,...(context?{context}:{}),...(safeVersion?{v:safeVersion}:{})})}`:'';
 const key=`${src}:${user?.id}:${JSON.stringify(profile)}:${verification}`;
 const image=src&&allowed&&verification==='AUTHENTICATED'&&hasPhoto!==false&&failed!==key;
 return <span className={styles.avatar} role="img" aria-label={`${image?'Photo':'Initials'} for ${name}`}>{image?<img key={key} src={src} width={34} height={34} alt="" loading="lazy" referrerPolicy="same-origin" onError={()=>setFailed(key)}/>:<span aria-hidden="true">{staffInitials(name)||'—'}</span>}</span>;
}
export function StaffIdentity({personId,name,unassigned=false,...props}:{personId?:string|null;name:string;unassigned?:boolean;surface:StaffIdentitySurface;context?:string;hasPhoto?:boolean;version?:string|number}){
 if(unassigned)return <>Not assigned</>;
 return <span className={styles.identity}><StaffAvatar personId={personId} name={name} {...props}/><span className={styles.name}>{name}</span></span>;
}
