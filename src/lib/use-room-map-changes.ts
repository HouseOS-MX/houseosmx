'use client';
import {useEffect,useRef,useState} from 'react';
import {subscribeHousekeepingChanges} from './housekeeping-notifications';

/** A notice is invalidation only: the existing authorized map GET still supplies
 * all occupancy/readiness truth. One read per new high-water, never a write. */
export function useRoomMapChanges(input:{enabled:boolean;identity:string;date?:string;revision?:number;loading:boolean;refresh:()=>void}){
 const {enabled,identity,date,revision,loading,refresh}=input;
 const current=useRef(input);current.current=input;
 const pending=useRef({revision:-1,requested:-1,force:false});
 const [notice,setNotice]=useState(0);
 const scope=enabled&&date&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&typeof revision==='number'&&Number.isSafeInteger(revision)&&revision>=0?`housekeeping-${date}`:null;
 useEffect(()=>{
  pending.current={revision:-1,requested:-1,force:false};
  if(!scope)return;
  let active=true;
  const stop=subscribeHousekeepingChanges(scope,change=>{
   if(!active||change.scope!==scope||!Number.isSafeInteger(change.revision)||change.revision<0)return;
   const known=current.current.revision;
   if(typeof known!=='number'||!Number.isSafeInteger(known))return;
   // The existing feed uses revision zero on a restriction: recheck normal
   // authorization; do not infer empty work or adopt a lower revision.
   if(change.revision===0&&known>0)pending.current.force=true;
   else if(change.revision<=Math.max(known,pending.current.revision))return;
   pending.current.revision=Math.max(pending.current.revision,change.revision);
   setNotice(value=>value+1);
  });
  // The feed itself fences actor generation and unsubscribes on cleanup.
  return()=>{active=false;stop();};
 },[scope,identity]);
 useEffect(()=>{
  if(!scope||loading||typeof revision!=='number'||!Number.isSafeInteger(revision))return;
  const next=pending.current;
  if(!next.force&&(next.revision<=revision||next.revision<=next.requested))return;
  next.force=false;next.requested=next.revision;refresh();
 },[scope,identity,notice,loading,revision,refresh]);
}
