'use client';
import {createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from 'react';

import {usePathname} from 'next/navigation';

type Milestone='inspection'|'condition';
const Startup=createContext<{waiting:boolean;priority:Milestone|'both';settle:(source:Milestone)=>void}>({waiting:false,priority:'both',settle:()=>{}});

/** One initial head start for bed and condition reads. No data is cached here.
 * A slow or absent source cannot hold the other cards indefinitely. */
export function DashboardStartup({children}:{children:ReactNode}){
 const path=usePathname();
 return <FrontDeskStartup active={path==='/app'||path==='/operations/overview'} priority={path==='/app'?'inspection':'condition'}>{children}</FrontDeskStartup>;
}
export function FrontDeskStartup({active,priority='both',children}:{active:boolean;priority?:Milestone|'both';children:ReactNode}){
 const visit=useMemo(()=>({active,priority}),[active,priority]);
 const [progress,setProgress]=useState({visit,mask:0});
 const completed=progress.visit===visit?progress.mask:0;
 const setCompleted=useCallback((mask:number)=>setProgress({visit,mask}),[visit]);
 const requiredMask={inspection:1,condition:2,both:3}[priority];
 const waiting=active&&(completed & requiredMask)!==requiredMask;
 const settle=useCallback((source:Milestone)=>setProgress(previous=>({visit,mask:(previous.visit===visit?previous.mask:0)|(source==='inspection'?1:2)})),[visit]);
 useEffect(()=>{
  if(!active){setCompleted(0);return;}
  if(!waiting)return;
  const fallback=setTimeout(()=>setCompleted(3),priority==='both'?3000:8000);
  return()=>clearTimeout(fallback);
 },[active,waiting,priority,setCompleted]);
 const value=useMemo(()=>({waiting,settle,priority}),[waiting,settle,priority]);
 return <Startup.Provider value={value}>{children}</Startup.Provider>;
}
export const useFrontDeskStartup=()=>useContext(Startup);
export function useFrontDeskMilestone(source:Milestone,settled:boolean){
 const {waiting,settle}=useFrontDeskStartup();
 useEffect(()=>{if(waiting&&settled)settle(source)},[source,waiting,settled,settle]);
}

/** A provider that is already operating keeps its subscription and draft on navigation. */
export function useDeferInitialDashboardRead(applicable=true){
 const waiting=useFrontDeskStartup().waiting&&applicable;
 const [started,setStarted]=useState(!waiting);
 useEffect(()=>{if(!waiting)setStarted(true)},[waiting]);
 return waiting&&!started;
}

export function DashboardSecondary({children}:{children:ReactNode}){
 return useDeferInitialDashboardRead()?null:<>{children}</>;
}
