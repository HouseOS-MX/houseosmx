"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import styles from "./HouseGuestExperiencePulse.module.css";

type Pulse={
  ok:true;
  hostelworld:null|{rating:number;scale:number;reviewCount:number;asOf:string;sourceStatus:"CURRENT"|"AGING"|"STALE"};
  hostelworldStatus:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE";
  reviews:{connected:boolean;newCount:number|null};
  signals:{active:number;attention:number;strongest:null|{title:string;severity:string;status:string}};
};

export function HouseGuestExperiencePulse(){
  const [pulse,setPulse]=useState<Pulse|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/operations/guest-experience-pulse",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error("pulse");return body as Pulse}).then(data=>{if(active){setPulse(data);setFailed(false)}}).catch(()=>{if(active)setFailed(true)});
    void load();
    const timer=window.setInterval(()=>void load(),60000);
    return()=>{active=false;window.clearInterval(timer)};
  },[]);

  const signalMeta=pulse?.signals.strongest?`${pulse.signals.strongest.severity} · ${pulse.signals.strongest.title}`:pulse?"No active Guest Experience signal":"Reading Signals";
  return <div className={styles.pulse}>
    <div className={styles.head}><span>Guest experience</span><small>reputation state · evidence · signals</small></div>
    <div className={styles.grid}>
      <Link className={`${styles.cell} ${styles.link}`} href="/operations/reputation"><span>Hostelworld</span><b>{pulse?.hostelworld?`${pulse.hostelworld.rating.toFixed(1)} / ${pulse.hostelworld.scale}`:failed||pulse?"—":"…"}</b><small>{pulse?.hostelworld?`${pulse.hostelworld.sourceStatus} · ${pulse.hostelworld.asOf} · ${pulse.hostelworld.reviewCount.toLocaleString()} reviews →`:failed||pulse?"NO SNAPSHOT · reputation unavailable →":"loading reputation state"}</small></Link>
      <div className={styles.cell}><span>New reviews</span><b>{pulse?.reviews.connected?String(pulse.reviews.newCount??0):"—"}</b><small>{pulse?.reviews.connected?"since last review sync":"review feed not connected yet"}</small></div>
      <Link className={`${styles.cell} ${styles.link}`} href="/operations/signals"><span>Guest signals</span><b className={pulse?.signals.attention?styles.watch:""}>{pulse?String(pulse.signals.active):failed?"—":"…"}</b><small>{signalMeta} →</small></Link>
    </div>
  </div>;
}
