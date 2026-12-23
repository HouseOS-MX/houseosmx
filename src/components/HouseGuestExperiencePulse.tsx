"use client";

import {guestCards} from '@/domain/guest-signal-memory';
import Link from "next/link";
import {useFrontDeskStartup} from '@/lib/front-desk-startup';
import {createContext,useContext,useId,useState,type ReactNode} from "react";
import {useAccessSession} from "@/components/AccessGate";
import type {GuestReputationPulse,GuestSignalsPulse,GuestSignalSummary} from "@/domain/guest-experience-pulse";
import type {OverviewSourceAttempt,OverviewSourceResult} from "@/domain/overview-source-result";
import {OVERVIEW_OPERATIONAL_REFRESH_MS,useOverviewSource} from "@/lib/use-overview-source";
import styles from "./HouseGuestExperiencePulse.module.css";
import type {StaffOverview,StaffSection} from '@/domain/staff-overview';
import {applyOverviewSourceAttempt,emptyOverviewSource} from '@/domain/overview-source-result';
import {GuestSignalsUrgency} from './GuestSignalsUrgency';
import urgencyStyles from './GuestSignalsUrgency.module.css';
import {SourceFeedback} from './LoadingFeedback';

const classifyReputation=(value:GuestReputationPulse,at:string):OverviewSourceAttempt<GuestReputationPulse>=>value.hostelworldReadState==="UNAVAILABLE"
  ?{outcome:"FAILED",at,error:"Reputation source unavailable."}:{outcome:"SUCCESS",at,value};
const classifySignals=(value:GuestSignalsPulse,at:string):OverviewSourceAttempt<GuestSignalsPulse>=>value.signals.sourceStatus==="UNAVAILABLE"
  ?{outcome:"FAILED",at,error:"Guest Signals source unavailable."}:{outcome:"SUCCESS",at,value};

const monthName=new Intl.DateTimeFormat("en-US",{month:"short",timeZone:"UTC"});
function calendarDate(value:string){
  const parts=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if(!parts)return null;
  const date=new Date(Date.UTC(Number(parts[1]),Number(parts[2])-1,Number(parts[3])));
  return date.toISOString().slice(0,10)===value?date:null;
}
function shortDate(value:string){const date=calendarDate(value);return date?`${monthName.format(date)} ${date.getUTCDate()}`:value;}
function shortRange(from:string,to:string){
  const start=calendarDate(from),end=calendarDate(to);
  if(!start||!end)return `${from} → ${to}`;
  if(start.getUTCFullYear()!==end.getUTCFullYear())return `${shortDate(from)}, ${start.getUTCFullYear()}–${shortDate(to)}, ${end.getUTCFullYear()}`;
  return from.slice(0,7)===to.slice(0,7)?`${shortDate(from)}–${end.getUTCDate()}`:`${shortDate(from)}–${shortDate(to)}`;
}

type GuestExperienceSources={reputation:OverviewSourceResult<GuestReputationPulse>;signals:OverviewSourceResult<GuestSignalsPulse>};
const GuestExperienceContext=createContext<GuestExperienceSources|null>(null);
/** Render the same cards from the Staff server allowlist, without mounting Owner readers. */
export function HouseGuestExperienceSnapshotProvider({section,children}:{section?:StaffSection<StaffOverview['experience']['data']>;children:ReactNode}){
 const value=section?.data,reputation=value?.reputation;
 function source<T>(data:T|null):OverviewSourceResult<T>{const at=section?.asOf||new Date().toISOString(),empty=emptyOverviewSource<T>();if(!data)return applyOverviewSourceAttempt(empty,{outcome:'FAILED',at,error:'Canonical source unavailable.'});const confirmed=applyOverviewSourceAttempt(empty,{outcome:'SUCCESS',at,value:data});return section?.state==='LAST_CONFIRMED'?applyOverviewSourceAttempt(confirmed,{outcome:'FAILED',at,error:'Latest confirmation unavailable.'}):confirmed;}
 const rep:GuestReputationPulse|null=reputation?{ok:true,hostelworld:reputation.hostelworld,hostelworldStatus:reputation.hostelworld?.sourceStatus||'UNAVAILABLE',hostelworldReadState:reputation.hostelworld?'AVAILABLE':'NO_SNAPSHOT',reviewCountChange:reputation.reviewCountChange}:null;
 const signals:GuestSignalsPulse|null=value?.signals?{ok:true,signals:value.signals}:null;
 return <GuestExperienceContext.Provider value={{reputation:source(rep),signals:source(signals)}}>{children}</GuestExperienceContext.Provider>;
}
function useGuestExperience(){
  const sources=useContext(GuestExperienceContext);
  if(!sources)throw new Error("Guest Experience surfaces require their shared source provider.");
  return sources;
}

export function HouseGuestExperienceProvider({children}:{children:ReactNode}){
  const {user,profile}=useAccessSession();
  // Partition in-flight reads and reset retained values when identity/access changes.
  // This is cache isolation only; the API remains the authority for disclosure.
  const scope=JSON.stringify([user.id,user.role,profile?.permissions,profile?.properties]);
  return <GuestExperienceSources scope={scope}>{children}</GuestExperienceSources>;
}

function GuestExperienceSources({scope,children}:{scope:string;children:ReactNode}){
  const {waiting}=useFrontDeskStartup();
  const reputation=useOverviewSource<GuestReputationPulse>({deferred:waiting,key:`overview-guest-reputation:${scope}`,url:"/api/operations/guest-experience-pulse?section=hostelworld",refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,classify:classifyReputation});
  const signals=useOverviewSource<GuestSignalsPulse>({deferred:waiting,key:`overview-guest-signals:${scope}`,url:"/api/operations/guest-experience-pulse?section=signals",refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,classify:classifySignals});
  return <GuestExperienceContext.Provider value={{reputation,signals}}>{children}</GuestExperienceContext.Provider>;
}

export function HouseGuestExperiencePulse(){
  const {reputation}=useGuestExperience();
  const snapshot=reputation.value?.hostelworld;
  const noSnapshot=reputation.state==="CURRENT"&&reputation.value?.hostelworldReadState==="NO_SNAPSHOT";
  const reputationPending=!reputation.latestAttempt;
  const comparison=reputation.value?.reviewCountChange;
  const countAvailable=comparison?.state==="AVAILABLE";
  const countLabel=countAvailable?`${comparison.net>0?"+":""}${comparison.net}`:reputationPending?"…":noSnapshot||comparison?.state==="NO_BASELINE"?"UNKNOWN":"SOURCE UNAVAILABLE";
  const countMeta=countAvailable?`${shortRange(comparison.fromDate,comparison.toDate)}${reputation.state==="LAST_CONFIRMED"?" · LAST CONFIRMED · refresh unavailable":""}`:reputationPending?"Loading aggregate snapshots":comparison?.state==="NO_BASELINE"?"No earlier confirmed snapshot for comparison":"Two confirmed snapshots unavailable";
  return <div className={styles.pulse} data-guest-experience-pulse="true" aria-busy={reputationPending||undefined}>
    <div className={styles.head}><span>Guest experience</span></div>
    <Link className={styles.reputationLink} href="/operations/reputation">
      <span className={styles.ratingLine} data-guest-kpi="hostelworld">
        <span className={styles.label}>Hostelworld</span>
        <b className={`${styles.value} ${!snapshot?styles.sourceState:""}`}>{snapshot?`${new Intl.NumberFormat("en-US",{minimumFractionDigits:1,maximumFractionDigits:2}).format(snapshot.rating)} / ${snapshot.scale}`:reputationPending?"…":noSnapshot?"NO SNAPSHOT":"SOURCE UNAVAILABLE"}</b>
        <span className={styles.support}>{snapshot?`${snapshot.reviewCount.toLocaleString()} reviews`:reputationPending?"Loading reputation state":noSnapshot?"Reputation unavailable":"Canonical reputation read unavailable"}</span>
        {(!snapshot||snapshot.sourceStatus!=="CURRENT"||reputation.state==="LAST_CONFIRMED")&&<small className={styles.meta}>{snapshot?<>{reputation.state==="LAST_CONFIRMED"?"LAST CONFIRMED · ":""}{snapshot.sourceStatus} · <time dateTime={snapshot.asOf} title={snapshot.asOf} aria-label={snapshot.asOf}>{shortDate(snapshot.asOf)}</time></>:noSnapshot?"NO SNAPSHOT":reputationPending?"Reading source":"SOURCE UNAVAILABLE"}</small>}
      </span>
      <span role="group" className={styles.reviewLine} aria-label={`Review change ${countLabel}${countAvailable?` net reviews, ${comparison.fromDate} to ${comparison.toDate}, ${reputation.state==="LAST_CONFIRMED"?"LAST CONFIRMED, refresh unavailable":snapshot?.sourceStatus??"UNAVAILABLE"}`:`. ${countMeta}`}`} data-guest-kpi="reviews">
        {!countAvailable&&<span className={styles.label}>Review change</span>}
        <b className={`${styles.value} ${styles.reviewValue} ${countAvailable?"":styles.sourceState}`}>{countLabel}</b>
        {countAvailable&&<span className={styles.support}>{Math.abs(comparison.net)===1?"review":"reviews"}</span>}
        <small className={styles.meta} title={countAvailable?`${comparison.fromDate} → ${comparison.toDate} · ${snapshot?.sourceStatus??"UNAVAILABLE"}`:undefined}>{countMeta}</small>
      </span>
    </Link>
    <SourceFeedback source={reputation} label="Guest experience"/>
  </div>;
}

export function HouseGuestSignals(){
  const {signals}=useGuestExperience();
  const [expanded,setExpanded]=useState(false),listId=useId();
  const signalPending=!signals.latestAttempt;
  const signalUnavailable=signals.value===null&&!signalPending;
  const signal=signals.value?.signals;
  const countsKnown=Number.isSafeInteger(signal?.active)&&Number(signal?.active)>=0&&Number.isSafeInteger(signal?.attention)&&Number(signal?.attention)>=0&&Number(signal?.attention)<=Number(signal?.active);
  const current=signals.state==='CURRENT'&&!signalPending&&!signalUnavailable;
  const tone=!current||!countsKnown?'unknown':signal!.attention!>0?'attention':signal!.active!>0?'watch':'empty';
  const items:GuestSignalSummary[]=signalUnavailable?[]:signal?.items??(signal?.strongest?[signal.strongest]:[]);
  const cards=guestCards(items);
  const complete=countsKnown&&signal?.active===items.length;
  const grouped=complete&&cards.length<items.length;
  const count=grouped?cards.length:signal?.active;
  const attention=grouped?cards.filter(card=>['ATTENTION','CRITICAL'].includes(card.strongest.severity)).length:signal?.attention;
  const due=cards.filter(card=>card.due).length;
  const visibleItems=expanded?cards:cards.slice(0,4);
  const signalSupport=signalUnavailable?"Canonical Guest Experience signals unavailable":signal?.strongest?.title??(signal?.active===0?"No active Three-S Guest Experience signals recorded":signal?"Open Signal details unavailable; review the saved source.":"Reading Signals");
      return <div className={urgencyStyles.group}>
        <GuestSignalsUrgency count={count} attention={attention} items={items} current={current}/>
        <section className={`card ${styles.signalSection} ${tone==='attention'?'':styles.signalNeutral}`} data-guest-kpi="signals" data-signals-state={tone} aria-label="Guest signals" aria-busy={signalPending||undefined}>
        <div className={styles.signalOverview}>
        <Link className={styles.signalHeading} href="/operations/signals">
        <span className={styles.label}>Guest signals</span>
        <b className={`${styles.value} ${signalUnavailable?styles.sourceState:""}`}>{signalPending?"…":signalUnavailable?"SOURCE UNAVAILABLE":signal?.active===null||signal?.active===undefined?"SOURCE UNAVAILABLE":String(count)}</b>
        {!signalPending&&!signalUnavailable&&signal?.active!==null&&signal?.active!==undefined&&<span className={styles.support}>{grouped?(count===1?"open issue · ":"open issues · ")+items.length+" records":"active "+(signal.active===1?"signal":"signals")}</span>}
        </Link>
        <div className={styles.signalAssessment}>
          {!current||!countsKnown?<><strong>{signalPending?'Checking signals':current?'Attention unknown':signal?'LAST CONFIRMED':'SOURCE UNAVAILABLE'}</strong><span>{signal?'Current attention is not established.':'No confirmed attention count.'}</span></>:
           attention!>0?<strong>{attention} {attention===1?"needs":"need"} attention</strong>:
           signal!.active!>0?<strong>Monitoring</strong>:<><strong>No open guest signals</strong><span>In the saved Guest Experience source, this is not an all-clear for the house.</span></>}
          {current&&complete&&due>0&&<strong>{due} due for review</strong>}
        </div>
        {cards.length>4&&<button type="button" className={`btn ${styles.signalToggle}`} aria-expanded={expanded} aria-controls={listId} onClick={()=>setExpanded(value=>!value)}>{expanded?'Show fewer':`View all (${cards.length})`}</button>}
        <details className={styles.signalSource}><summary>Signal scope &amp; source</summary>{current&&countsKnown&&signal!.active!>0&&<p>{attention} ATTENTION / CRITICAL · {count!-attention!} WATCH / INFO</p>}<p>Three-S · Guest Experience · ACTIVE and WATCHING records only. Each issue counts once at its highest open severity. ATTENTION and CRITICAL determine the attention count. Review is due when any open manual record goes 30 days without an update.</p>{signals.lastConfirmedAt&&<p>Saved view checked <time dateTime={signals.lastConfirmedAt}>{signals.lastConfirmedAt}</time>. This is the read confirmation, not a new incident observation.</p>}<p>Record evidence, investigation and next required action remain in each authorized Signal detail. Other domains and the separate guest inbox are not included in this count.</p></details>
        </div>
        {items.length>0?<ul id={listId} className={styles.signalList}>{visibleItems.map(({latest:item,strongest,rows,due},index)=>{
          const groupedIssue=rows.length>1;
          const category=item.category??item.standardLabel;
          const name=groupedIssue||category===item.title?item.title:item.description??item.title;
          const detail=category===name?item.description:category;
          const content=<span className={styles.signalContent}>
            <strong className={styles.signalTitle}>{name}{item.href&&<span className={styles.signalArrow} aria-hidden="true"> →</span>}</strong>
            <small className={styles.meta}>{strongest.severity} · {groupedIssue?"OPEN":strongest.status}{due&&<strong> · Review due</strong>}{strongest.responsibleFunction&&` · ${strongest.responsibleFunction}`}</small>
          </span>;
          return <li key={item.id??item.href??index}>
            {item.href?<Link className={styles.signalItem} href={item.href} title={item.title}>{content}</Link>:<div className={styles.signalItem}>{content}</div>}
            {(groupedIssue||detail&&detail!==name)&&<details className={styles.signalRecords}>
              <summary aria-label={`Details for ${name}${groupedIssue?`, ${rows.length} records`:""}`}>{groupedIssue?`${rows.length} records`:"Details"}</summary>
              {detail&&detail!==name&&<p>{detail}{item.standardLabel&&item.standardLabel!==category&&item.standardLabel!==detail&&` · ${item.standardLabel}`}</p>}
              {groupedIssue&&<p>Latest · {item.severity} · {item.status}{item.reviewDue?" · Review due":""}</p>}
              {rows.slice(1).map(row=><p key={row.id??row.href}>{row.href?<Link href={row.href}>{row.title} →</Link>:row.title} · {row.severity} · {row.status}{row.reviewDue?" · Review due":""}</p>)}
            </details>}
          </li>;
        })}</ul>:<div className={styles.signalEmpty}><span className={styles.support}>{signalSupport}</span><small className={styles.meta}>{signalPending?"Reading source":signalUnavailable?"SOURCE UNAVAILABLE":signals.state}</small></div>}
        <SourceFeedback source={signals} label="Guest signals"/>
      </section></div>;
}
