"use client";

import Link from "next/link";
import {useAccessSession} from "@/components/AccessGate";
import type {GuestReputationPulse,GuestSignalsPulse,GuestSignalSummary} from "@/domain/guest-experience-pulse";
import type {OverviewSourceAttempt} from "@/domain/overview-source-result";
import {OVERVIEW_OPERATIONAL_REFRESH_MS,useOverviewSource} from "@/lib/use-overview-source";
import styles from "./HouseGuestExperiencePulse.module.css";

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
function shortDate(value:string){const date=calendarDate(value);return date?`${monthName.format(date).toUpperCase()} ${date.getUTCDate()}`:value;}
function shortRange(from:string,to:string){
  const start=calendarDate(from),end=calendarDate(to);
  if(!start||!end)return `${from} → ${to}`;
  if(start.getUTCFullYear()!==end.getUTCFullYear())return `${shortDate(from)}, ${start.getUTCFullYear()}–${shortDate(to)}, ${end.getUTCFullYear()}`;
  return from.slice(0,7)===to.slice(0,7)?`${shortDate(from)}–${end.getUTCDate()}`:`${shortDate(from)}–${shortDate(to)}`;
}

export function HouseGuestExperiencePulse(){
  const {user,profile}=useAccessSession();
  // Partition in-flight reads and reset retained values when identity/access changes.
  // This is cache isolation only; the API remains the authority for disclosure.
  const scope=JSON.stringify([user.id,user.role,profile?.permissions,profile?.properties]);
  return <GuestExperiencePulse key={scope} scope={scope}/>;
}

function GuestExperiencePulse({scope}:{scope:string}){
  const reputation=useOverviewSource<GuestReputationPulse>({key:"overview-guest-reputation",url:"/api/operations/guest-experience-pulse?section=hostelworld",refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,classify:classifyReputation});
  const signals=useOverviewSource<GuestSignalsPulse>({key:`overview-guest-signals:${scope}`,url:"/api/operations/guest-experience-pulse?section=signals",refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,classify:classifySignals});
  const snapshot=reputation.value?.hostelworld;
  const noSnapshot=reputation.state==="CURRENT"&&reputation.value?.hostelworldReadState==="NO_SNAPSHOT";
  const reputationPending=!reputation.latestAttempt;
  const signalPending=!signals.latestAttempt;
  const signalUnavailable=signals.state!=="CURRENT"&&!signalPending;
  const signal=signals.value?.signals;
  const items:GuestSignalSummary[]=signalUnavailable?[]:signal?.items??(signal?.strongest?[signal.strongest]:[]);
  const signalSupport=signalUnavailable?"Canonical Guest Experience signals unavailable":signal?.strongest?.title??(signal?"No active Three-S Guest Experience signals recorded":"Reading Signals");
  const comparison=reputation.value?.reviewCountChange;
  const countAvailable=comparison?.state==="AVAILABLE";
  const countLabel=countAvailable?`${comparison.net>0?"+":""}${comparison.net}`:reputationPending?"…":noSnapshot||comparison?.state==="NO_BASELINE"?"UNKNOWN":"SOURCE UNAVAILABLE";
  const countMeta=countAvailable?`${shortRange(comparison.fromDate,comparison.toDate)}${reputation.state==="LAST_CONFIRMED"?" · LAST CONFIRMED · refresh unavailable":""}`:reputationPending?"Loading aggregate snapshots":comparison?.state==="NO_BASELINE"?"No earlier confirmed snapshot for comparison":"Two confirmed snapshots unavailable";
  return <div className={styles.pulse} data-guest-experience-pulse="true">
    <div className={styles.head}><span>Guest experience</span><small>reputation state · evidence · signals</small></div>
    <div className={styles.grid}>
      <Link className={styles.cell} href="/operations/reputation" data-guest-kpi="hostelworld">
        <span className={styles.label}>Hostelworld</span>
        <b className={`${styles.value} ${!snapshot?styles.sourceState:""}`}>{snapshot?`${new Intl.NumberFormat("en-US",{minimumFractionDigits:1,maximumFractionDigits:2}).format(snapshot.rating)} / ${snapshot.scale}`:reputationPending?"…":noSnapshot?"NO SNAPSHOT":"SOURCE UNAVAILABLE"}</b>
        <span className={styles.support}>{snapshot?`${snapshot.reviewCount.toLocaleString()} reviews`:reputationPending?"Loading reputation state":noSnapshot?"Reputation unavailable":"Canonical reputation read unavailable"}</span>
        <small className={styles.meta}>{snapshot?<>{reputation.state==="LAST_CONFIRMED"?"LAST CONFIRMED · ":""}{snapshot.sourceStatus} · <time dateTime={snapshot.asOf} title={snapshot.asOf} aria-label={snapshot.asOf}>{shortDate(snapshot.asOf)}</time> →</>:noSnapshot?"NO SNAPSHOT":reputationPending?"Reading source":"SOURCE UNAVAILABLE"}</small>
      </Link>
      <Link className={styles.cell} href="/operations/reputation" aria-label={`Review change ${countLabel}${countAvailable?` net reviews, ${comparison.fromDate} to ${comparison.toDate}, ${reputation.state==="LAST_CONFIRMED"?"LAST CONFIRMED, refresh unavailable":snapshot?.sourceStatus??"UNAVAILABLE"}`:`. ${countMeta}`}`} data-guest-kpi="reviews">
        <span className={styles.label}>Review change</span>
        <b className={`${styles.value} ${countAvailable?"":styles.sourceState}`}>{countLabel}</b>
        <span className={styles.support}>Net reviews</span>
        <small className={styles.meta} title={countAvailable?`${comparison.fromDate} → ${comparison.toDate} · ${snapshot?.sourceStatus??"UNAVAILABLE"}`:undefined}>{countMeta} →</small>
      </Link>
    </div>
      <div className={styles.signalSection} data-guest-kpi="signals">
        <Link className={styles.signalHeading} href="/operations/signals">
        <span className={styles.label}>Guest signals</span>
        <b className={`${styles.value} ${signalUnavailable?styles.sourceState:""}`}>{signalPending?"…":signalUnavailable?"SOURCE UNAVAILABLE":signal?.active===null||signal?.active===undefined?"SOURCE UNAVAILABLE":String(signal.active)}</b>
        {!signalPending&&!signalUnavailable&&signal?.active!==null&&signal?.active!==undefined&&<span className={styles.support}>active {signal.active===1?"signal":"signals"}</span>}
        </Link>
        {items.length>0?<ul className={styles.signalList}>{items.map((item,index)=>{
          const content=<span className={styles.signalContent}><strong className={styles.signalTitle}>{item.category??item.standardLabel??"Guest signal"}</strong><span className={styles.support}>{item.description??item.title}</span><small className={styles.meta}>{item.severity} · {item.status}{item.responsibleFunction?` · ${item.responsibleFunction}`:""}{item.standardLabel?` · ${item.standardLabel}`:""}</small></span>;
          return <li key={item.href??index}>{item.href?<Link className={styles.signalItem} href={item.href} title={item.title}>{content}<span className={styles.signalArrow} aria-hidden="true">→</span></Link>:<div className={styles.signalItem}>{content}</div>}</li>;
        })}</ul>:<><span className={styles.support}>{signalSupport}</span><small className={styles.meta}>{signalPending?"Reading source":signalUnavailable?"SOURCE UNAVAILABLE":"CURRENT"}</small></>}
      </div>
  </div>;
}
