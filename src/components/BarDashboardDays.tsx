'use client';
import {useEffect,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {currentBarGuestYield,type BarGuestYield} from '@/domain/bar-guest-yield';
import {BarAlcoholDayView} from './BarAlcoholProfitPanel';
import {barDashboardDates,type BarDashboardDayResult} from '@/domain/bar-dashboard-day';

type Pair={today:BarDashboardDayResult;yesterday:BarDashboardDayResult;guestYield?:BarGuestYield;identity:string};
function validDay(value:BarDashboardDayResult|undefined,date:string){
 return Boolean(value&&value.date===date&&(value.ok===false?typeof value.error==='string':value.coverage&&typeof value.coverage.itemsComplete==='boolean'&&typeof value.coverage.hourlyComplete==='boolean'&&Array.isArray(value.sourceDays)&&value.sourceDays.every(day=>day.date===date)&&value.sourceDays.length===1&&value.sourceDays[0].asOf===value.asOf&&Number.isFinite(Date.parse(value.asOf))&&value.summary&&value.sales&&Array.isArray(value.hourlyMix)));
}
export function BarDashboardDays(){
 const {user,profile,verification}=useAccessSession();
 const identity=verification==='AUTHENTICATED'&&user&&profile?clientSecurityIdentity(user,profile):null;
 const [dates,setDates]=useState(()=>barDashboardDates()),[pair,setPair]=useState<Pair|null>(null),[error,setError]=useState<string|null>(null),[loading,setLoading]=useState(true);
 useEffect(()=>{
  if(!identity){setPair(null);setLoading(false);return;}
  let cancelled=false,version=0;
  const load=async()=>{
   const request=++version,expected=barDashboardDates();
   setDates(prior=>prior.today===expected.today?prior:expected);
   try{
    const response=await fetch(`/api/reports/bar-alcohol?date=${expected.today}&view=dashboard`,{cache:'no-store'}),body=await response.json();
    if(!response.ok||body?.ok!==true)throw new Error(body?.error||'Saved Bar data unavailable.');
    if(body.date!==expected.today||!validDay(body.today,expected.today)||!validDay(body.yesterday,expected.yesterday))throw new Error('Saved Bar date or coverage metadata is unavailable.');
    if(!cancelled&&request===version){setPair({today:body.today,yesterday:body.yesterday,guestYield:body.guestYield,identity:identity??''});setError(null)}
   }catch(reason){if(!cancelled&&request===version){setPair(null);setError(reason instanceof Error?reason.message:'Saved Bar data unavailable.')}}
   finally{if(!cancelled&&request===version)setLoading(false)}
  };
  void load();
  // Replaces the existing panel's timer; neither day adds its own polling loop.
  const timer=window.setInterval(()=>void load(),30_000);
  return()=>{cancelled=true;version++;window.clearInterval(timer)};
 },[identity]);
 return <>{(['today','yesterday'] as const).map(key=>{
  const date=dates[key],result=pair?.identity===identity?pair[key]:undefined,current=result?.date===date?result:null;
  return <section className="card" key={key} aria-label={`${key==='today'?'Today':'Yesterday'} Bar · ${date}`}><BarAlcoholDayView heading={`${key==='today'?'Today':'Yesterday'} · ${date} · bar sales + beer / alcohol profit`} data={current?.ok?current:null} loading={loading||(!current&&!error)} error={error||(current?.ok===false?current.error:null)} showHourly showGuestYield={key==='yesterday'} guestYield={identity?currentBarGuestYield(pair?.identity===identity?pair.guestYield:undefined,Date.now(),Boolean(error)):undefined}/></section>;
 })}</>;
}
