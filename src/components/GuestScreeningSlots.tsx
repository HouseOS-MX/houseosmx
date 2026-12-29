'use client';
import dynamic from 'next/dynamic';
import {createContext,useContext,useState,type ReactNode} from 'react';
import type {AccessProfile} from '@/config/access/permissions';

const Alert=dynamic(()=>import('./GuestScreeningAlert'),{ssr:false});
export type ScreeningSlots={today:ReactNode;handover:ReactNode;desk:ReactNode};
const Slots=createContext<ScreeningSlots|null>(null);
export function GuestScreeningLink({place}:{place:keyof ScreeningSlots}){
 return useContext(Slots)?.[place]??null;
}

export function GuestScreeningCaseLink({caseId}:{caseId?:string}){
 const access=useContext(Slots)?.desk;
 return access?<a className="iconbtn" href={'/operations/guest-care/verification'+(caseId?'?case='+encodeURIComponent(caseId):'')}>Guest verification</a>:null;
}

// The enclosing AccessGate remounts this boundary when the session changes.
// One client reader supplies every surface, including an open Daily Brief.
export function GuestScreeningScope({children,enabled,profile,user,signOut}:{
 children:ReactNode;enabled:boolean;profile:AccessProfile|null;user:{role:string};signOut:()=>void;
}){
 const [slots,publish]=useState<ScreeningSlots|null>(null);
 return <Slots.Provider value={enabled?slots:null}>
  {children}
  {enabled&&profile&&<Alert profile={profile} user={user} signOut={signOut} publish={publish}/>}
 </Slots.Provider>;
}
