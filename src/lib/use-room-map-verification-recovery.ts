'use client';
import {useEffect,useRef} from 'react';

/** Recover only a recent work-CAS/Requirement gap. Never replay a write or turn
 * a notification into readiness. At most two existing authorized map GETs per
 * identity/day/work revision; any failed/expired source stops the recovery. */
export function useRoomMapVerificationRecovery(input:{identity:string;date?:string;revision?:number;asOf?:string;pending:boolean;current:boolean;loading:boolean;refresh:()=>void}){
 const {identity,date,revision,asOf,pending,current,loading,refresh}=input;
 const scope=JSON.stringify([identity,date,revision]);
 const budget=useRef({scope,attempts:0,stopped:false});
 if(budget.current.scope!==scope)budget.current={scope,attempts:0,stopped:false};
 if(!current&&!loading)budget.current.stopped=true;
 const latest=useRef(input);latest.current=input;
 useEffect(()=>{
  if(!pending||!current||loading||budget.current.stopped||budget.current.attempts>=2||
   !date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<0)return;
  const timer=setTimeout(()=>{
   const next=latest.current,age=Date.now()-Date.parse(next.asOf||'');
   if(JSON.stringify([next.identity,next.date,next.revision])!==scope||!next.pending||!next.current||next.loading||
    budget.current.stopped||!Number.isFinite(age)||age<0||age>300000)return;
   budget.current.attempts++;next.refresh();
  },budget.current.attempts===0?1000:2000);
  return()=>clearTimeout(timer);
 },[scope,date,revision,asOf,pending,current,loading,refresh]);
}
