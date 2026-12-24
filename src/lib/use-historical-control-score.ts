'use client';
import {useEffect,useState} from 'react';
import {operatingDateFor} from '@/domain/operating-day';
import {CLOUDBEDS_DISPLAY_MS,staleTime} from '@/domain/cloudbeds-display';
import {getClientSecuritySnapshot,scopedClientCacheKey} from './client-security-context';

type Reading={score:number;asOf:string};
function valid(row:Reading|null,day:string,now:number):row is Reading{
 const stamp=Date.parse(row?.asOf??'');
 return !!row&&Number.isInteger(row.score)&&row.score>=0&&row.score<=100&&Number.isFinite(stamp)&&
  stamp<=now&&operatingDateFor(new Date(stamp))===day;
}

// The combined percentage is not a stored PMS fact. Preserve only a number and
// its original clock in the authenticated tab, never reconstructed control facts.
export function useHistoricalControlScore(identity:string|null,asOf:string|null,score:number|null){
 const [saved,setSaved]=useState<{key:string;reading:Reading}|null>(null);
 const security=getClientSecuritySnapshot();
 const key=identity&&security.phase==='VERIFIED'&&security.identity===identity?scopedClientCacheKey('control-score',security):null;
 const now=Date.now(),day=operatingDateFor(new Date(now));
 useEffect(()=>{
  if(!key){setSaved(null);return}
  const time=Date.now();
  let prior:Reading|null=null;
  try{prior=JSON.parse(window.sessionStorage.getItem(key)??'null')}catch{/* Storage is optional. */}
  const next=score!==null&&asOf?{score,asOf}:null;
  if(valid(next,day,time)&&time-Date.parse(next.asOf)<=CLOUDBEDS_DISPLAY_MS&&
     (!valid(prior,day,time)||Date.parse(next.asOf)>=Date.parse(prior.asOf))){
   prior=next;
   try{window.sessionStorage.setItem(key,JSON.stringify(next))}catch{/* Keep the mounted reading only. */}
  }
  if(valid(prior,day,time))setSaved({key,reading:prior});
 },[key,day,asOf,score]);
 const reading=saved?.key===key?saved.reading:null;
 return valid(reading,day,now)&&staleTime(reading.asOf,now)?reading:null;
}
