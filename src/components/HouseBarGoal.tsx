"use client";
import {useEffect,useState} from 'react';
import {pollVisibleJson} from '@/lib/poll-visible-source';
import {mexicoServiceDate} from '@/domain/wave2';
import styles from './HouseControlInstrument.module.css';

type Goal={date:string;asOf:string;percent:number;pace:'STALE'|'ON_PACE'|'BEHIND'|'UNKNOWN'};
const minute=60_000;

export function HouseBarGoal(){
 const [goal,setGoal]=useState<Goal|null>();
 useEffect(()=>{
  if(typeof document==='undefined')return;
  return pollVisibleJson<Goal>('/api/operations/house-bar-goal',minute,'Bar goal unavailable',
   value=>setGoal(value),error=>{if(error)setGoal(null)});
 },[]);
 const age=goal?Date.now()-Date.parse(goal.asOf):Infinity;
 const valid=goal&&goal.date===mexicoServiceDate()&&age<=15*minute&&Number.isFinite(goal.percent)&&goal.percent>=0;
 const pace=valid&&age<=5*minute?goal.pace:'STALE';
 const percent=valid?goal.percent:null;
 const label=goal===undefined?'Loading Bar goal':percent===null?'Bar goal unavailable':`Bar · ${percent.toFixed(1)}% of goal${pace==='STALE'?' · stale':''}`;
 return <div className={styles.goal} data-house-bar-goal>
  <span>{label}</span>
  <div className={styles.track} role="progressbar" aria-label="Today's Bar sales toward goal"
   aria-valuenow={percent===null?undefined:Math.min(100,percent)}
   aria-valuetext={label+(percent===null||pace==='STALE'?'':pace==='ON_PACE'?' · on pace':pace==='BEHIND'?' · behind pace':' · pace not established')}>
   {percent!==null&&<div data-pace={pace} style={{width:`${Math.min(100,percent)}%`}}/>}
  </div>
 </div>;
}
