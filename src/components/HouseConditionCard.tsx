"use client";
import type {DeeperHouseRisk} from '@/lib/use-deeper-house-risk';
import {useId,type ReactNode} from 'react';
import Link from 'next/link';
import {useAccessSession} from './AccessGate';
import {Card} from './Primitives';
import {HouseControlInstrument,HouseControlDetails} from './HouseControlInstrument';
import {presentHouseControls,type ConditionMeaning} from './house-condition-presentation';
import {HouseGuestExperiencePulse} from './HouseGuestExperiencePulse';
import {OwnerAttentionReview} from './OwnerAttentionReview';
import {HousePreflights} from './HousePreflights';
import {HouseBarGoal} from './HouseBarGoal';
import {OverviewHeroRevenuePlaceholders} from './OverviewFinancialPulses';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {staffOverviewAccess,type StaffOverview} from '@/domain/staff-overview';
import {measureHouseControl,type HouseControlInput} from '@/domain/house-control';
import {useHistoricalControlScore} from '@/lib/use-historical-control-score';
import {clientSecurityIdentity,getClientSecuritySnapshot} from '@/lib/client-security-context';
import {staleTime} from '@/domain/cloudbeds-display';
import {CONTROL_CONFIRMATION_MAX_MS} from '@/domain/overview-display-continuity';
import styles from '@/app/operations/overview/overview.module.css';
import layout from './OverviewOperationalSurface.module.css';
const label=(value:string)=>value.replaceAll('_',' ');
const unknownControls:HouseControlInput={pmsStatus:'LOADING',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0},blockedBeds:0};
function AuthorizedLink({href,children,className}:{href:string;children:ReactNode;className?:string}){const {profile}=useAccessSession();return canAccessProductionPath(profile,href)?<Link href={href} prefetch={false} className={className}>{children}</Link>:<div className={className}>{children}</div>}
function SourceState({section}:{section:StaffOverview['condition']|StaffOverview['priorities']|undefined}){if(!section)return <p className={layout.source}>Reading authorized operational sources…</p>;return <p className={layout.source} data-source-state={section.state}>{label(section.state)} · {section.source}{section.asOf?` · confirmed ${section.asOf}`:''}{section.state==='UNAVAILABLE'?' · Complete source evidence is unavailable.':''}</p>}
export type HouseConditionSnapshot={condition:StaffOverview['condition'];priorities:StaffOverview['priorities'];verificationDetail?:string};
export function HouseRequirements({priorities,deeperRisk,className=styles.reasonCell}:{priorities?:StaffOverview['priorities'];deeperRisk?:DeeperHouseRisk;className?:string}){
 const summary=priorities?.data;
 const atRisk=deeperRisk?deeperRisk.count:summary?.atRisk;
 return <AuthorizedLink href="/operations/automation" className={className}><span>Requirements</span><b>{atRisk!=null?`${atRisk} at risk`:'Unavailable'}{summary&&` · ${summary.verificationRequired} verification required`}</b>{deeperRisk?.lastConfirmed?<small>LAST CONFIRMED</small>:summary&&priorities?.state!=='CURRENT'&&<small>{label(priorities?.state||'UNAVAILABLE')}</small>}</AuthorizedLink>;
}
/** Callers own financial reads. Only the daily percentage is shared with House Condition viewers. */
export function HouseConditionCard({requirementsInContext=false,preflights,preflightFailed,deeperRisk,condition:conditionSection,priorities,verificationDetail,heroFinancial,occupancy,experienceAllowed=false,showUnconfirmedInstrument=false,surface='house'}:{requirementsInContext?:boolean;preflights?:StaffOverview['preflights'];preflightFailed?:boolean;deeperRisk?:DeeperHouseRisk;condition?:StaffOverview['condition'];priorities?:StaffOverview['priorities'];verificationDetail?:string;heroFinancial?:ReactNode;occupancy?:ReactNode;experienceAllowed?:boolean;showUnconfirmedInstrument?:boolean;surface?:'house'|'staff'}){
 const {profile,user,verification}=useAccessSession(),access=staffOverviewAccess(profile,surface),visible=(section:StaffOverview['condition']|undefined)=>section?.state!=='RESTRICTED';
 const showExperience=experienceAllowed&&access.experience;
 const journeys=conditionSection?.guestJourneys;
 const condition=conditionSection?.data,summary=priorities?.data,controls=condition?.controls;
 // Overall coverage and established control warnings are independent. Readers retain the original expiry.
 const age=Date.now()-Date.parse(conditionSection?.asOf||'');
 const checks=controls&&(conditionSection?.state==='CURRENT'||conditionSection?.state==='LAST_CONFIRMED')&&Number.isFinite(age)&&age>=0&&age<=CONTROL_CONFIRMATION_MAX_MS?measureHouseControl(controls).checks:[];
 const confirmedControls=checks.length?controls:undefined;
 const allowed=verification==='AUTHENTICATED'&&user&&access.condition&&visible(conditionSection)&&priorities?.state!=='RESTRICTED';
 // The staff surface and stand-alone control summaries keep their original, narrower meaning.
 const dayMode=surface==='house'&&getClientSecuritySnapshot().phase!=='UNBOUND';
 const identity=verification==='AUTHENTICATED'&&user&&access.condition&&visible(conditionSection)?clientSecurityIdentity(user,profile):null;
 const stamp=conditionSection?.asOf??null;
 const reading=confirmedControls?.pmsStatus==='LIVE'?measureHouseControl(confirmedControls).score:null;
 const lastScore=useHistoricalControlScore(!dayMode&&allowed?identity:null,stamp,reading);
 const historical=!confirmedControls?lastScore:null;
 const stale=staleTime(historical?.asOf??(confirmedControls?stamp:null));
 const reasons=confirmedControls?presentHouseControls(confirmedControls).reasons:[];
 const coverageUnconfirmed=!confirmedControls||condition?.condition==='INCOMPLETE'||condition?.dataHealth!=='COMPLETE'||conditionSection?.state!=='CURRENT';
 const unconfirmed=coverageUnconfirmed||reasons.some(r=>r.meaning==='UNCONFIRMED');
 const meanings:ConditionMeaning[]=['BLOCKED','NEEDS ATTENTION','UNCONFIRMED'];
 const warning=checks.some(check=>check.level==='FAILED')?'CRITICAL':checks.some(check=>check.level==='WATCH')?'WATCH':null;
 const tone=checks.length?warning??(condition?.condition==='INCOMPLETE'?'INCOMPLETE':condition?.tone||'INCOMPLETE'):'INCOMPLETE';
 const houseLabel=unconfirmed?'House health unconfirmed':reasons.some(r=>r.meaning==='BLOCKED')?'Recorded house blocks':condition?.condition==='ACTION_REQUIRED'?'Action required':condition?.condition==='ATTENTION_REQUIRED'?'Needs attention':condition?.condition==='STABLE'?'House stable':'House health unconfirmed';
 const description=useId();
 const Details=surface==='house'?'div':'details';
 return <> {visible(conditionSection)&&access.condition&&<Card title="House condition" meta={occupancy&&unconfirmed?'Coverage unconfirmed':'operational status · evidence coverage'} className={`${styles.houseState} ${layout.conditionCard} ${occupancy?layout.withOccupancy:''}`}>
 <div data-overview-section="condition" className={layout.controlFirst} role="group" aria-describedby={surface==='house'&&!dayMode?description:undefined}>
  <ul className={layout.conditionMeanings} aria-label="House condition reasons">
   {stale&&<li data-cloudbeds-stale><b>Cloudbeds STALE</b><span>{stale} CDMX</span></li>}
   {meanings.map(meaning=>{
    const details=reasons.filter(r=>r.meaning===meaning&&r.control!=='bed-truth').map(r=>r.summary);
    if(meaning==='UNCONFIRMED'&&!occupancy&&(coverageUnconfirmed||unconfirmed&&!details.length))details.push('source coverage');
    return details.length?<li key={meaning}><b>{meaning}</b><span>{details.join(' · ')}</span></li>:null;
   })}
  </ul>
  {(dayMode||controls||showUnconfirmedInstrument)&&<HouseControlInstrument scoreIdentity={dayMode?identity:undefined} historical={historical} confirmedAt={confirmedControls?conditionSection?.asOf:null} coverageUnconfirmed={unconfirmed} sourceState={conditionSection?.state} tone={tone} signalCount={condition?.signalCount||0} {...(confirmedControls??unknownControls)}
   goal={surface==='house'&&verification==='AUTHENTICATED'?<HouseBarGoal key={user?.id}/>:undefined}/>}
 </div>
 {heroFinancial??<OverviewHeroRevenuePlaceholders/>}
 <div className={layout.conditionContext} data-guest-metrics={surface==='house'&&showExperience||undefined}>
 {showExperience&&<HouseGuestExperiencePulse/>}
 <div className={layout.supportingDetails} data-house-condition-footer>
  {!requirementsInContext&&<HouseRequirements priorities={priorities} deeperRisk={deeperRisk}/>}
  {surface==='house'?<div className={styles.reasonCell} aria-label="Guest Journeys">
   <span>Guest Journeys</span>
   {journeys?<><b>{journeys.uniqueCdmx>0?(journeys.reachedPuebla/journeys.uniqueCdmx).toLocaleString('en-US',{style:'percent',maximumFractionDigits:2}):'No guests'}</b>
    <small>30 days through {new Date(journeys.through+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})}</small></>
    :<small>{conditionSection?.guestJourneysPending||!conditionSection?'Loading…':'Report unavailable'}</small>}
  </div>:<AuthorizedLink href="/operations/integrations" className={styles.reasonCell}><span>Data health</span><b>{label(condition?.dataHealth||'INCOMPLETE')}</b>{conditionSection?.state==='LAST_CONFIRMED'&&<small>LAST CONFIRMED</small>}</AuthorizedLink>}
 </div>
 </div>
 {occupancy}
 {surface==='house'&&<HousePreflights list={preflights} failed={preflightFailed}/>}
 <div className={surface==='staff'?layout.conditionActions:undefined}>
 {surface==='staff'&&<OwnerAttentionReview/>}
 <Details id={description} hidden={surface==='house'} className={layout.conditionDetails} data-house-condition-details>{surface==='staff'&&<summary>Details</summary>}<div>
  <h4>{houseLabel}</h4><p>{condition?.reason||'The current authorized sources cannot establish the operating condition.'}</p><SourceState section={conditionSection}/>
  <ul>{meanings.map(meaning=>{
   const details=reasons.filter(r=>r.meaning===meaning).map(r=>r.detail);
   if(meaning==='UNCONFIRMED'&&coverageUnconfirmed)details.push(!confirmedControls?'Current control evidence unavailable':conditionSection?.state==='LAST_CONFIRMED'?'Last-confirmed evidence; overall condition not fully current':`Overall source coverage ${label(condition?.dataHealth||'INCOMPLETE').toLowerCase()}; full condition not confirmed`);
   return details.length?<li key={meaning}><b>{meaning}</b> · {details.join(' · ')}</li>:null;
  })}</ul>
  <p>Operational controls only · this percentage does not establish whole-house health.</p>
  {confirmedControls?<HouseControlDetails coverageUnconfirmed={unconfirmed} {...confirmedControls} tone={tone} signalCount={condition?.signalCount||0}/>:<p>Control score unavailable · control state {tone}. Complete control evidence has not been established.</p>}
  <h4>Operational Requirements</h4><p>{summary?`${summary.active} active · ${summary.governanceGaps} genuine governance gap${summary.governanceGaps===1?'':'s'} · ${summary.sourceTruth} intentional source-truth control${summary.sourceTruth===1?'':'s'}`:'Complete authorized Requirement truth is unavailable'}</p><SourceState section={priorities}/>
  <h4>Data health</h4><p>{verificationDetail||'Required operating sources must be complete.'}</p>
 </div></Details></div></Card>}
 </>;
}
