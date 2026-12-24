'use client';
import type {CSSProperties} from 'react';
import {CakeCoverage,DobCoverageRate} from './BirthdayCoverageBridge';
import {dobGapSummary} from '@/domain/dob-unresolved-positions';
import type {StaffDobCoverage} from '@/domain/staff-overview';
import {staleTime} from '@/domain/cloudbeds-display';
import styles from './BirthdayCoverageBridge.module.css';

export function CanonicalBirthdayCoverage({coverage,birthdayToday=false,onOpen,concise=false,surface="overview"}:{surface?:"overview"|"frontdesk";coverage?:StaffDobCoverage;birthdayToday?:boolean;onOpen?:()=>void;concise?:boolean}){
 const available=coverage?.dobCoverageStatus==='AVAILABLE',expected=coverage?.expectedGuests??0,known=coverage?.dobKnown??0,percent=Math.max(0,Math.min(100,Math.round(coverage?.coveragePct??0)));
 const stale=available?staleTime(coverage?.populationAsOf):null;
 const qualification=available&&!coverage?.populationComplete?' · incomplete profiles':'';
 const primary=available?`${known}/${expected} DOBs`:'DOB UNAVAILABLE',secondary=available?`${percent}% of in-house guests · ${dobGapSummary(coverage!)}${qualification}`:'Current DOB coverage unavailable';
 const title=available?`${stale?`STALE · ${stale} CDMX · `:""}${known} of ${expected} ${stale?"last confirmed":"current"} in-house guests have a DOB (${expected>0?`${(known/expected*100).toFixed(1)}%`:'rate unavailable'}). ${dobGapSummary(coverage!)}${qualification}.`:'Authoritative current DOB coverage unavailable.';
 const appearance:CSSProperties={position:'relative',width:concise?72:80,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:0,textAlign:'center',color:'var(--ink, #191915)',zIndex:3,border:0,background:'transparent',padding:0,font:'inherit',borderRadius:8};
 const gaps=available?coverage?.dobUnknown:null;
 const content=<>
  <CakeCoverage compact={!concise} percent={percent} available={available&&expected>0} birthdayToday={birthdayToday}/>
  <strong style={{fontSize:10,lineHeight:1.08,letterSpacing:'.035em',fontWeight:650,whiteSpace:'normal'}}>{primary}</strong>
  <DobCoverageRate known={known} expected={expected} available={available}/>
  {stale&&<span data-dob-stale style={{font:'bold 10px/1.2 var(--mono)',color:'var(--red)'}}>STALE<br/>{stale} CDMX</span>}
  {concise&&onOpen&&gaps!=null&&gaps>0&&<span className={styles.gapLink}>View {gaps} {gaps===1?'gap':'gaps'}</span>}
  {!concise&&<span style={{fontSize:8,lineHeight:1.08,letterSpacing:'.03em',opacity:.58,whiteSpace:'normal'}}>{available?dobGapSummary(coverage!):secondary}</span>}</>;
 return onOpen?<button type="button" data-houseos-dob-cake={surface==="overview"?"true":undefined} title={title} aria-label={stale?`Open DOB gap summary · stale as of ${stale} CDMX`:"Open in-house guests missing date of birth"} onClick={onOpen} style={{...appearance,cursor:'pointer'}}>{content}</button>:<div data-houseos-dob-cake={surface==="overview"?"true":undefined} title={title} role="img" aria-label={title} style={appearance}>{content}</div>;
}
