'use client';
import {useEffect,useState} from 'react';
import {operatingDateFor} from '@/domain/operating-day';
import type {HouseDayScore} from '@/domain/house-day-score';
import {getClientSecuritySnapshot,isClientSecurityCurrent} from './client-security-context';

const interval=5*60_000;
type Reading={generation:number;score:HouseDayScore|null;busy:boolean};
export type DayReading=Omit<Reading,'generation'>&{failed:boolean;refresh:()=>void};

function currentReading(score:HouseDayScore|null|undefined):score is HouseDayScore{
 if(!score||score.status!=='LIVE'||score.date!==operatingDateFor())return false;
 const now=Date.now(),stamp=Date.parse(score.asOf);
 return Number.isFinite(stamp)&&stamp<=now+30_000&&now-stamp<=2*interval&&operatingDateFor(new Date(stamp))===score.date&&
  (score.percent===null||Number.isFinite(score.percent)&&score.percent>=0&&score.percent<=100&&(!score.partial||score.percent<100))&&
  typeof score.partial==='boolean'&&Array.isArray(score.items)&&score.items.every(row=>row&&typeof row.area==='string'&&
   typeof row.label==='string'&&typeof row.detail==='string'&&Number.isFinite(row.lost)&&row.lost>=0&&
   ['MET','MISSED','PARTIAL','PENDING','UNCONFIRMED','NA'].includes(row.state));
}

/** Read the percentage and its authorized deductions together. Never substitute the control subset. */
export function useHouseDayScore(identity?:string|null):DayReading|null{
 const [attempt,retry]=useState(0),[reading,setReading]=useState<Reading>();
 const security=getClientSecuritySnapshot();
 const allowed=!!identity&&security.phase==='VERIFIED'&&security.identity===identity;
 const day=operatingDateFor();
 useEffect(()=>{
  if(!allowed||typeof document==='undefined')return;
  const controller=new AbortController();
  const generation=security.generation;
  let timer:ReturnType<typeof setTimeout>;
  const active=()=>!controller.signal.aborted&&isClientSecurityCurrent(security);
  const read=async()=>{
   if(!active()||document.hidden)return;
   setReading(last=>({generation,busy:true,score:last?.generation===generation&&currentReading(last.score)?last.score:null}));
   try{
    const response=await fetch('/api/operations/house-score',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30_000)])});
    const result=response.ok?await response.json():null;
    if(!active())return;
    if(result?.ok!==true||!currentReading(result.score))throw Error('Score unavailable');
    setReading({generation,score:result.score,busy:false});
   }catch{
    if(active())setReading({generation,score:null,busy:false});
   }
   if(active())timer=setTimeout(read,interval);
  };
  // Expire the previous operating day even if no other dashboard data changed.
  const rollover=setTimeout(()=>retry(value=>value+1),Math.max(1,Date.parse(day+'T07:00:00-06:00')+86_400_000-Date.now()));
  const visible=()=>{if(!document.hidden&&active())retry(value=>value+1)};
  document.addEventListener('visibilitychange',visible);
  void read();
  return ()=>{controller.abort();clearTimeout(timer);clearTimeout(rollover);document.removeEventListener('visibilitychange',visible)};
 },[security,allowed,day,attempt]);
 if(identity===undefined)return null;
 const current=allowed&&reading?.generation===security.generation?reading:null;
 const score=current?.score&&currentReading(current.score)?current.score:null;
 return {score,busy:allowed&&(!current||current.busy),failed:!allowed||!!current&&!current.busy&&!score,refresh:()=>retry(value=>value+1)};
}
