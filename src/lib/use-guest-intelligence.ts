"use client";
import {useEffect,useRef,useState} from 'react';
import {createGuestIntelligenceSessionReader} from '@/lib/overview-guest-intelligence-client';
import type {CloudbedsGuestIntelligence,GuestCountriesRepresented} from '@/server/cloudbeds-guest-intelligence';

type Evidence={dobSync?:{status?:string;lastConfirmedAt?:string|null};nationalityConfirmedAt?:string;sync?:{syncedAt?:string;freshness?:string}};
export type GuestDetails=CloudbedsGuestIntelligence&Evidence;
type Retained=Partial<GuestDetails>&{ok:true;retained:true;date:string};
export type GuestSummary={date:string;country?:{value:GuestCountriesRepresented;confirmedAt:string;retained:boolean};birthday?:{count:number;days:number;confirmedAt:string;status:string;retained:boolean}};
const stamp=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
export function guestSummary(value:Retained|GuestDetails):GuestSummary{
 const retained='retained' in value&&value.retained===true;
 const countryAt=value.nationalityConfirmedAt??(!retained?(value.sync?.syncedAt??value.asOf):undefined);
 return{date:value.date,
  ...(value.guestCountriesRepresented&&stamp(countryAt)?{country:{value:value.guestCountriesRepresented,confirmedAt:countryAt,retained}}:{}),
  ...(Array.isArray(value.upcomingBirthdays)&&stamp(value.dobSync?.lastConfirmedAt)?{birthday:{count:value.upcomingBirthdays.length,days:value.birthdayHorizonDays??7,confirmedAt:value.dobSync.lastConfirmedAt,status:value.dobSync.status??'UNCONFIRMED',retained}}:{}),
 };
}
/** Source timestamps, never response arrival order, select independent summary evidence. */
export function newerGuestSummary(current:GuestSummary|null,next:GuestSummary):GuestSummary{
 if(!current||next.date>current.date)return next;
 if(next.date<current.date)return current;
 const result={...current};
 if(next.country&&(!current.country||Date.parse(next.country.confirmedAt)>Date.parse(current.country.confirmedAt)||next.country.confirmedAt===current.country.confirmedAt&&!next.country.retained))result.country=next.country;
 if(next.birthday&&(!current.birthday||Date.parse(next.birthday.confirmedAt)>Date.parse(current.birthday.confirmedAt)||next.birthday.confirmedAt===current.birthday.confirmedAt&&!next.birthday.retained))result.birthday=next.birthday;
 return result;
}
export function newerGuestDetails(current:GuestDetails|null,next:GuestDetails):GuestDetails{
 if(!current)return next;
 if(next.date<current.date)return current;
 if(next.date>current.date)return next;
 for(const [prior,incoming] of [[current.sync?.syncedAt??current.asOf,next.sync?.syncedAt??next.asOf],[current.nationalityConfirmedAt,next.nationalityConfirmedAt],[current.dobSync?.lastConfirmedAt,next.dobSync?.lastConfirmedAt]]){
  if(stamp(prior)&&(!stamp(incoming)||Date.parse(incoming)<Date.parse(prior)))return current;
 }
 return next;
}
export function useGuestIntelligence(allowed:boolean,identity:string){
 const [details,setDetails]=useState<GuestDetails|null>(null),[summary,setSummary]=useState<GuestSummary|null>(null),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(''),[summaryError,setSummaryError]=useState('');
 const retryRef=useRef<()=>void>(()=>{});
 useEffect(()=>{
  let active=true,fullPending=false,retainedPending=false;
  setDetails(null);setSummary(null);setError('');setSummaryError('');
  if(!allowed){setRefreshing(false);return;}
  const reader=createGuestIntelligenceSessionReader();
  const retained=async()=>{if(retainedPending)return;retainedPending=true;try{
   const value=await reader.retained<Retained>();if(!value.ok||value.retained!==true||!value.date)throw Error('Unavailable');
   if(active){setSummary(current=>newerGuestSummary(current,guestSummary(value)));setSummaryError('');}
  }catch{if(active)setSummaryError('Retained summary unavailable.')}finally{retainedPending=false;}};
  const full=async()=>{if(fullPending)return;fullPending=true;setRefreshing(true);try{
   const value=await reader.full<GuestDetails>();if(!value.ok||!value.date||!stamp(value.sync?.syncedAt??value.asOf)||!Array.isArray(value.guests))throw Error('Unavailable');
   if(active){setDetails(current=>newerGuestDetails(current,value));setSummary(current=>newerGuestSummary(current,guestSummary(value)));setError('');}
  }catch(reason){if(active)setError(reason instanceof Error&&['TimeoutError','AbortError'].includes(reason.name)?'Guest details timed out after 45 seconds. Last confirmed information is retained.':'Guest details could not be refreshed. Last confirmed information is retained.');}finally{fullPending=false;if(active)setRefreshing(false);}};
  const refresh=()=>{if(!active||fullPending)return;void retained();void full();};retryRef.current=refresh;refresh();
  const timer=window.setInterval(refresh,60_000);
  return()=>{active=false;reader.dispose();window.clearInterval(timer);if(retryRef.current===refresh)retryRef.current=()=>{};};
 },[allowed,identity]);
 return{details,summary,refreshing,error,summaryError,retry:()=>retryRef.current()};
}
