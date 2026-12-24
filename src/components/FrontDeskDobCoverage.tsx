'use client';
import {dobGapSummary} from '@/domain/dob-unresolved-positions';
import {useEffect,useState,type ReactNode} from 'react';
import {CanonicalBirthdayCoverage} from './CanonicalBirthdayCoverage';
import {CakeCoverage,DobDetailDialog} from './BirthdayCoverageBridge';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useDobDetails} from '@/lib/use-dob-details';
import type {useFrontDeskBirthdays} from '@/lib/use-front-desk-birthdays';
import styles from './FrontDeskToday.module.css';
import {BIRTHDAY_CONFIRMATION_MS} from '@/domain/birthday-source';
import {hasUnexpiredBookedBirthday} from '@/domain/booked-birthdays';

type Props={source:Omit<ReturnType<typeof useFrontDeskBirthdays>,'countries'>;calendarDate:string;compact?:boolean;render?:(indicator:ReactNode,details:ReactNode)=>ReactNode};
const time=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'unavailable';

/** Count-only display reuses the existing source lifetime; guest details are click-only. */
export function FrontDeskDobCoverage({source,calendarDate,compact=false,render}:Props){
 const {user,profile,verification}=useAccessSession();
 const allowed=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'GUEST_VIEW')&&hasPermission(profile,'GUEST_MOMENTS_VIEW');
 const scope=JSON.stringify([clientSecurityIdentity(user,profile),calendarDate,allowed]);
 const [request,setRequest]=useState<{scope:string;sequence:number;unresolved?:boolean}|null>(null);
 useEffect(()=>{setRequest(null)},[scope]);
 const coverage=allowed?source.coverage.value:null;
 const display=coverage??(allowed&&source.coverage.phase==='EXPIRED'&&'historical' in source.coverage?source.coverage.historical:undefined);
 const open=allowed&&request?.scope===scope;
 const state=useDobDetails({open,enabled:allowed,scope,date:calendarDate,referenceCoverage:coverage?{dobCoverage:coverage}:undefined});
 const close=()=>setRequest(null);
 useEffect(()=>{if(!open)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')close()};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape)},[open]);
 const birthdayEvidence=source.value??(source.phase==='LAST_CONFIRMED'?source.lastConfirmed:null);
 const bookedEvidence=source.value??source.lastConfirmed;
 const age=Date.now()-Date.parse(source.confirmedAt??'');
 const needsBirthdayVerification=bookedEvidence?.date===calendarDate&&Boolean(bookedEvidence.birthdayVerification?.length);
 const activeBirthday=(bookedEvidence?.bookedBirthdays!==undefined?hasUnexpiredBookedBirthday(bookedEvidence.bookedBirthdays,calendarDate,Date.now(),bookedEvidence.birthdayPresence):age>=0&&age<=BIRTHDAY_CONFIRMATION_MS&&birthdayEvidence?.date===calendarDate&&Boolean(birthdayEvidence.birthdays.some(g=>g.birthdayToday===true&&g.birthdayInDays===0&&g.birthdayDate===calendarDate&&/^\d{4}-\d{2}-\d{2}$/.test(g.birthDate??''))));
 const birthdayToday=allowed&&(needsBirthdayVerification||activeBirthday);
 const percent=coverage?Math.round(coverage.coveragePct??0):0;
 const title=coverage?`${coverage.dobKnown} of ${coverage.expectedGuests} current in-house guests have a DOB (${percent}%). ${dobGapSummary(coverage)}.`:'DOB coverage unavailable';
 const content=<><CakeCoverage compact={compact} percent={percent} available={Boolean(coverage&&coverage.expectedGuests>0)} birthdayToday={Boolean(birthdayToday)}/><strong>{coverage?`${coverage.dobKnown}/${coverage.expectedGuests} DOBs`:'DOB coverage unavailable'}</strong>{!(compact&&render)&&<span>{coverage?`${percent}% · ${dobGapSummary(coverage)}`:allowed?(compact?source.coverage.phase:source.coverage.message):'DOB coverage is restricted.'}</span>}</>;
 const gaps=coverage&&<>{coverage.dobIdentifiedMissing} missing DOBs · <button type="button" style={{border:0,background:'transparent',color:'inherit',padding:'4px 0',font:'inherit',textDecoration:'underline',cursor:'pointer'}} onClick={()=>setRequest(p=>({scope,sequence:(p?.sequence??0)+1,unresolved:true}))}>{coverage.dobUnresolved} missing guest profiles</button></>;
 const coverageDetails=<div data-birthday-dob-details>{!coverage&&display&&<p>STALE · {time(display.populationAsOf)} CDMX · {display.dobKnown}/{display.expectedGuests} DOBs · {display.dobUnknown} gaps</p>}<p>{coverage?`${coverage.dobKnown}/${coverage.expectedGuests} DOBs · ${percent}% · ${coverage.dobUnknown} not captured`:title}</p><p>DOB coverage · {allowed?source.coverage.phase:'RESTRICTED'}</p>{coverage&&<p>In-house as of {time(coverage.populationAsOf)} · DOB evidence {time(coverage.dobEvidenceAsOf)}</p>}{coverage&&<p>{gaps}</p>}<p>{allowed?source.coverage.message:'DOB coverage is restricted.'}</p></div>;
 const dialog=open&&<DobDetailDialog detail={state.detail} loading={state.loading} error={state.error} refreshDisabled={state.denied} onClose={close} onRefresh={state.refresh} initialUnresolvedOpen={Boolean(request?.unresolved)}/>;
 // Compose the same indicator/actions into the shared card; no additional reader is mounted.
 if(compact&&render){
  const indicator=<div data-frontdesk-dob-cake="true" data-coverage-phase={allowed?source.coverage.phase:'RESTRICTED'}>
   <CanonicalBirthdayCoverage surface="frontdesk" concise coverage={display} birthdayToday={Boolean(birthdayToday)}
    onOpen={allowed&&display?()=>setRequest(p=>({scope,sequence:(p?.sequence??0)+1})):undefined}/>
  </div>;
  return <>{render(indicator,coverageDetails)}{dialog}</>;
 }
 return <div className={styles.dobCake} data-frontdesk-dob-cake="true" data-coverage-phase={allowed?source.coverage.phase:'RESTRICTED'}>
  {allowed&&coverage?<button type="button" title={title} aria-label="Open in-house guests missing date of birth" onClick={()=>setRequest(p=>({scope,sequence:(p?.sequence??0)+1}))}>{content}</button>:<div role="img" aria-label={title}>{content}</div>}
  {compact?<><small>{allowed?source.coverage.phase:'RESTRICTED'}</small><details><summary>Coverage details</summary>{coverage&&<p>In-house as of {time(coverage.populationAsOf)} · DOB evidence {time(coverage.dobEvidenceAsOf)}</p>}{coverage&&<p>{gaps}</p>}<p>{allowed?source.coverage.message:'DOB coverage is restricted.'}</p></details></>:<>
  {coverage&&<small>{gaps}</small>}
  {coverage&&<small>In-house as of {time(coverage.populationAsOf)} · DOB evidence {time(coverage.dobEvidenceAsOf)}</small>}
  {coverage&&(source.coverage.phase!=='CURRENT'||source.refreshFailed)&&<small role="status">{source.coverage.message}</small>}
  </>}
  {dialog}
 </div>;
}
