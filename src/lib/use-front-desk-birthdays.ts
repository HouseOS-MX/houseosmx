'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {BIRTHDAY_FRESH_MS,birthdayView,newerBirthday,type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {frontDeskDobCoverage,type DobCoverageSnapshot} from '@/domain/front-desk-dob-coverage';
import {chooseDobCoverage,createGuestIntelligenceSessionReader} from './overview-guest-intelligence-client';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {clientSecurityIdentity,isAuthorizationFailure} from './client-security-context';
import {frontDeskCountries,frontDeskCountrySnapshot,newerFrontDeskCountries,type FrontDeskCountrySnapshot} from '@/domain/front-desk-countries';
import {COUNTRY_CONTEXT_CONFIRMED,type CountryContextGaps} from '@/domain/country-context-gaps';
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
export function useFrontDeskBirthdays(date:string,enabled=true,waiting=false){
 const {user,profile,verification}=useAccessSession();
 const allowed=enabled&&verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'GUEST_VIEW');
 const birthdayAllowed=allowed&&hasPermission(profile!,'GUEST_MOMENTS_VIEW');
 const scope=JSON.stringify([clientSecurityIdentity(user,profile),date,allowed]);
 const current=useRef(scope);current.current=scope;
 const [stored,setStored]=useState<{scope:string;snapshot:BirthdaySnapshot|null;coverage?:DobCoverageSnapshot|null;attempt:'PENDING'|'SUCCESS'|'FAILED';error:string}>({scope,snapshot:null,attempt:'PENDING',error:''});
 const [now,setNow]=useState(Date.now);
 const [countryStored,setCountryStored]=useState<{scope:string;snapshot:FrontDeskCountrySnapshot|null;failed:boolean}>({scope,snapshot:null,failed:false});
 useEffect(()=>{
  let active=true,inFlight=false,retainedPending=false,denied=false;
  const reader=createGuestIntelligenceSessionReader(scope),valid=()=>active&&!denied&&current.current===scope;
  setStored({scope,snapshot:null,attempt:'PENDING',error:allowed?'':'Birthday information is restricted.'});
  setCountryStored({scope,snapshot:null,failed:false});
  if(!allowed||waiting)return()=>reader.dispose();
  const reject=(error:unknown,countryFailure=true)=>{
   if(!valid())return;
   const message=error instanceof Error?error.message:'Birthday source unavailable.';
   if(isAuthorizationFailure(error)){denied=true;setCountryStored({scope,snapshot:null,failed:true});setStored({scope,snapshot:null,attempt:'FAILED',error:'Birthday information is no longer authorized.'});return;}
   if(countryFailure)setCountryStored(p=>p.scope===scope?{...p,failed:true}:p);
   setStored(p=>p.scope===scope?{...p,attempt:'FAILED',error:message}:p);
  };
  const acceptCountries=(row:Parameters<typeof frontDeskCountrySnapshot>[0],retained:boolean)=>{
   if(!valid())return;
   const snapshot=frontDeskCountrySnapshot(row,retained);
   if(!snapshot||snapshot.date!==date){if(!retained)setCountryStored(p=>p.scope===scope?{...p,failed:true}:p);return;}
   setNow(Date.now());setCountryStored(p=>({scope,snapshot:newerFrontDeskCountries(p.scope===scope?p.snapshot:null,snapshot),failed:retained&&p.scope===scope?p.failed:false}));
  };
  const accept=(snapshot:BirthdaySnapshot,retained:boolean)=>{
   if(!valid())return;
   if(snapshot?.date!==date){if(!retained)reject(new Error('Birthday source calendar date does not match.'),false);return;}
   if(!snapshot||!Array.isArray(snapshot.birthdays)||!Array.isArray(snapshot.upcomingBirthdays)){if(!retained)reject(new Error('Birthday source evidence is incomplete.'),false);return;}
   setNow(Date.now());
   setStored(p=>{
    if(!valid())return p;
    const previous=p.scope===scope?p.snapshot:null,incoming={...snapshot,retained};
    const priorCoverage=p.scope===scope?p.coverage:null;
    const chosenCoverage=snapshot.guestDataCoverage?chooseDobCoverage(priorCoverage?.guestDataCoverage,snapshot.guestDataCoverage):undefined;
    const coverage:DobCoverageSnapshot={date,guestDataCoverage:chosenCoverage};
    const incomingView=birthdayView(incoming,date,Date.now(),retained?'PENDING':'SUCCESS');
    if(!incoming.dobSync?.todayCheck&&!incomingView.value&&previous&&birthdayView(previous,date,Date.now(),'SUCCESS').value)return{scope,snapshot:previous,coverage,attempt:'FAILED',error:incomingView.message};
    const chosen=newerBirthday(previous,incoming,date);
    const newer=Date.parse(incoming.dobSync?.lastConfirmedAt??'')>Date.parse(previous?.dobSync?.lastConfirmedAt??'');
    return{scope,snapshot:chosen,coverage,attempt:retained?(newer?'PENDING':p.attempt==='FAILED'?'FAILED':p.attempt==='SUCCESS'?'SUCCESS':'PENDING'):'SUCCESS',error:retained&&!newer?p.error:''};
   });
  };
  type GuestSnapshot=BirthdaySnapshot&Partial<FrontDeskCountrySnapshot>;
  const confirmed=(event:Event)=>{const detail=(event as CustomEvent<Pick<CountryContextGaps,'report'|'context'>>).detail;if(detail?.report.metadata.property.id==='8335835769864192'&&detail.report.metadata.operatingDate===date)acceptCountries({ok:true,date,nationalityConfirmedAt:detail.report.metadata.sourceConfirmedAt,guestCountriesRepresented:detail.context},false)};
  window.addEventListener?.(COUNTRY_CONTEXT_CONFIRMED,confirmed);
  // Aggregate access never starts the birthday/provider reader or a new polling timer.
  if(!birthdayAllowed){
   void reader.countries<GuestSnapshot>().then(row=>acceptCountries(row,true)).catch(reject);
   return()=>{active=false;reader.dispose();window.removeEventListener?.(COUNTRY_CONTEXT_CONFIRMED,confirmed)};
  }
  const retained=async()=>{if(retainedPending||!valid())return;retainedPending=true;try{const row=await reader.retained<GuestSnapshot>();acceptCountries(row,true);accept(row,true)}catch(e){if(isAuthorizationFailure(e))reject(e)}finally{retainedPending=false}};
  const load=async()=>{if(inFlight||!valid())return;inFlight=true;try{const row=await reader.full<GuestSnapshot>();acceptCountries(row,false);accept(row,false)}catch(e){if(valid())reject(e)}finally{inFlight=false}};
  const refreshBoth=()=>{void retained();void load()};refreshBoth();
  const refresh=window.setInterval(refreshBoth,60_000),clock=window.setInterval(()=>setNow(Date.now()),30_000);
  return()=>{active=false;reader.dispose();window.removeEventListener?.(COUNTRY_CONTEXT_CONFIRMED,confirmed);window.clearInterval(refresh);window.clearInterval(clock)};
 },[scope,date,allowed,birthdayAllowed,waiting]);
 const bookedTimes=JSON.stringify(stored.snapshot?.bookedBirthdays?.map(g=>g.confirmedAt)??[]);
 useEffect(()=>{if(stored.scope!==scope)return;const now=Date.now(),timers=(JSON.parse(bookedTimes) as string[]).map(at=>Date.parse(at)+BIRTHDAY_FRESH_MS+1).filter(at=>Number.isFinite(at)&&at>now).map(at=>setTimeout(()=>setNow(Date.now()),at-now));return()=>timers.forEach(clearTimeout)},[bookedTimes,scope,stored.scope]);
 const confirmedAt=stored.snapshot?.dobSync?.lastConfirmedAt;
 const countryAt=countryStored.snapshot?.nationalityConfirmedAt;
 useEffect(()=>{
  const stamp=Date.parse(countryAt??'');if(countryStored.scope!==scope||!Number.isFinite(stamp))return;
  const delay=stamp+120_001-Date.now();if(delay<=0)return;
  const expiry=setTimeout(()=>setNow(Date.now()),delay);return()=>clearTimeout(expiry);
 },[countryAt,scope,countryStored.scope]);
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
 const countries=allowed?frontDeskCountries(countryStored.scope===scope?countryStored.snapshot:null,date,now,countryStored.scope===scope&&countryStored.failed):{state:'RESTRICTED' as const,data:null,asOf:null,source:'Canonical represented-country aggregates',date};
 if(!birthdayAllowed)return{countries,phase:'RESTRICTED' as const,value:null,lastConfirmed:null,confirmedAt:null,message:'Birthday information is restricted.',refreshFailed:false,coverage:{phase:'RESTRICTED' as const,value:null,message:'DOB coverage is restricted.'}};
 const row=stored.scope===scope?stored:{snapshot:null,attempt:'PENDING' as const,error:''};
 return{countries,...birthdayView(row.snapshot,date,now,row.attempt,row.error),coverage:frontDeskDobCoverage('coverage' in row?row.coverage??null:null,date,now,row.attempt==='FAILED'),refreshFailed:row.attempt==='FAILED'};
}

