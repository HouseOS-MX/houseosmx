'use client';
import {useEffect,useState} from 'react';
import {operatingWeek} from '@/domain/operating-week';
import {barGuestDate,currentBarGuestYield,type BarGuestYield} from '@/domain/bar-guest-yield';
import styles from './BarGuestYield.module.css';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'MXN',minimumFractionDigits:2,maximumFractionDigits:2});
const clock=(value:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value));
export function useCurrentBarGuestYield(value:BarGuestYield|undefined,failed:boolean,authorized:boolean){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>setNow(Date.now()),[value]);
 useEffect(()=>{
  const update=()=>setNow(Date.now());
  const current=Date.now(),date=barGuestDate(current),midnight=Date.parse(`${date}T00:00:00-06:00`)+86_400_000;
  const next=Math.min(midnight,...[value?.validUntil,value?.population.validUntil].map(v=>Date.parse(v??'')+1).filter(at=>Number.isFinite(at)&&at>current));
  const timer=setTimeout(update,Math.max(1,next-current));
  const documentTarget=globalThis.document;
  window.addEventListener?.('focus',update);window.addEventListener?.('pageshow',update);documentTarget?.addEventListener?.('visibilitychange',update);
  return()=>{clearTimeout(timer);window.removeEventListener?.('focus',update);window.removeEventListener?.('pageshow',update);documentTarget?.removeEventListener?.('visibilitychange',update)};
 },[value,now]);
 return currentBarGuestYield(authorized?value:undefined,now,failed);
}
function Count({metric}:{metric:BarGuestYield}){
 return <small>{metric.population.count!==null?`${metric.population.count} guests in house`:metric.population.state==='RESTRICTED'?'Guest count restricted':'Current guest count unavailable'}{metric.population.asOf?` · as of ${clock(metric.population.asOf)} CDMX`:''}</small>;
}
export function BarGuestYieldRow({date,metric}:{date:string;metric:BarGuestYield}){
 const current=date===metric.date;
 return <div className={styles.row} data-bar-guest-yield={date}><span>Bar revenue per in-house guest</span><b>{current&&metric.value!==null?money.format(metric.value):'Unavailable'}</b>{current?<><Count metric={metric}/><small>{metric.value!==null?'Provisional · net sales so far':metric.reason}</small></>:<small>Historical guest-count basis not approved</small>}</div>;
}
export function BarGuestYieldComparison({metric}:{metric:BarGuestYield}){
 const week=operatingWeek(metric.date);
 return <section className={`card ${styles.card}`} aria-label="Bar revenue per in-house guest"><div className="cardhead"><h3>Bar revenue per in-house guest</h3><span>CURRENT IN-HOUSE POPULATION</span></div><div className={styles.comparison}>
  <div data-guest-yield-period="today"><span>Today · {metric.date}</span><b>{metric.value===null?'Unavailable':money.format(metric.value)}</b><small>MXN per current in-house guest · {metric.value===null?metric.reason:'LIVE / provisional'}</small><Count metric={metric}/>{metric.salesAsOf&&<small>Net sales as of {clock(metric.salesAsOf)} CDMX</small>}</div>
  <div data-guest-yield-period="week"><span>This week · to date</span><b>Unavailable</b><small>{week.monday} → {metric.date}</small><small>Net sales ÷ guest-days</small></div>
  <div data-guest-yield-period="month"><span>This month · to date</span><b>Unavailable</b><small>{metric.date.slice(0,7)}-01 → {metric.date}</small><small>Net sales ÷ guest-days</small></div>
 </div><p className="policy">Week/month values await a matching historical guest-count basis; 07:00 checkpoint counts are not substituted. Today uses current occupancy, not everyone who stayed during the day.</p><p className="policy">A revenue-yield indicator, not measured individual spend. Net Bar sales include outside patrons.</p></section>;
}
