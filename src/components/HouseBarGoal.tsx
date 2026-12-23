"use client";
import {useEffect,useState} from 'react';
import {mexicoServiceDate} from '@/domain/wave2';
import styles from './HouseControlInstrument.module.css';

type Goal={date:string;asOf:string;percent:number;pace:'STALE'|'ON_PACE'|'BEHIND'|'UNKNOWN'};
const minute=60_000;
const confirmedAt=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'});

// Check freshness on receipt. Other dashboard updates must not age or replace this page's reading.
async function readGoal(signal:AbortSignal):Promise<Goal|null>{
 const response=await fetch('/api/operations/house-bar-goal',{cache:'no-store',signal});
 if(!response.ok)return null;
 const goal=await response.json();
 if(goal?.ok!==true||goal.date!==mexicoServiceDate()||!Number.isFinite(goal.percent)||goal.percent<0)return null;
 const age=Date.now()-Date.parse(goal.asOf);
 if(!Number.isFinite(age)||age>15*minute)return null;
 return {...goal,pace:age>5*minute?'STALE':goal.pace};
}

export function HouseBarGoal(){
 const [goal,setGoal]=useState<Goal|null>();
 useEffect(()=>{
  if(typeof document==='undefined')return;
  const controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(minute)]);
  void readGoal(signal).catch(()=>null).then(value=>{
   if(!controller.signal.aborted)setGoal(value);
  });
  return ()=>controller.abort();
 },[]);
 const pace=goal?.pace;
 const percent=goal?.percent??null;
 const label=goal===undefined?'Loading Bar goal':percent===null?'Bar goal unavailable':`Bar · ${percent.toFixed(1)}% of goal${pace==='STALE'?' · stale':''}`;
 const stamp=goal?`As of ${confirmedAt.format(new Date(goal.asOf))} Mexico City`:undefined;
 return <div className={styles.goal} data-house-bar-goal title={stamp}>
  <span>{label}</span>
  <div className={styles.track} role="progressbar" aria-label="Bar sales toward goal"
   aria-valuenow={percent===null?undefined:Math.min(100,percent)}
   aria-valuetext={label+(percent===null||pace==='STALE'?'':pace==='ON_PACE'?' · on pace':pace==='BEHIND'?' · behind pace':' · pace not established')+(stamp?' · '+stamp:'')}>
   {percent!==null&&<div data-pace={pace} style={{width:`${Math.min(100,percent)}%`}}/>}
  </div>
 </div>;
}
