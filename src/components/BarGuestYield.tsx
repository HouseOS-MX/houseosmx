'use client';
import {useEffect,useState} from 'react';
import {barGuestDate,currentBarGuestYield,type BarGuestYield} from '@/domain/bar-guest-yield';
import styles from './BarGuestYield.module.css';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'MXN',minimumFractionDigits:2,maximumFractionDigits:2});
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
 return <div className={`report-kpi ${styles.row}`} data-bar-guest-yield={current.date}><b>{current.value===null?'Unavailable':money.format(current.value)}</b><span>net Bar sales per unique hostel guest · yesterday</span><small>{current.value===null?current.reason:`${current.uniqueGuests} unique hostel guests · MXN per guest`}</small></div>;
}
