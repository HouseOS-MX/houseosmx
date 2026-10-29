'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useSharedFrontDeskBirthdays} from '@/components/FrontDeskBirthdaySource';
import {birthdayView,newerBirthday,type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {birthdayHorizonEnd,mergeBirthdayContinuity,mergeBirthdayPlanning} from './guest-birthday-continuity';
import {createGuestIntelligenceSessionReader} from './overview-guest-intelligence-client';
import {isAuthorizationFailure} from './client-security-context';

type Brief=Pick<BirthdaySnapshot,'upcomingBirthdays'|'birthdayPlanning'>;
/** One component/access lifetime. Daily Brief enrichment never gates current source facts. */
export function useGuestMomentSource(pathname:string,date:string,allowed:boolean){
 const shared=useSharedFrontDeskBirthdays(),frontDesk=pathname==='/app'&&shared!==null;
 const [stored,setStored]=useState<{snapshot:BirthdaySnapshot|null;attempt:'PENDING'|'SUCCESS'|'FAILED';error:string}>({snapshot:null,attempt:'PENDING',error:''});
 const [brief,setBrief]=useState<Brief|null>(null),[now,setNow]=useState(Date.now);
 const snapshot=useRef(stored.snapshot);snapshot.current=stored.snapshot;
 useEffect(()=>{if(frontDesk)setStored({snapshot:shared.value,attempt:shared.refreshFailed?'FAILED':shared.phase==='LOADING'?'PENDING':'SUCCESS',error:shared.message});},[frontDesk,shared?.value,shared?.phase,shared?.message,shared?.refreshFailed]);
 useEffect(()=>{
  if(frontDesk||!allowed)return;
  let active=true,inFlight=false,denied=false;
  const reader=createGuestIntelligenceSessionReader();
  const load=async()=>{if(inFlight||denied)return;inFlight=true;try{
   const row=await reader.full<BirthdaySnapshot>();
   if(active){if(row.date!==date)throw new Error('Guest source calendar date does not match.');setNow(Date.now());setStored(p=>({snapshot:newerBirthday(p.snapshot,row,date),attempt:'SUCCESS',error:''}));}
  }catch(error){if(active){denied=isAuthorizationFailure(error);setStored(p=>({snapshot:denied?null:p.snapshot,attempt:'FAILED',error:denied?'Guest source access is no longer authorized.':'Guest source refresh unavailable.'}));}}finally{inFlight=false}};
  // Preserve the existing bridge's authorized same-date warm navigation, without another read.
  if(!birthdayView(snapshot.current,date,Date.now(),'SUCCESS').value)void load();
  const timer=window.setInterval(()=>void load(),60_000);
  return()=>{active=false;reader.dispose();window.clearInterval(timer)};
 },[frontDesk,date,allowed]);
 useEffect(()=>{
  if(!allowed)return;
  let active=true,inFlight=false;const controller=new AbortController();
  const load=async()=>{if(inFlight)return;inFlight=true;try{
   const response=await fetch(`/api/operations/daily-brief?date=${encodeURIComponent(date)}`,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
   const body=await response.json();
   if(active&&response.ok&&body?.ok&&body.snapshot?.date===date)setBrief(body.snapshot.data?.guests??null);
  }catch{/* Optional enrichment cannot discard independently confirmed source facts. */}finally{inFlight=false}};
  void load();const timer=window.setInterval(()=>void load(),60_000);
  return()=>{active=false;controller.abort();window.clearInterval(timer)};
 },[date,allowed]);
 const source=frontDesk?shared:birthdayView(stored.snapshot,date,now,stored.attempt,stored.error);
 const confirmedAt=source.value?.dobSync?.lastConfirmedAt;
 useEffect(()=>{const stamp=Date.parse(confirmedAt??'');if(!Number.isFinite(stamp))return;const delay=Math.max(0,stamp+600001-Date.now());const expiry=setTimeout(()=>setNow(Date.now()),delay);return()=>clearTimeout(expiry)},[confirmedAt]);
 const data=useMemo(()=>{
  const live=allowed?source.value:null;if(!live)return null;
  const upcomingBirthdays=mergeBirthdayContinuity({liveBirthdays:live.upcomingBirthdays,liveGuests:live.guests??[],priorBirthdays:brief?.upcomingBirthdays??[],operatingDate:live.date,horizonEnd:live.birthdayHorizonEnd??birthdayHorizonEnd(live.date,live.birthdayHorizonDays)});
  return {...live,upcomingBirthdays,birthdayPlanning:mergeBirthdayPlanning({live:live.birthdayPlanning,prior:brief?.birthdayPlanning,birthdays:upcomingBirthdays})};
 },[source.value,brief,allowed]);
 return {data,phase:allowed?source.phase:'RESTRICTED',message:allowed?source.message:'Guest Moments are restricted.',confirmedAt:source.confirmedAt};
}
