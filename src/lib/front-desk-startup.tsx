'use client';
import {createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from 'react';

type Milestone='inspection'|'condition';
const Startup=createContext<{waiting:boolean;settle:(source:Milestone)=>void}>({waiting:false,settle:()=>{}});

/** One initial head start for bed and condition reads. No data is cached here.
 * A slow or absent source cannot hold the other cards indefinitely. */
export function FrontDeskStartup({active,children}:{active:boolean;children:ReactNode}){
 const [completed,setCompleted]=useState(0);
 const waiting=active&&completed!==3;
 const settle=useCallback((source:Milestone)=>setCompleted(value=>value|(source==='inspection'?1:2)),[]);
 useEffect(()=>{
  if(!active){setCompleted(0);return;}
  if(!waiting)return;
  const fallback=setTimeout(()=>setCompleted(3),3000);
  return()=>clearTimeout(fallback);
 },[active,waiting]);
 const value=useMemo(()=>({waiting,settle}),[waiting,settle]);
 return <Startup.Provider value={value}>{children}</Startup.Provider>;
}
export const useFrontDeskStartup=()=>useContext(Startup);
export function useFrontDeskMilestone(source:Milestone,settled:boolean){
 const {waiting,settle}=useFrontDeskStartup();
 useEffect(()=>{if(waiting&&settled)settle(source)},[source,waiting,settled,settle]);
}
