"use client";

import Link from "next/link";
import type {GuestReputationPulse,GuestSignalsPulse} from "@/domain/guest-experience-pulse";
import type {OverviewSourceAttempt} from "@/domain/overview-source-result";
import {OVERVIEW_OPERATIONAL_REFRESH_MS,useOverviewSource} from "@/lib/use-overview-source";
import styles from "./HouseGuestExperiencePulse.module.css";

const classifyReputation=(value:GuestReputationPulse,at:string):OverviewSourceAttempt<GuestReputationPulse>=>value.hostelworldReadState==="UNAVAILABLE"
  ?{outcome:"FAILED",at,error:"Reputation source unavailable."}:{outcome:"SUCCESS",at,value};
const classifySignals=(value:GuestSignalsPulse,at:string):OverviewSourceAttempt<GuestSignalsPulse>=>value.signals.sourceStatus==="UNAVAILABLE"
  ?{outcome:"FAILED",at,error:"Guest Signals source unavailable."}:{outcome:"SUCCESS",at,value};

export function HouseGuestExperiencePulse(){
  const reputation=useOverviewSource<GuestReputationPulse>({key:"overview-guest-reputation",url:"/api/operations/guest-experience-pulse?section=hostelworld",refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,classify:classifyReputation});
  const signals=useOverviewSource<GuestSignalsPulse>({key:"overview-guest-signals",url:"/api/operations/guest-experience-pulse?section=signals",refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,classify:classifySignals});
  const snapshot=reputation.value?.hostelworld;
  const noSnapshot=reputation.state==="CURRENT"&&reputation.value?.hostelworldReadState==="NO_SNAPSHOT";
  const reputationPending=!reputation.latestAttempt;
  const signalPending=!signals.latestAttempt;
  const signalUnavailable=signals.state!=="CURRENT"&&!signalPending;
  const signal=signals.value?.signals;
  const signalMeta=signalUnavailable?"Canonical Guest Experience signals unavailable":signal?.strongest?`${signal.strongest.severity} · ${signal.strongest.title}`:signal?"No active Guest Experience signal":"Reading Signals";
  return <div className={styles.pulse} data-guest-experience-pulse="true">
    <div className={styles.head}><span>Guest experience</span><small>reputation state · evidence · signals</small></div>
    <div className={styles.grid}>
      <Link className={`${styles.cell} ${styles.link}`} href="/operations/reputation"><span>Hostelworld</span><b className={!snapshot?styles.sourceState:undefined}>{snapshot?`${snapshot.rating.toFixed(1)} / ${snapshot.scale}`:reputationPending?"…":noSnapshot?"NO SNAPSHOT":"SOURCE UNAVAILABLE"}</b><small>{snapshot?`${reputation.state==="LAST_CONFIRMED"?"LAST CONFIRMED · ":""}${snapshot.sourceStatus} · ${snapshot.asOf} · ${snapshot.reviewCount.toLocaleString()} reviews →`:reputationPending?"Loading reputation state":noSnapshot?"NO SNAPSHOT · reputation unavailable →":"Canonical reputation read unavailable →"}</small></Link>
      <div className={styles.cell}><span>New reviews</span><b className={styles.sourceState}>NOT CONNECTED</b><small>review feed integration not connected</small></div>
      <Link className={`${styles.cell} ${styles.link}`} href="/operations/signals"><span>Guest signals</span><b className={signalUnavailable?styles.sourceState:signal?.attention?styles.watch:undefined}>{signalPending?"…":signalUnavailable?"SOURCE UNAVAILABLE":signal?.active===null||signal?.active===undefined?"SOURCE UNAVAILABLE":String(signal.active)}</b><small>{signalMeta} →</small></Link>
    </div>
  </div>;
}
