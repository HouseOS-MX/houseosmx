"use client";
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useBirthdayCalendarDate} from '@/lib/use-front-desk-birthdays';
import {pollVisibleJson} from '@/lib/poll-visible-source';
import type {ReturningArrivalGuest,ReturningArrivalLane,ReturningArrivalsView} from '@/domain/returning-arrivals';
import styles from './FrontDeskReturningGuests.module.css';
import panels from './FrontDeskGuestPanels.module.css';
import {guestPanelTime} from './guest-panel-presentation';

const property='8335835769864192';
const dateLabel=(value:string|null)=>value?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(value.slice(0,10)+'T12:00:00Z')):'unknown';
function People({guests}:{guests:ReturningArrivalGuest[]}){
 return <div className={panels.people}>{guests.map(g=><article className={panels.person} key={g.key}>
  <b>Welcome back · {g.guestName}</b>{g.change&&<p>{g.change==='ADDED_SINCE_BRIEF'?'Added since brief':'History now confirmed'}</p>}
  <p><small>{g.stayCount==null?'Stay count unknown':`${g.stayCount} recorded stays`} · last stay {dateLabel(g.lastStayDate)}</small></p>
  {g.retained&&<p className={panels.retained}>Last confirmed prior-stay evidence · history not current</p>}
  {g.retained&&g.confirmedAt&&<details className={panels.details}><summary>Prior-stay evidence</summary><time dateTime={g.confirmedAt}>{guestPanelTime(g.confirmedAt)}</time></details>}
 </article>)}</div>;
}
function Coverage({lane}:{lane:ReturningArrivalLane}){
 return <>{lane.pendingHistory>0&&<span className={panels.qualification}>{`${lane.pendingHistory} guest${lane.pendingHistory===1?' remains':'s remain'} unknown.`}</span>}
  {lane.missingProfiles!==null&&lane.missingProfiles>0&&<span className={panels.qualification}>{`${lane.missingProfiles} guest profile${lane.missingProfiles===1?'':'s'} still missing.`}</span>}
  {lane.missingProfiles===null&&<span className={panels.qualification}>Full guest profile coverage not confirmed.</span>}</>;
}
export default function FrontDeskReturningGuests({embedded=false}:{embedded?:boolean}={}){
 const date=useBirthdayCalendarDate(),{user,profile,verification}=useAccessSession();
 const allowed=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,property)&&hasPermission(profile,'GUEST_VIEW');
 const scope=JSON.stringify([clientSecurityIdentity(user,profile),date,allowed]),current=useRef(scope);current.current=scope;
 const [stored,setStored]=useState<{scope:string;value:ReturningArrivalsView|null;error:string}>({scope,value:null,error:''});
 useEffect(()=>{
  setStored({scope,value:null,error:allowed?'':'Returning arrivals are restricted.'});
  if(!allowed)return;
  return pollVisibleJson<ReturningArrivalsView>(`/api/integrations/cloudbeds/guest-intelligence?view=returning-arrivals&date=${date}`,60_000,'Returning arrivals unavailable',value=>{
   if(current.current!==scope)return;
   if(value.version!==1||value.propertyId!==property||value.date!==date||!value.arriving||!value.inHouse||!Array.isArray(value.arriving.returning)||!Array.isArray(value.inHouse.returning)){
    setStored({scope,value:null,error:'Saved arrival evidence does not match the current date and property.'});return;
   }
   setStored({scope,value,error:''});
  },error=>{if(error&&current.current===scope)setStored({scope,value:null,error});});
 },[scope,date,allowed]);
 const value=allowed&&stored.scope===scope?stored.value:null,error=stored.scope===scope?stored.error:'';
 const lane=value?.arriving,known=lane?.returning.length??0;
 const status=!value?(error?'Unavailable':'Reading history'):lane?.complete?`${known} CONFIRMED`:known?`${known}+ CONFIRMED`:'History incomplete';
 const summary=!value?'Returning-guest status unknown.':known?`${known} confirmed returning guest${known===1?'':'s'} still expected today.`:lane?.confirmedReturning===0?'0 confirmed returning guests still expected today.':'Returning arrivals not yet confirmed.';
 const panel=<div className={panels.pair} data-front-desk-guest-panels><section className={`card ${panels.card}`} aria-label="Returning guests" data-front-desk-returning-guests>
  <div className={panels.head}><div><h3>Returning guests</h3><span className={panels.period}>Today · arriving guests</span></div><span className={panels.status}>{status}</span></div>
  <p role="status" className={panels.summary}>{!value&&!error?'Reading saved arrival history…':summary}{lane&&<Coverage lane={lane}/>}</p>
  {value?.membershipFreshness==='LAST_CONFIRMED'?<p className={panels.period}>Last confirmed arrival list</p>:lane&&!lane.membershipComplete?<p className={panels.period}>Arrival coverage incomplete</p>:null}
  {lane&&known>0&&<People guests={lane.returning}/>}
  {value&&<details className={panels.details}><summary>{`Already in house · ${value.inHouse.returning.length?`${value.inHouse.returning.length}${value.inHouse.complete?'':'+'} confirmed returning`:value.inHouse.complete?'0 confirmed returning':'Returning status unknown'}`}</summary><Coverage lane={value.inHouse}/><People guests={value.inHouse.returning}/>{value.inHouse.confirmedReturning===0&&<p>No confirmed returning guests in the complete matching in-house histories.</p>}</details>}
  <details className={panels.details}><summary>Source and definition</summary>
  {lane&&<p className={panels.period}>{lane.reservations.length} recorded expected reservation{lane.reservations.length===1?'':'s'}{lane.expectedGuests!==null?` · ${lane.expectedGuests} guests${lane.membershipComplete?'':' represented'}`:''}</p>}
   <p>Returning means a completed prior stay matched by guest ID. Cloudbeds Repeat Guest Flag is not supplied. Names are never used to match history.</p>
   {lane?.confirmedReturning===0?<p>No completed prior stay was found in the complete matching guest-ID histories.</p>:<p>Available history does not confirm a complete zero; additional returning guests may be unconfirmed.</p>}
   {value?.baseline.status==='UNAVAILABLE'?<p>{value.baseline.publishedAt?'Today’s published brief has no usable returning-arrivals baseline.':'A published returning-arrivals baseline is unavailable.'} Existing arrivals are included; no added-since-brief timing is inferred.</p>:value&&<p>{value.baseline.status==='PARTIAL'?'Partial brief baseline. ':''}Added since brief means a new reservation in the current saved arrival list; history now confirmed refers to an arrival already in the brief.</p>}
   {value&&<><p>Arrival membership <time dateTime={value.sourceAsOf}>{guestPanelTime(value.sourceAsOf)}</time></p><p>Guest roster {value.historySourceAsOf?<time dateTime={value.historySourceAsOf}>{guestPanelTime(value.historySourceAsOf)}</time>:'unavailable'}. Individual prior-stay confirmations retain their original clocks.</p><p>Pending histories are retried in bounded batches by the existing Cloudbeds sync. This screen reads saved results on its existing one-minute schedule.</p></>}
   {error&&<p>{error}</p>}
  </details>
  {!profile?.frontDeskOnly&&<div className={panels.footer}><a href="/operations/guest-intelligence">Open Guest Intelligence →</a></div>}
 </section></div>;
 return embedded?panel:<div className={styles.wrap}>{panel}</div>;
}
