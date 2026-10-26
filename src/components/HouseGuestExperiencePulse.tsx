"use client";

import Link from "next/link";
import {useAccessSession} from "@/components/AccessGate";
import type {GuestReputationPulse,GuestSignalsPulse} from "@/domain/guest-experience-pulse";
import type {OverviewSourceAttempt} from "@/domain/overview-source-result";
import {OVERVIEW_OPERATIONAL_REFRESH_MS,useOverviewSource} from "@/lib/use-overview-source";
import styles from "./HouseGuestExperiencePulse.module.css";

const classifyReputation=(value:GuestReputationPulse,at:string):OverviewSourceAttempt<GuestReputationPulse>=>value.hostelworldReadState==="UNAVAILABLE"
  ?{outcome:"FAILED",at,error:"Reputation source unavailable."}:{outcome:"SUCCESS",at,value};
const classifySignals=(value:GuestSignalsPulse,at:string):OverviewSourceAttempt<GuestSignalsPulse>=>value.signals.sourceStatus==="UNAVAILABLE"
  ?{outcome:"FAILED",at,error:"Guest Signals source unavailable."}:{outcome:"SUCCESS",at,value};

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
  const detail=!signalUnavailable&&signal?.strongest&&'standardLabel' in signal.strongest?signal.strongest:null;
  const signalMeta=signalUnavailable?"Canonical Guest Experience signals unavailable":signal?.strongest?`${signal.strongest.severity} · ${signal.strongest.title}`:signal?"No active Three-S Guest Experience signals recorded":"Reading Signals";
  const comparison=reputation.value?.reviewCountChange;
  const countAvailable=comparison?.state==="AVAILABLE";
  const countLabel=countAvailable?`${comparison.net>0?"+":""}${comparison.net} net`:reputationPending?"…":noSnapshot||comparison?.state==="NO_BASELINE"?"UNKNOWN":"SOURCE UNAVAILABLE";
  const countMeta=countAvailable?`${comparison.fromDate} → ${comparison.toDate} · ${reputation.state==="LAST_CONFIRMED"?"LAST CONFIRMED · refresh unavailable":snapshot?.sourceStatus??"UNAVAILABLE"}`:reputationPending?"Loading aggregate snapshots":comparison?.state==="NO_BASELINE"?"No earlier confirmed snapshot for comparison":"Two confirmed snapshots unavailable";
  return <div className={styles.pulse} data-guest-experience-pulse="true">
    <div className={styles.head}><span>Guest experience</span><small>reputation state · evidence · signals</small></div>
    <div className={styles.grid}>
      <Link className={`${styles.cell} ${styles.link}`} href="/operations/reputation"><span>Hostelworld</span><b className={!snapshot?styles.sourceState:undefined}>{snapshot?`${new Intl.NumberFormat("en-US",{minimumFractionDigits:1,maximumFractionDigits:2}).format(snapshot.rating)} / ${snapshot.scale}`:reputationPending?"…":noSnapshot?"NO SNAPSHOT":"SOURCE UNAVAILABLE"}</b><small>{snapshot?`${reputation.state==="LAST_CONFIRMED"?"LAST CONFIRMED · ":""}${snapshot.sourceStatus} · ${snapshot.asOf} · ${snapshot.reviewCount.toLocaleString()} reviews →`:reputationPending?"Loading reputation state":noSnapshot?"NO SNAPSHOT · reputation unavailable →":"Canonical reputation read unavailable →"}</small></Link>
      <Link className={`${styles.cell} ${styles.link}`} href="/operations/reputation"><span>Review count change</span><b className={countAvailable?undefined:styles.sourceState}>{countLabel}</b><small>{countMeta} →</small><small>Aggregate counts only. Individual review text is not connected; additions and removals are not identified.</small></Link>
      <Link className={`${styles.cell} ${styles.link}`} href="/operations/signals"><span>Recorded guest signals</span><b className={signalUnavailable?styles.sourceState:signal?.attention?styles.watch:undefined}>{signalPending?"…":signalUnavailable?"SOURCE UNAVAILABLE":signal?.active===null||signal?.active===undefined?"SOURCE UNAVAILABLE":String(signal.active)}</b>{detail?<><small>{detail.severity}</small><small className={styles.signalTitle}>{detail.title}</small><small>{detail.status}{detail.standardLabel?` · ${detail.standardLabel}`:''} →</small></>:<small className={styles.signalTitle}>{signalMeta} →</small>}<small>This is not a complaint count. Zero recorded signals does not mean zero complaints.</small></Link>
    </div>
  </div>;
}
