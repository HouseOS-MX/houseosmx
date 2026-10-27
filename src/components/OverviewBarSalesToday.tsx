"use client";

import {useEffect,useState} from "react";
import {useAccessSession} from "@/components/AccessGate";
import {overviewFinancialAccess} from '@/domain/overview-financial-access';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {mexicoServiceDate} from "@/domain/wave2";
import type {OverviewSourceAttempt} from "@/domain/overview-source-result";
import {useOverviewSource} from "@/lib/use-overview-source";
import type {ParrotTodaySnapshot} from "@/server/parrot";
import type {OverviewFinancialPulse} from "@/domain/overview-financial-pulse";
import type {OverviewSourceResult} from "@/domain/overview-source-result";
import {assessLiveBarKpi,type KpiAssessment} from "@/domain/overview-kpi-performance";
import {OverviewKpiStatus,kpiStatusStyles} from "@/components/OverviewKpiStatus";
import styles from "@/app/operations/overview/overview.module.css";

// Match the Bar dashboard's daily feed and presentation; do not derive sales from weekly facts.
const REFRESH_MS=30_000;
const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const time=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"});

function validate(value:unknown):ParrotTodaySnapshot{
 const row=value as ParrotTodaySnapshot|null;
 if(!row||row.ok!==true||row.source!=="parrot"||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!Number.isFinite(Date.parse(row.asOf))||!["LIVE","STALE"].includes(row.freshness)||typeof row.summary?.revenue!=="number"||!Number.isFinite(row.summary.revenue))throw new Error("Parrot daily sales unavailable.");
 return row;
}
function classify(value:ParrotTodaySnapshot,at:string):OverviewSourceAttempt<ParrotTodaySnapshot>{
 if(value.date!==mexicoServiceDate(new Date(at)))return{outcome:"FAILED",at,error:"Today's Parrot sales have not been confirmed."};
 return value.freshness==="STALE"?{outcome:"PARTIAL",at,value,confirmedAt:value.asOf,error:value.warning||"Parrot refresh unavailable."}:{outcome:"SUCCESS",at,value};
}
function Tile({value,meta,assessment}:{value:string;meta:string;assessment?:KpiAssessment}){
 const result=assessment??assessLiveBarKpi(null,mexicoServiceDate(),"UNAVAILABLE",undefined);
 return <div className={`${styles.metric} ${kpiStatusStyles.metric}`} data-kpi-status={result.status} aria-label="Bar sales today"><span className={styles.metricLabel}>Bar sales today</span><b className={styles.metricValue}>{value}</b><small className={styles.metricMeta}>{meta}</small><OverviewKpiStatus assessment={result}/></div>;
}
function AuthorizedBarSales({userId,paceSource,accessScope}:{userId:string;accessScope:string;paceSource?:OverviewSourceResult<OverviewFinancialPulse>}){
 const [today,setToday]=useState(()=>mexicoServiceDate());
 useEffect(()=>{
  // The existing Parrot daily endpoint uses Mexico City midnight (-06:00), not the PMS date.
  const checkDate=()=>setToday(mexicoServiceDate());
  const timer=window.setTimeout(checkDate,Math.max(1,Date.parse(`${today}T00:00:00-06:00`)+86_400_000-Date.now()));
  window.addEventListener("focus",checkDate);
  return()=>{window.clearTimeout(timer);window.removeEventListener("focus",checkDate)};
 },[today]);
 const source=useOverviewSource<ParrotTodaySnapshot>({key:`overview-parrot-today:${userId}:${today}`,url:"/api/integrations/parrot/today",refreshMs:REFRESH_MS,validate,classify,accessScope});
 if(source.error==="Permission required: BAR_VIEW."||source.error==="Authentication required.")return <Tile value="—" meta="Bar access required · BAR_VIEW"/>;
 const snapshot=source.value?.date===today?source.value:null;
 if(!snapshot)return <Tile value="—" meta={source.lastAttemptAt?"Unavailable · today's Parrot sales not confirmed":"Connecting to Parrot · today's net sales"}/>;
 const live=source.state==="CURRENT"&&snapshot.freshness==="LIVE";
 return <Tile assessment={assessLiveBarKpi(snapshot,today,source.state,paceSource)} value={money.format(snapshot.summary.revenue)} meta={`${live?"LIVE":"STALE · last confirmed"} · Parrot net sales · ${snapshot.date} · ${time.format(new Date(snapshot.asOf))} CDMX${snapshot.coverage?.truncated?" · source coverage incomplete":""}`}/>;
}
export function OverviewBarSalesToday({paceSource}:{paceSource?:OverviewSourceResult<OverviewFinancialPulse>}={}){
 const {profile,user}=useAccessSession();
 // Overview access does not imply BAR_VIEW. Never fetch or retain this amount for an ineligible reader.
 if(!overviewFinancialAccess(profile).liveBar)return <Tile value="—" meta="Bar access required · BAR_VIEW"/>;
 return <AuthorizedBarSales key={clientSecurityIdentity(user,profile)} accessScope={clientSecurityIdentity(user,profile)} userId={user.id} paceSource={paceSource}/>;
}
