'use client';
import {useEffect,useRef,useState} from 'react';
import {CakeCoverage,DobDetailDialog,type DobDetailResponse} from './BirthdayCoverageBridge';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {chooseDobCoverage} from '@/lib/overview-guest-intelligence-client';
import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';
import type {useFrontDeskBirthdays} from '@/lib/use-front-desk-birthdays';
import styles from './FrontDeskToday.module.css';

type Props={source:Omit<ReturnType<typeof useFrontDeskBirthdays>,'countries'>;calendarDate:string;compact?:boolean};
const time=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'unavailable';

/** Count-only display reuses the existing source lifetime; guest details are click-only. */
export function FrontDeskDobCoverage({source,calendarDate,compact=false}:Props){
 const {user,profile,verification}=useAccessSession();
 const allowed=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'GUEST_VIEW')&&hasPermission(profile,'GUEST_MOMENTS_VIEW');
 const scope=JSON.stringify([clientSecurityIdentity(user,profile),calendarDate,allowed]);
 const current=useRef(scope);current.current=scope;
 const [request,setRequest]=useState<{scope:string;sequence:number}|null>(null);
 const [result,setResult]=useState<{scope:string;detail:DobDetailResponse|null;loading:boolean;error:string|null;denied:boolean}|null>(null);
 useEffect(()=>{setRequest(null);setResult(null)},[scope]);
 const coverage=allowed?source.coverage.value:null;
 const open=allowed&&request?.scope===scope;
 const state=result?.scope===scope?result:null;
 const close=()=>{setRequest(null);setResult(null)};
 useEffect(()=>{
  if(!open||!allowed)return;
  let active=true;const controller=new AbortController();
  setResult({scope,detail:null,loading:true,error:null,denied:false});
  void fetch('/api/integrations/cloudbeds/dob-missing',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])}).then(async response=>{
   const body=await response.json();
   if(!response.ok||!body?.ok){const error=Object.assign(new Error(body?.error||'DOB details unavailable.'),{denied:response.status===401||response.status===403});throw error;}
   const view=frontDeskDobCoverage({date:body.date,guestDataCoverage:body.coverage},calendarDate,Date.now());
   if(!view.value||!Array.isArray(body.missingGuests))throw new Error(view.message||'Canonical DOB details are incomplete.');
   if(chooseDobCoverage(coverage?{dobCoverage:coverage}:undefined,body.coverage)!==body.coverage)throw new Error('Current DOB population changed. Close and reopen details to read the newer canonical state.');
   if(active&&current.current===scope)setResult({scope,detail:body as DobDetailResponse,loading:false,error:null,denied:false});
  }).catch(error=>{if(active&&current.current===scope)setResult({scope,detail:null,loading:false,error:error instanceof Error?error.message:'DOB details unavailable.',denied:Boolean(error?.denied)});});
  return()=>{active=false;controller.abort()};
  // No source polling here: a new request requires an explicit open/refresh action.
 },[open,allowed,scope,request?.sequence]);
 useEffect(()=>{if(!open)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')close()};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape)},[open]);
 const birthdayToday=allowed&&source.value?.date===calendarDate&&Boolean(source.value.birthdays.some(g=>g.birthdayToday===true&&g.birthdayInDays===0&&g.birthdayDate===calendarDate&&/^\d{4}-\d{2}-\d{2}$/.test(g.birthDate??'')));
 const percent=coverage?Math.round(coverage.coveragePct??0):0;
 const title=coverage?`${coverage.dobKnown} of ${coverage.expectedGuests} current in-house guests have a DOB (${percent}%). ${coverage.dobUnknown} DOBs not captured.`:'DOB coverage unavailable';
 const content=<><CakeCoverage percent={percent} available={Boolean(coverage&&coverage.expectedGuests>0)} birthdayToday={Boolean(birthdayToday)}/><strong>{coverage?`${coverage.dobKnown}/${coverage.expectedGuests} DOBs`:'DOB coverage unavailable'}</strong><span>{coverage?`${percent}% · ${coverage.dobUnknown} not captured`:allowed?(compact?source.coverage.phase:source.coverage.message):'DOB coverage is restricted.'}</span></>;
 return <div className={styles.dobCake} data-frontdesk-dob-cake="true" data-coverage-phase={allowed?source.coverage.phase:'RESTRICTED'}>
  {allowed&&coverage?<button type="button" title={title} aria-label="Open in-house guests missing date of birth" onClick={()=>setRequest(p=>({scope,sequence:(p?.sequence??0)+1}))}>{content}</button>:<div role="img" aria-label={title}>{content}</div>}
  {compact?<><small>{allowed?source.coverage.phase:'RESTRICTED'}{coverage?` · In-house as of ${time(coverage.populationAsOf)} · DOB evidence ${time(coverage.dobEvidenceAsOf)}`:''}</small><details><summary>Coverage details</summary>{coverage&&<p>{coverage.dobIdentifiedMissing} identified without DOB · {coverage.dobUnresolved} unresolved positions</p>}<p>{allowed?source.coverage.message:'DOB coverage is restricted.'}</p></details></>:<>
  {coverage&&<small>{coverage.dobIdentifiedMissing} identified without DOB · {coverage.dobUnresolved} unresolved positions</small>}
  {coverage&&<small>In-house as of {time(coverage.populationAsOf)} · DOB evidence {time(coverage.dobEvidenceAsOf)}</small>}
  {coverage&&(source.coverage.phase!=='CURRENT'||source.refreshFailed)&&<small role="status">{source.coverage.message}</small>}
  </>}
  {open&&<DobDetailDialog detail={state?.detail??null} loading={state?.loading??true} error={state?.error??null} refreshDisabled={state?.denied} onClose={close} onRefresh={()=>{if(!state?.denied)setRequest(p=>({scope,sequence:(p?.sequence??0)+1}))}}/>}
 </div>;
}
