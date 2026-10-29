"use client";
import {useEffect,useRef,useState} from 'react';
import {createGuestIntelligenceSessionReader} from '@/lib/overview-guest-intelligence-client';
import type {CloudbedsGuestIntelligence,GuestCountriesRepresented} from '@/server/cloudbeds-guest-intelligence';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {birthdayView,newerBirthday,type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {isAuthorizationFailure} from './client-security-context';
import {useBirthdayCalendarDate} from './use-front-desk-birthdays';

type Evidence={dobSync?:BirthdaySnapshot['dobSync'];guestDataCoverage?:BirthdaySnapshot['guestDataCoverage'];nationalityConfirmedAt?:string;sync?:{syncedAt?:string;freshness?:string}};
export type GuestDetails=CloudbedsGuestIntelligence&Evidence;
type Retained=Partial<GuestDetails>&{ok:true;retained:true;date:string};
export type GuestSummary={date:string;country?:{value:GuestCountriesRepresented;confirmedAt:string;retained:boolean};birthday?:{count:number|null;lastConfirmedCount:number|null;days:number;confirmedAt:string;status:string;retained:boolean;phase:string;message:string}};
const stamp=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
export function guestSummary(value:Retained|GuestDetails):GuestSummary{
 const retained='retained' in value&&value.retained===true;
 const countryAt=value.nationalityConfirmedAt??(!retained?(value.sync?.syncedAt??value.asOf):undefined);
 const evidence=assessBirthdaySource({...value,birthdays:value.birthdays??value.upcomingBirthdays?.filter(g=>g.birthdayInDays===0)},birthdayCalendarDate(new Date().toISOString()),Date.now());
 return{date:value.date,
  ...(value.guestCountriesRepresented&&stamp(countryAt)?{country:{value:value.guestCountriesRepresented,confirmedAt:countryAt,retained}}:{}),
  ...(Array.isArray(value.upcomingBirthdays)&&stamp(value.dobSync?.lastConfirmedAt)?{birthday:{count:evidence.counts.upcoming,lastConfirmedCount:evidence.lastConfirmed?.upcoming??null,days:value.birthdayHorizonDays??7,confirmedAt:value.dobSync.lastConfirmedAt,status:value.dobSync.status??'UNCONFIRMED',retained,phase:evidence.phase,message:evidence.message}}:{}),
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
 const calendarDate=useBirthdayCalendarDate(),scope=JSON.stringify([identity,calendarDate]);
 const [details,setDetails]=useState<GuestDetails|null>(null),[summary,setSummary]=useState<GuestSummary|null>(null),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(''),[summaryError,setSummaryError]=useState('');
 const [birthdaySnapshot,setBirthdaySnapshot]=useState<BirthdaySnapshot|null>(null),[now,setNow]=useState(Date.now),[storedScope,setStoredScope]=useState(scope);
 const retryRef=useRef<()=>void>(()=>{});
 useEffect(()=>{
  let active=true,fullPending=false,retainedPending=false,denied=false;
  setStoredScope(scope);setDetails(null);setSummary(null);setBirthdaySnapshot(null);setError('');setSummaryError('');
  if(!allowed){setRefreshing(false);return;}
  const reader=createGuestIntelligenceSessionReader(scope),valid=()=>active&&!denied&&calendarDate===birthdayCalendarDate(new Date().toISOString());
  const deny=(reason:unknown)=>{if(!isAuthorizationFailure(reason))return false;denied=true;reader.dispose();setDetails(null);setSummary(null);setBirthdaySnapshot(null);setError('Guest information is no longer authorized.');return true;};
  const acceptBirthday=(value:Retained|GuestDetails)=>{if(value.date===calendarDate&&Array.isArray(value.birthdays)&&Array.isArray(value.upcomingBirthdays)){setNow(Date.now());setBirthdaySnapshot(current=>newerBirthday(current,value as BirthdaySnapshot,calendarDate));}};
  const retained=async()=>{if(retainedPending)return;retainedPending=true;try{
   const value=await reader.retained<Retained>();if(!value.ok||value.retained!==true||!value.date)throw Error('Unavailable');
   if(valid()&&value.date===calendarDate){acceptBirthday(value);setSummary(current=>newerGuestSummary(current,guestSummary(value)));setSummaryError('');}
  }catch(reason){if(valid()&&!deny(reason))setSummaryError('Retained summary unavailable.')}finally{retainedPending=false;}};
  const full=async()=>{if(fullPending)return;fullPending=true;setRefreshing(true);try{
   const value=await reader.full<GuestDetails>();if(!value.ok||!value.date||!stamp(value.sync?.syncedAt??value.asOf)||!Array.isArray(value.guests))throw Error('Unavailable');
   if(valid()&&value.date===calendarDate){acceptBirthday(value);setDetails(current=>newerGuestDetails(current,value));setSummary(current=>newerGuestSummary(current,guestSummary(value)));setError('');}
  }catch(reason){if(valid()&&!deny(reason))setError(reason instanceof Error&&['TimeoutError','AbortError'].includes(reason.name)?'Guest details timed out after 45 seconds. Last confirmed information is retained.':'Guest details could not be refreshed. Last confirmed information is retained.');}finally{fullPending=false;if(active)setRefreshing(false);}};
  const refresh=()=>{if(!valid())return;setNow(Date.now());void retained();void full();};retryRef.current=refresh;refresh();
  const timer=window.setInterval(refresh,60_000);
  return()=>{active=false;reader.dispose();window.clearInterval(timer);if(retryRef.current===refresh)retryRef.current=()=>{};};
 },[allowed,scope,calendarDate]);
 const confirmedAt=birthdaySnapshot?.dobSync?.lastConfirmedAt;
 useEffect(()=>{const stamp=Date.parse(confirmedAt??'');if(!Number.isFinite(stamp))return;const delay=stamp+600001-Date.now();if(delay<=0){setNow(Date.now());return;}const timer=setTimeout(()=>setNow(Date.now()),delay);return()=>clearTimeout(timer)},[confirmedAt,identity]);
 const visible=allowed&&storedScope===scope;
 const birthday=birthdayView(visible?birthdaySnapshot:null,calendarDate,now,error?'FAILED':'SUCCESS');
 const currentSummary=visible&&summary?{...summary,...(birthdaySnapshot?{birthday:guestSummary(birthdaySnapshot as Retained).birthday}:{})}:null;
 return{details:visible?details:null,summary:currentSummary,birthday,refreshing,error,summaryError,retry:()=>retryRef.current()};
}
