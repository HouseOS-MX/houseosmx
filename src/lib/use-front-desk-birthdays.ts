'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {BIRTHDAY_FRESH_MS,birthdayView,newerBirthday,type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {frontDeskDobCoverage,type DobCoverageSnapshot} from '@/domain/front-desk-dob-coverage';
import {chooseDobCoverage,createGuestIntelligenceSessionReader} from './overview-guest-intelligence-client';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {clientSecurityIdentity,isAuthorizationFailure} from './client-security-context';
/** Calendar birthdays advance at CDMX midnight, independently of the 07:00 House day. */
export function useBirthdayCalendarDate(){
 const [date,setDate]=useState(()=>birthdayCalendarDate(new Date().toISOString()));
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>;
  const update=()=>{
   const now=new Date(),calendarDate=birthdayCalendarDate(now.toISOString());
   setDate(calendarDate);
   clearTimeout(timer);
   // Mexico City uses UTC-06:00; this is the same midnight contract as Overview.
   timer=setTimeout(update,Date.parse(calendarDate+'T00:00:00-06:00')+86_400_000-now.getTime());
  };
  update();
  window.addEventListener?.('focus',update);
  window.addEventListener?.('pageshow',update);
  if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',update);
  return()=>{
   clearTimeout(timer);
   window.removeEventListener?.('focus',update);
   window.removeEventListener?.('pageshow',update);
   if(typeof document!=='undefined')document.removeEventListener?.('visibilitychange',update);
  };
 },[]);
 return date;
}
export function useFrontDeskBirthdays(date:string,enabled=true){
 const {user,profile,verification}=useAccessSession();
 const allowed=enabled&&verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'GUEST_VIEW')&&hasPermission(profile,'GUEST_MOMENTS_VIEW');
 const scope=JSON.stringify([clientSecurityIdentity(user,profile),date,allowed]);
 const current=useRef(scope);current.current=scope;
 const [stored,setStored]=useState<{scope:string;snapshot:BirthdaySnapshot|null;coverage?:DobCoverageSnapshot|null;attempt:'PENDING'|'SUCCESS'|'FAILED';error:string}>({scope,snapshot:null,attempt:'PENDING',error:''});
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  let active=true,inFlight=false,retainedPending=false,denied=false;
  const reader=createGuestIntelligenceSessionReader(scope),valid=()=>active&&!denied&&current.current===scope;
  setStored({scope,snapshot:null,attempt:'PENDING',error:allowed?'':'Birthday information is restricted.'});
  if(!allowed)return()=>reader.dispose();
  const reject=(error:unknown)=>{
   if(!valid())return;
   const message=error instanceof Error?error.message:'Birthday source unavailable.';
   if(isAuthorizationFailure(error)){denied=true;setStored({scope,snapshot:null,attempt:'FAILED',error:'Birthday information is no longer authorized.'});return;}
   setStored(p=>p.scope===scope?{...p,attempt:'FAILED',error:message}:p);
  };
  const accept=(snapshot:BirthdaySnapshot,retained:boolean)=>{
   if(!valid())return;
   if(snapshot?.date!==date){if(!retained)reject(new Error('Birthday source calendar date does not match.'));return;}
   if(!snapshot||!Array.isArray(snapshot.birthdays)||!Array.isArray(snapshot.upcomingBirthdays)){if(!retained)reject(new Error('Birthday source evidence is incomplete.'));return;}
   setNow(Date.now());
   setStored(p=>{
    if(!valid())return p;
    const previous=p.scope===scope?p.snapshot:null,incoming={...snapshot,retained};
    const priorCoverage=p.scope===scope?p.coverage:null;
    const chosenCoverage=snapshot.guestDataCoverage?chooseDobCoverage(priorCoverage?.guestDataCoverage,snapshot.guestDataCoverage):undefined;
    const coverage:DobCoverageSnapshot={date,guestDataCoverage:chosenCoverage};
    const incomingView=birthdayView(incoming,date,Date.now(),retained?'PENDING':'SUCCESS');
    if(!incomingView.value&&previous&&birthdayView(previous,date,Date.now(),'SUCCESS').value)return{scope,snapshot:previous,coverage,attempt:'FAILED',error:incomingView.message};
    const chosen=newerBirthday(previous,incoming,date);
    const newer=Date.parse(incoming.dobSync?.lastConfirmedAt??'')>Date.parse(previous?.dobSync?.lastConfirmedAt??'');
    return{scope,snapshot:chosen,coverage,attempt:retained?(newer?'PENDING':p.attempt==='FAILED'?'FAILED':p.attempt==='SUCCESS'?'SUCCESS':'PENDING'):'SUCCESS',error:retained&&!newer?p.error:''};
   });
  };
  const retained=async()=>{if(retainedPending||!valid())return;retainedPending=true;try{accept(await reader.retained<BirthdaySnapshot>(),true)}catch(e){if(isAuthorizationFailure(e))reject(e)}finally{retainedPending=false}};
  const load=async()=>{if(inFlight||!valid())return;inFlight=true;try{accept(await reader.full<BirthdaySnapshot>(),false)}catch(e){if(valid())reject(e)}finally{inFlight=false}};
  const refreshBoth=()=>{void retained();void load()};refreshBoth();
  const refresh=window.setInterval(refreshBoth,60_000),clock=window.setInterval(()=>setNow(Date.now()),30_000);
  return()=>{active=false;reader.dispose();window.clearInterval(refresh);window.clearInterval(clock)};
 },[scope,date,allowed]);
 const confirmedAt=stored.snapshot?.dobSync?.lastConfirmedAt;
 const populationAt=stored.coverage?.guestDataCoverage?.dobCoverage?.populationAsOf;
 useEffect(()=>{
  const stamp=Date.parse(populationAt??'');if(stored.scope!==scope||!Number.isFinite(stamp))return;
  const delay=Math.max(0,stamp+BIRTHDAY_FRESH_MS+1-Date.now());
  if(!delay){setNow(Date.now());return;}
  const expiry=setTimeout(()=>setNow(Date.now()),delay);return()=>clearTimeout(expiry);
 },[populationAt,scope,stored.scope]);
 useEffect(()=>{
  const stamp=Date.parse(confirmedAt??'');if(stored.scope!==scope||!Number.isFinite(stamp))return;
  const delay=Math.max(0,stamp+BIRTHDAY_FRESH_MS+1-Date.now());
  if(!delay){setNow(Date.now());return;}
  const expiry=setTimeout(()=>setNow(Date.now()),delay);return()=>clearTimeout(expiry);
 },[confirmedAt,scope,stored.scope]);
 if(!allowed)return{phase:'RESTRICTED' as const,value:null,lastConfirmed:null,confirmedAt:null,message:'Birthday information is restricted.',refreshFailed:false,coverage:{phase:'RESTRICTED' as const,value:null,message:'DOB coverage is restricted.'}};
 const row=stored.scope===scope?stored:{snapshot:null,attempt:'PENDING' as const,error:''};
 return{...birthdayView(row.snapshot,date,now,row.attempt,row.error),coverage:frontDeskDobCoverage('coverage' in row?row.coverage??null:null,date,now,row.attempt==='FAILED'),refreshFailed:row.attempt==='FAILED'};
}

