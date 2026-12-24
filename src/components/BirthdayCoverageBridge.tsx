"use client";

import {useEffect,useRef,useState,type CSSProperties} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {loadRetainedOverviewGuests,loadOverviewGuestIntelligence,OVERVIEW_DOB_REFRESH_MS,OVERVIEW_DOB_POPULATION_REFRESH_MS,chooseBirthdayProjection,chooseDobCoverage} from "@/lib/overview-guest-intelligence-client";
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import styles from './BirthdayCoverageBridge.module.css';
import {staleTime} from '@/domain/cloudbeds-display';
import type {StaffDobCoverage} from '@/domain/staff-overview';
import {assessBirthdaySource} from '@/domain/birthday-source';
import type {BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useDobDetails} from '@/lib/use-dob-details';
import {OVERVIEW_DOB_CONFIRMED} from '@/domain/overview-dob-confirmation';
import {dobGapSummary,validDobUnresolvedBreakdown,type DobUnresolvedBreakdown} from '@/domain/dob-unresolved-positions';
import {readDobReservationContext,type DobReservationContext} from '@/domain/dob-reservation-context';

export const OVERVIEW_DOB_DETAILS_OPEN='houseos:overview-dob-details-open';

type GuestDataCoverage={
 expectedGuests:number;
 dobKnown:number;
 dobUnknown:number|null;
 dobCoverageStatus:"AVAILABLE"|"PARTIAL"|"UNAVAILABLE";
 dobCoverage?:CurrentDobCoverage;
 dobIdentifiedMissing?:number;
 dobUnresolved?:number|null;
 populationComplete:boolean;
 birthdayAlertsComplete:boolean|null;
};
type BirthdayGuest={
 birthDate?:string|null;
 birthdayToday?:boolean;
 reservationID:string;
 guestID:string|null;
 guestName:string;
 checkIn:string|null;
 checkOut:string|null;
 birthdayDate:string|null;
 birthdayInDays:number|null;
};
type BirthdayCompanion={guestID:string|null;guestName:string;contactAvailable:boolean};
type BirthdayPlanning={
 reservationID:string;
 partySize:number|null;
 travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";
 companionCount:number|null;
 companions:BirthdayCompanion[];
 formalGroupBooking:boolean;
 source:"CLOUDBEDS_RESERVATION";
};
type GuestIntelligenceResponse={
 ok:true;
 date?:string;
 retained?:boolean;
 dobSync?:BirthdaySnapshot['dobSync'];
 guestDataCoverage?:GuestDataCoverage;
 birthdays?:BirthdayGuest[];
 upcomingBirthdays?:BirthdayGuest[];
 birthdayPlanning?:Record<string,BirthdayPlanning>;
};
type CheckInAudit={
 reservationID:string;
 checkedInAt:string|null;
 actorType:string|null;
 actorID:string|null;
 actorName:string|null;
 attribution:"CAPTURED_USER"|"CAPTURED_SYSTEM"|"HISTORY_NOT_CAPTURED"|"UNAVAILABLE";
};
type MissingDobGuest={
 reservationID:string;
 guestID:string|null;
 guestName:string;
 checkIn:string|null;
 checkOut:string|null;
 dobStatus:"MISSING";
 reservationContext?:DobReservationContext;
 checkInAudit:CheckInAudit;
};
export type DobDetailResponse={
 ok:true;
 propertyId:string;
 date:string;
 asOf:string;
 coverage:GuestDataCoverage;
 missingGuests:MissingDobGuest[];
 identifiedMissingCount:number;
 unattributedMissingCount:number;
 unresolvedDobCount?:number|null;
 unresolvedReservations?:DobUnresolvedBreakdown;
 tracking:{status:"ACTIVE"|"SETUP_FAILED"|"UNAVAILABLE"|"NOT_CHECKED";detail:string};
 attributionStatus?:'PENDING'|'AVAILABLE'|'UNAVAILABLE';
 metadataAsOf?:string;
 optionalError?:string;
 governedRequirement:{id:string;standardId:string;standardVersion:number;status:string;auditResult:string;missing:number|null;unknown:number|null;freshness:string;asOf?:string}|null;
};

const clampPct=(value:number)=>Math.max(0,Math.min(100,Math.round(value)));
const dateOnly=(value:string|null)=>value?.slice(0,10)||null;
const birthdayKey=(guest:BirthdayGuest)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;
const birthdayTiming=(guest:BirthdayGuest)=>dateOnly(guest.birthdayDate)===dateOnly(guest.checkIn)?"ARRIVAL DAY":dateOnly(guest.birthdayDate)===dateOnly(guest.checkOut)?"DEPARTURE DAY":"DURING STAY";
const shortDate=(value:string|null)=>value?value.slice(0,10):"—";
const checkedInAt=(value:string|null)=>{if(!value)return null;const date=new Date(value);if(Number.isNaN(date.getTime()))return value;return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(date);};

function Candle({lit=false}:{lit?:boolean}){return <g>
 <path className={lit?styles.flame:undefined} d="M42 5c4 4.1 4.4 7.4 0 10.4-4.4-3-4-6.3 0-10.4Z" fill="currentColor"/>
 <path d="M42 15.5v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
 <path d="M37 22.5h10v10H37z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="1.8"/>
 </g>}

function CakeSvg({hideCandle=false}:{hideCandle?:boolean}){return <svg aria-hidden="true" viewBox="0 0 84 68" width="72" height="58" fill="none" xmlns="http://www.w3.org/2000/svg">
 {!hideCandle&&<Candle/>}
 <path d="M19 31h46c3.3 0 6 2.7 6 6v22H13V37c0-3.3 2.7-6 6-6Z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="2"/>
 <path d="M14 39c4.6 0 4.6 5.7 9.2 5.7S27.8 39 32.4 39s4.6 5.7 9.2 5.7S46.2 39 50.8 39s4.6 5.7 9.2 5.7S64.6 39 69.2 39" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
 <path d="M13 58.8h58" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
</svg>}

export function CakeCoverage({percent,available,birthdayToday,compact=false}:{percent:number;available:boolean;birthdayToday:boolean;compact?:boolean}){
 const fill=available?clampPct(percent):0;
 return <div style={{position:"relative",width:compact?54:72,height:compact?44:58,color:"var(--ink, #191915)",flex:"0 0 auto"}} aria-hidden="true"><div style={{position:"relative",width:72,height:58,transform:compact?"scale(.75)":undefined,transformOrigin:"top left"}}>
  <div style={{position:"absolute",inset:0,opacity:.16}}><CakeSvg hideCandle={birthdayToday}/></div>
  <div style={{position:"absolute",left:0,top:0,bottom:0,width:`${fill}%`,overflow:"hidden"}}><div style={{width:72,height:58}}><CakeSvg hideCandle={birthdayToday}/></div></div>
  {birthdayToday&&<svg aria-hidden="true" viewBox="0 0 84 68" width="72" height="58" fill="none" style={{position:"absolute",inset:0,overflow:"visible"}}><Candle lit/></svg>}
 </div></div>;
}

function findBirthdayCell(){
 const labels=Array.from(document.querySelectorAll<HTMLElement>("span"));
 const label=labels.find(node=>node.textContent?.trim().toLowerCase()==="birthday alert");
 return label?.parentElement instanceof HTMLElement?label.parentElement:null;
}

/** Existing cake/candle visual with an aggregate-only server projection. No reads. */
export function DobCoverageRate({known,expected,available}:{known:number;expected:number;available:boolean}){
 const valid=available&&Number.isFinite(known)&&Number.isFinite(expected)&&expected>0&&known>=0&&known<=expected;
 const ratio=valid?known/expected:null;
 const band=ratio===null?'UNAVAILABLE':ratio<.9?'LOW':ratio<=.95?'ATTENTION':'GOOD';
 return <span className={styles.coverageRate} data-dob-coverage-band={band}>
  {ratio===null?'Rate unavailable':<>{(ratio*100).toFixed(1)}%<span data-dob-range> · {band==='LOW'?'Below 90%':band==='ATTENTION'?'90–95%':'Above 95%'}</span></>}
 </span>;
}

export function CanonicalBirthdayCoverage({coverage,birthdayToday=false,onOpen,concise=false,surface="overview"}:{surface?:"overview"|"frontdesk";coverage?:StaffDobCoverage;birthdayToday?:boolean;onOpen?:()=>void;concise?:boolean}){
 const available=coverage?.dobCoverageStatus==='AVAILABLE',expected=coverage?.expectedGuests??0,known=coverage?.dobKnown??0,percent=clampPct(coverage?.coveragePct??0);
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

export const hasActiveBirthday=(value:string)=>{
 const text=value.trim().toLowerCase();
 return text.includes("birthday")&&!text.startsWith("no birthday")&&!text.includes("unavailable")&&!text.includes("checking");
};

function planningCopy(data:GuestIntelligenceResponse|null){
 const birthdays=data?.upcomingBirthdays??data?.birthdays??[];
 const guest=birthdays.find(item=>item.birthdayInDays===0)??birthdays.find(item=>item.birthdayInDays===1)??birthdays[0];
 if(!guest)return null;
 const timing=birthdayTiming(guest);
 const planning=data?.birthdayPlanning?.[birthdayKey(guest)];
 const party=planning?.travelParty??"UNKNOWN";
 const companionCount=planning?.companionCount;
 const contacts=planning?.companions.filter(item=>item.contactAvailable).length??0;
 const partyText=party==="SOLO"?"SOLO · HOUSE-LED SURPRISE":party==="PAIR"?`PAIR · ${companionCount??1} COMPANION`:party==="GROUP"?`GROUP · ${companionCount??"?"} COMPANIONS`:"PARTY DETAILS UNAVAILABLE";
 const contactText=party==="SOLO"?"NO COMPANION ON RESERVATION":contacts?`${contacts} COMPANION CONTACT${contacts===1?"":"S"} AVAILABLE`:planning&&(planning.companionCount??0)>0?"COMPANION RECORDED · CONTACT NOT EXPOSED HERE":"VERIFY RESERVATION PARTY IN FRONT DESK";
 return{timing,partyText,contactText};
}

export function DobDetailDialog({detail,loading,error,onClose,onRefresh,refreshDisabled=false,initialUnresolvedOpen=false}:{detail:DobDetailResponse|null;loading:boolean;error:string|null;onClose:()=>void;onRefresh:()=>void;refreshDisabled?:boolean;initialUnresolvedOpen?:boolean}){
 const [unresolvedOpen,setUnresolvedOpen]=useState(initialUnresolvedOpen);
 const unresolvedRef=useRef<HTMLDetailsElement|null>(null);
 useEffect(()=>{if(unresolvedOpen)unresolvedRef.current?.scrollIntoView?.({block:'nearest'})},[unresolvedOpen,detail?.asOf]);
 const missing=detail?.missingGuests??[];
 const expected=detail?.coverage.expectedGuests??0,known=detail?.coverage.dobKnown??0,notCaptured=detail?.coverage.dobUnknown??null,unresolved=detail?.unattributedMissingCount??0;
 const breakdown=validDobUnresolvedBreakdown(detail?.unresolvedReservations,unresolved)?detail!.unresolvedReservations!:null;
 const groups=([{type:'SINGLE',title:'Single-person reservations'},{type:'SHARED',title:'Shared / multiple-person reservations'},{type:'UNKNOWN',title:'Reservation size unknown'}] as const).map(group=>({...group,guests:missing.filter(guest=>readDobReservationContext(guest.reservationContext).type===group.type)}));
 const percent=expected>0?clampPct(known/expected*100):0;
 return createPortal(<div role="presentation" onMouseDown={event=>{if(event.currentTarget===event.target)onClose()}} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(20,20,17,.42)",display:"grid",placeItems:"center",padding:16}}>
  <section role="dialog" aria-modal="true" aria-labelledby="dob-gap-title" style={{width:"min(920px,100%)",maxHeight:"82vh",overflow:"auto",background:"var(--paper,#f6f3ed)",color:"var(--ink,#191915)",border:"1px solid var(--line,#c8c3b9)",borderRadius:18,padding:18,boxShadow:"0 18px 60px rgba(0,0,0,.18)"}}>
   <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:16,borderBottom:"1px solid var(--line,#c8c3b9)",paddingBottom:13}}>
    <div><div style={{font:"8px var(--mono)",letterSpacing:".11em",textTransform:"uppercase",opacity:.6}}>GUEST DATA · CLOUDBEDS · IN HOUSE</div><h2 id="dob-gap-title" style={{fontSize:25,letterSpacing:"-.035em",margin:"5px 0 3px"}}>DOB data gaps</h2><p style={{fontSize:10,margin:0,opacity:.65}}>Current in-house guests only · click-through from the DOB cake</p></div>
    <div><button type="button" onClick={onRefresh} disabled={loading||refreshDisabled}>Refresh DOB details</button><button type="button" onClick={onClose} aria-label="Close DOB data gaps" style={{border:"1px solid var(--line,#c8c3b9)",background:"transparent",borderRadius:999,width:38,height:38,cursor:"pointer",fontSize:18,color:"inherit"}}>×</button></div>
   </div>
   {loading&&<div role="status" style={{padding:"28px 4px",font:"10px var(--mono)",textTransform:"uppercase"}}>{detail?'Refreshing DOB details · last confirmed list remains visible…':'Reading current Cloudbeds guest profiles…'}</div>}
   {error&&<div role="alert" style={{padding:"22px 0",color:"var(--red)",fontSize:11}}>{error}{detail?' Last confirmed details remain below.':''}</div>}
   {detail&&<>
    {detail.governedRequirement&&<div style={{borderLeft:"3px solid var(--orange,#f15d36)",padding:"8px 10px",marginTop:12,fontSize:9,background:"rgba(241,93,54,.06)"}}><b>Governed by DOB capture at check-in v{detail.governedRequirement.standardVersion} · {detail.governedRequirement.auditResult}</b><br/>Front Desk · {detail.governedRequirement.status} · {detail.governedRequirement.missing??'Unknown'} missing{detail.governedRequirement.freshness==='LAST_RECORDED'?' · Last recorded '+(checkedInAt(detail.governedRequirement.asOf??null)||'time unavailable'):''}</div>}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,margin:"14px 0"}}>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>DOBs captured</span><b style={{display:"block",fontSize:22,marginTop:3}}>{known}/{expected}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{percent}% DOB capture rate</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Missing DOBs</span><b style={{display:"block",fontSize:22,marginTop:3}}>{missing.length}</b><small style={{font:"7px var(--mono)",opacity:.55}}>Identified guests without a DOB available in House OS</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Missing guest profiles</span><b style={{display:"block",fontSize:22,marginTop:3}}>{unresolved}</b><button type="button" className={styles.unresolvedLink} aria-expanded={unresolvedOpen} aria-controls="dob-unresolved-reservations" onClick={()=>setUnresolvedOpen(true)}>View {unresolved} unresolved positions</button><small style={{display:"block",font:"7px var(--mono)",opacity:.55}}>DOB status unknown · not missing DOBs</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Check-in attribution</span><b style={{display:"block",fontSize:11,marginTop:7}}>{detail.tracking.status==="ACTIVE"?"ACTIVE":detail.tracking.status.replaceAll("_"," ")}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{detail.tracking.status==="ACTIVE"?"future status changes captured":detail.attributionStatus==='PENDING'?'optional read in progress':'actor tracking unavailable'}</small></div>
    </div>
    {detail.coverage.dobCoverage&&<p style={{fontSize:9}}>Current in-house roster as of {checkedInAt(detail.coverage.dobCoverage.populationAsOf)} · DOB evidence {checkedInAt(detail.coverage.dobCoverage.dobEvidenceAsOf)||'unavailable'}.</p>}
    {Boolean(detail.coverage.dobCoverage?.duplicateGuestPositions)&&<p style={{fontSize:9}}>{detail.coverage.dobCoverage!.duplicateGuestPositions} repeated guest association(s) reconciled by guest ID · {detail.coverage.dobCoverage!.reservationGuestPositions} saved reservation positions · {expected} unique guest positions. Guest records are unchanged.</p>}
    {detail.metadataAsOf&&<p style={{fontSize:9}}>Optional attribution checked at {checkedInAt(detail.metadataAsOf)}.</p>}
    {detail.optionalError&&<p role="status" style={{fontSize:9}}>{detail.optionalError}</p>}
    <p className={styles.gapSummary}><b>Current DOB gap: {notCaptured??'unavailable'} guest positions.</b> {missing.length} named guests without a DOB + {unresolved} unresolved identity positions. {notCaptured!==missing.length+unresolved?'The current coverage total does not reconcile; detail reconciliation is unavailable.':'These are guest counts, not reservation counts.'}</p>
    <details id="dob-unresolved-reservations" ref={unresolvedRef} className={styles.unresolvedDetails} open={unresolvedOpen} onToggle={event=>setUnresolvedOpen(event.currentTarget.open)}>
     <summary>Missing guest profiles · {unresolved} unresolved positions</summary>
     <p>These guest profiles are missing or unmatched in House OS saved evidence, not confirmation that Cloudbeds is missing their DOBs. Reliably matched counts use the same accepted guest records as the coverage figures. An unresolved position can belong to a single-person reservation; it is not automatically a companion.</p>
     {unresolved===0?<p>No unresolved current guest positions.</p>:<>
      <p><b>{breakdown?.attributed??0} attributed to saved reservations + {breakdown?.unattributed??unresolved} not attributable = {unresolved} unresolved positions.</b></p>
      {!breakdown&&<p role="status">Reservation breakdown unavailable. The reason is unknown; all {unresolved} positions remain explicitly unattributed.</p>}
      {breakdown?.reservations.length? <div className={styles.unresolvedScroll} tabIndex={0} aria-label="Reservation breakdown; scroll horizontally for all columns"><table className={styles.unresolvedTable} aria-label="Reservations with unresolved guest positions"><colgroup><col style={{width:'24%'}}/><col style={{width:'12%'}}/><col style={{width:'14%'}}/><col style={{width:'14%'}}/><col style={{width:'36%'}}/></colgroup><thead><tr><th scope="col">Reservation reference / type</th><th scope="col">Expected guests</th><th scope="col">Reliably matched</th><th scope="col">Unresolved</th><th scope="col">Saved identity evidence</th></tr></thead><tbody>{breakdown.reservations.map(row=><tr key={row.reservationID}><th scope="row">{row.reservationID}<span className={styles.reservationType}>{row.expectedGuests===1?'Single · 1 guest':`Shared · ${row.expectedGuests} guests`}</span></th><td>{row.expectedGuests}</td><td>{row.matchedGuests}</td><td>{row.unresolvedGuests}</td><td>{row.explanation}{row.expectedGuests>1&&row.matchedGuests>0&&row.reason==='MISSING_PROFILES'&&<div>Check the additional guest profiles linked to this booking in Cloudbeds. The matched guests are already counted.</div>}</td></tr>)}</tbody></table></div>:null}
      {Boolean(breakdown?.unattributed)&&<p><b>{breakdown!.unattributed} positions not attributable to a reservation. Reservation type and party size unknown.</b> {breakdown!.explanation}</p>}
     </>}
    </details>
    <h3 style={{fontSize:14,margin:'18px 0 6px'}}>Named guests without a DOB available in House OS</h3>
    <p style={{fontSize:12}}>This list is separate from unresolved positions. It describes DOB availability in House OS, not a confirmed missing field in Cloudbeds.</p>
    {!missing.length?<div style={{padding:"28px 0",fontSize:12}}><b>{notCaptured===0&&unresolved===0?'Every current in-house guest has a DOB.':notCaptured===null?'Current DOB coverage is unavailable; unresolved positions remain unknown.':'No identified current guest is missing DOB; unresolved positions remain not captured.'}</b></div>:<div tabIndex={0} aria-label="Named guests without a DOB in House OS" style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:12,overflowX:"auto"}}>
     {groups.map(group=><section key={group.type} className={styles.namedGroup} aria-label={group.title}>
      <h4>{group.title} · {group.guests.length} named guest{group.guests.length===1?'':'s'} · {new Set(group.guests.map(guest=>guest.reservationID)).size} reservation{new Set(group.guests.map(guest=>guest.reservationID)).size===1?'':'s'}</h4>
      {!group.guests.length?<p>No named DOB gaps in this category.</p>:<ul className={styles.namedList}>{group.guests.map(guest=>{const context=readDobReservationContext(guest.reservationContext),audit=guest.checkInAudit,captured=audit.attribution==='CAPTURED_USER'||audit.attribution==='CAPTURED_SYSTEM',historical=audit.attribution==='HISTORY_NOT_CAPTURED';return <li key={`${guest.reservationID}:${guest.guestID||guest.guestName}`} className={styles.namedGuest}>
       <div><b>{guest.guestName}</b><span className={styles.dobMissing}>DOB unavailable in House OS</span></div>
       <div><b>{guest.reservationID}</b><span>{context.type==='UNKNOWN'?'Unknown · party size unknown':`${context.type==='SINGLE'?'Single':'Shared'} · ${context.expectedGuests} guest${context.expectedGuests===1?'':'s'}`}</span><span>{context.matchedGuests??'Unknown'} matched profiles · {context.unresolvedGuests??'Unknown'} unresolved positions</span>{context.type==='UNKNOWN'&&<span>{context.explanation}</span>}</div>
       <div><b>{shortDate(guest.checkIn)} → {shortDate(guest.checkOut)}</b><span>Currently in house</span></div>
       <div><b>{captured?(audit.actorName||'Cloudbeds actor'):historical?'History not captured':detail.attributionStatus==='PENDING'?'Checking optional attribution…':'Attribution unavailable'}</b><span>{captured?(checkedInAt(audit.checkedInAt)||audit.attribution.replaceAll('_',' ')):historical?'Checked in before House OS audit trail':'DOB list does not depend on attribution'}</span></div>
      </li>})}</ul>}
     </section>)}
    </div>}
    <p style={{fontSize:8.5,lineHeight:1.5,opacity:.6,margin:"12px 0 0"}}>Check-in user attribution is recorded from Cloudbeds reservation status-change events. House OS does not guess the responsible user when historical actor data was not captured.</p>
   </>}
  </section>
 </div>,document.body);
}

export function BirthdayCoverageBridge(){
 const pathname=usePathname();
 const [today,setToday]=useState(()=>birthdayCalendarDate(new Date().toISOString()));
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const [data,setData]=useState<GuestIntelligenceResponse|null>(null);
 const [failed,setFailed]=useState(false);
 const [,tick]=useState(0);
 const confirmation=data?.dobSync?.lastConfirmedAt;
 useEffect(()=>{const at=Date.parse(confirmation??'');if(!Number.isFinite(at))return;const delay=at+600001-Date.now();if(delay<=0)return;const timer=setTimeout(()=>tick(n=>n+1),delay);return()=>clearTimeout(timer)},[confirmation]);
 const [detailOpen,setDetailOpen]=useState(false);
 const coverageRef=useRef<GuestDataCoverage|undefined>(undefined);
 const {user,profile,verification}=useAccessSession();
 const detailAllowed=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'GUEST_VIEW');
 const detailScope=JSON.stringify([clientSecurityIdentity(user,profile),today,detailAllowed,pathname]);
 const details=useDobDetails({open:detailOpen&&pathname==='/operations/overview',enabled:detailAllowed,scope:detailScope,date:today,referenceCoverage:coverageRef.current,onDetail:body=>{coverageRef.current=body.coverage;setData(current=>({...current,ok:true,guestDataCoverage:body.coverage}));window.dispatchEvent(new CustomEvent(OVERVIEW_DOB_CONFIRMED,{detail:{identity:clientSecurityIdentity(user,profile),propertyId:body.propertyId,date:body.date,coverage:body.coverage.dobCoverage}}))}});
 const detailRefreshRef=useRef(details.refresh);detailRefreshRef.current=details.refresh;
 useEffect(()=>{setDetailOpen(false)},[detailScope]);
 const detailOpenRef=useRef(false);
 detailOpenRef.current=detailOpen;
 useEffect(()=>{if(pathname!=='/operations/overview')return;const open=()=>setDetailOpen(true);window.addEventListener(OVERVIEW_DOB_DETAILS_OPEN,open);return()=>window.removeEventListener(OVERVIEW_DOB_DETAILS_OPEN,open)},[pathname]);

 // Local date only: expire a retained signal at CDMX midnight without a provider read.
 useEffect(()=>{
  if(pathname!=="/operations/overview")return;
  let timer:ReturnType<typeof setTimeout>;
  const tick=()=>{const now=new Date(),date=birthdayCalendarDate(now.toISOString());setToday(date);timer=setTimeout(tick,Date.parse(`${date}T00:00:00-06:00`)+86400000-now.getTime());};
  tick();
  return()=>clearTimeout(timer);
 },[pathname]);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setTarget(null);setDetailOpen(false);return;}
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setTarget(findBirthdayCell()));};
  locate();
  const observer=new MutationObserver(locate);
  observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();};
 },[pathname]);

 useEffect(()=>{
  setData(null);coverageRef.current=undefined;setFailed(false);
  if(pathname!=="/operations/overview"||!detailAllowed)return;
  let active=true;
  let freshAccepted=false;
  const accept=(body:GuestIntelligenceResponse)=>{const coverage=detailOpenRef.current?coverageRef.current:body.guestDataCoverage?chooseDobCoverage(coverageRef.current,body.guestDataCoverage):coverageRef.current;coverageRef.current=coverage;setData(current=>({...chooseBirthdayProjection(current,body),guestDataCoverage:coverage}));};
  void loadRetainedOverviewGuests<GuestIntelligenceResponse>().then(body=>{if(active&&!freshAccepted)accept(body)}).catch(()=>{});
  const load=()=>loadOverviewGuestIntelligence<GuestIntelligenceResponse>().then(body=>{if(active){freshAccepted=true;accept(body);setFailed(false);}}).catch(()=>{if(active)setFailed(true);});
  load();
  const timer=window.setInterval(load,OVERVIEW_DOB_REFRESH_MS);
  const populationTimer=window.setInterval(()=>{if(detailOpenRef.current){detailRefreshRef.current();return;}void loadRetainedOverviewGuests<GuestIntelligenceResponse>().then(body=>{if(active&&body.guestDataCoverage&&!detailOpenRef.current){const coverage=chooseDobCoverage(coverageRef.current,body.guestDataCoverage);coverageRef.current=coverage;setData(current=>({...chooseBirthdayProjection(current,body),guestDataCoverage:coverage}));}}).catch(()=>{});},OVERVIEW_DOB_POPULATION_REFRESH_MS);
  return()=>{active=false;window.clearInterval(timer);window.clearInterval(populationTimer);};
 },[detailScope]);

 useEffect(()=>{if(!detailOpen)return;const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape")setDetailOpen(false)};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey)},[detailOpen]);

 useEffect(()=>{
  if(!target||target.closest?.('[data-overview-context-authority="CANONICAL_SERVER"]'))return;
  const birthdayValue=target.querySelector<HTMLElement>("b");
  const previous={position:target.style.position,paddingRight:target.style.paddingRight,minHeight:target.style.minHeight,overflow:target.style.overflow,birthdayColor:birthdayValue?.style.color||""};
  target.style.position="relative";
  target.style.paddingRight="128px";
  target.style.minHeight=planningCopy(data)?"132px":"112px";
  target.style.overflow="visible";
  const syncBirthdayTone=()=>{
   const value=target.querySelector<HTMLElement>("b");
   if(value)value.style.color=hasActiveBirthday(value.textContent||"")?"var(--red)":previous.birthdayColor;
  };
  syncBirthdayTone();
  const observer=new MutationObserver(syncBirthdayTone);
  observer.observe(target,{childList:true,subtree:true,characterData:true});
  return()=>{observer.disconnect();target.style.position=previous.position;target.style.paddingRight=previous.paddingRight;target.style.minHeight=previous.minHeight;target.style.overflow=previous.overflow;const value=target.querySelector<HTMLElement>("b");if(value)value.style.color=previous.birthdayColor;};
 },[target,data]);

 if(pathname!=="/operations/overview"||!detailAllowed||!target)return null;
 const coverage=data?.guestDataCoverage?.dobCoverage??data?.guestDataCoverage??null;
 const expected=coverage?.expectedGuests??0;
 const known=coverage?.dobKnown??0;
 const available=coverage?.dobCoverageStatus==="AVAILABLE";
 const fillPercent=available&&expected>0?Math.max(0,Math.min(100,known/expected*100)):0;
 const percent=clampPct(fillPercent);
 const primary=failed&&!coverage?"DOB OFFLINE":!coverage?"CHECKING":!available?"DOB UNAVAILABLE":`${known}/${expected} DOBs`;
 const secondary=!coverage?failed?"Refresh unavailable":"DOB coverage":!available?"Current PMS population unavailable":`${percent}% of in-house guests · ${dobGapSummary(coverage!)}`;
 const title=available?`${known} of ${expected} current in-house guests have a DOB (${percent}%). ${dobGapSummary(coverage!)}. Click for DOB and guest profile gaps.`:"Authoritative current in-house PMS population unavailable. DOB coverage is unavailable.";
 const birthdayEvidence=assessBirthdaySource(data?{...data,date:data.date??''}:null,today,Date.now(),failed);
 const plan=birthdayEvidence.counts.upcoming!==null?planningCopy(data):null;
 const birthdayToday=(birthdayEvidence.counts.today??0)>0&&Boolean(data?.birthdays?.some(guest=>guest.birthdayToday===true&&guest.birthdayInDays===0&&guest.birthdayDate===today&&/^\d{4}-\d{2}-\d{2}$/.test(guest.birthDate??"")));

 return createPortal(<>
  {!target.closest?.('[data-overview-context-authority="CANONICAL_SERVER"]')&&<button type="button" data-houseos-dob-cake="true" title={title} aria-label="Open in-house guests missing date of birth" disabled={!detailAllowed} onClick={()=>setDetailOpen(true)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",width:108,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:0,textAlign:"center",pointerEvents:"auto",cursor:"pointer",color:"var(--ink, #191915)",zIndex:3,border:0,background:"transparent",padding:0,font:"inherit",borderRadius:8}}>
   <CakeCoverage percent={fillPercent} available={available&&expected>0} birthdayToday={birthdayToday}/>
   <strong style={{fontSize:10,lineHeight:1.08,letterSpacing:".035em",fontWeight:650,whiteSpace:"normal"}}>{primary}</strong>
   <DobCoverageRate known={known} expected={expected} available={available}/>
   <span style={{fontSize:8,lineHeight:1.08,letterSpacing:".03em",opacity:.58,whiteSpace:"normal"}}>{secondary}</span>
  </button>}
  {plan&&<div data-houseos-birthday-plan-summary="true" style={{position:"static",marginTop:8,fontFamily:"var(--mono)",textTransform:"uppercase",letterSpacing:".035em"}}>
   <strong style={{display:"block",fontSize:12,lineHeight:1.45,fontWeight:650,color:"var(--ink, #191915)"}}>{plan.timing} · {plan.partyText}</strong>
   <span style={{display:"block",fontSize:12,lineHeight:1.45,color:"var(--muted, #77746b)"}}>{plan.contactText}</span>
  </div>}
  {detailOpen&&detailAllowed&&<DobDetailDialog detail={details.detail} loading={details.loading} error={details.error} refreshDisabled={details.denied} onClose={()=>setDetailOpen(false)} onRefresh={details.refresh}/>}
 </>,target);
}
