'use client';
import {useEffect,useState} from 'react';
import {barGuestDate,currentBarGuestYield,type BarGuestYield} from '@/domain/bar-guest-yield';
import styles from './BarGuestYield.module.css';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'MXN',minimumFractionDigits:2,maximumFractionDigits:2});
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
export function BarYesterdayGuestYield({metric}:{metric:BarGuestYield|undefined}){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{
  const update=()=>setNow(Date.now()),current=Date.now();
  const midnight=Date.parse(`${barGuestDate(current)}T00:00:00-06:00`)+86_400_000;
  const timer=setTimeout(update,Math.max(1,midnight-current));
  const target=globalThis.document;
  window.addEventListener?.('focus',update);window.addEventListener?.('pageshow',update);target?.addEventListener?.('visibilitychange',update);
  return()=>{clearTimeout(timer);window.removeEventListener?.('focus',update);window.removeEventListener?.('pageshow',update);target?.removeEventListener?.('visibilitychange',update)};
 },[now]);
 const current=currentBarGuestYield(metric,now);
 return <div className={`report-kpi ${styles.row}`} data-bar-guest-yield={current.date}><b>{current.value===null?'Unavailable':money.format(current.value)}</b><span>Bar sales per guest · yesterday</span><small>{current.value===null?current.reason:<>Guest count from saved DOB report: {current.guestCount} · MXN per guest{current.populationAsOf&&<> · as of <time dateTime={current.populationAsOf}>{clock.format(new Date(current.populationAsOf))} CDMX</time></>}</>}</small></div>;
}
