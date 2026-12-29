'use client';
import dynamic from 'next/dynamic';
import {createContext,useContext,useState,type ReactNode} from 'react';
import {screeningRights} from '@/domain/guest-screening';
import type {AccessProfile} from '@/config/access/permissions';

const Alert=dynamic(()=>import('./GuestScreeningAlert'),{ssr:false});
export type ScreeningSlots={today:ReactNode;handover:ReactNode;desk:ReactNode};
const board='/operations/guest-care/verification';
const Slots=createContext<ScreeningSlots|null>(null);
export function GuestScreeningLink({place}:{place:keyof ScreeningSlots}){
 const slots=useContext(Slots);
 if(!slots)return null;
 if(place==='desk')return <><a className="btn dark" href={board}>Guest Blacklist</a>{slots.desk}</>;
 return slots[place];
}

export function GuestScreeningCaseLink({caseId}:{caseId?:string}){
 const access=useContext(Slots);
 return access?<a className="iconbtn" href={board+(caseId?'?case='+encodeURIComponent(caseId):'')}>Guest Blacklist</a>:null;
}

// The enclosing AccessGate remounts this boundary when the session changes.
// One client reader supplies every surface, including an open Daily Brief.
export function GuestScreeningScope({children,enabled,profile,user,signOut}:{
 children:ReactNode;enabled:boolean;profile:AccessProfile|null;user:{role:string};signOut:()=>void;
}){
 // Navigation must work before the alert reader finishes loading, even with no alerts.
 // A server-side denial still removes all links.
 const [slots,publish]=useState<ScreeningSlots|null>({desk:null,today:null,handover:null});
 const allowed=enabled&&screeningRights(user,profile).verify;
 return <Slots.Provider value={allowed?slots:null}>
  {children}
  {allowed&&profile&&<Alert profile={profile} user={user} signOut={signOut} publish={publish}/>}
 </Slots.Provider>;
}
