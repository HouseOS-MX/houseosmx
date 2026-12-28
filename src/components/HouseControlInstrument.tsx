"use client";

import {useEffect,useRef,useState,type ReactNode} from "react";
import dynamic from 'next/dynamic';
import {useHouseDayScore} from '@/lib/use-house-day-score';
import {measureHouseControl,type HouseControlInput} from "@/domain/house-control";
import {controlWaveGeometry} from "./house-control-wave";
import type {StaffSourceState} from "@/domain/staff-overview";
import styles from "./HouseControlInstrument.module.css";
import {presentHouseControls} from './house-condition-presentation';

const DayDetails=dynamic(()=>import('./HouseScoreDetails').then(m=>m.HouseScoreDetails),{
  ssr:false,loading:({error})=>error?<p role="alert">Score details unavailable. Reload the page to retry.</p>:<p role="status">Opening score details…</p>
});
type Props=HouseControlInput&{
  scoreIdentity?:string|null;
  tone:"CLEAR"|"WATCH"|"CRITICAL"|"INCOMPLETE";
  signalCount:number;
  sourceState?:StaffSourceState;
  confirmedAt?:string|null;
  historical?:{score:number;asOf:string}|null;
  coverageUnconfirmed?:boolean;
  goal?:ReactNode;
};
export function houseControlScoreClass(score:number|null){
  if(score===null)return styles.ringUnknown;
  if(score>=90)return styles.ringClear;
  if(score>=80)return styles.ringWatch;
  return styles.ringCritical;
}

export function HouseControlInstrument(props:Props){
  const [reduced,setReduced]=useState(false),[width,setWidth]=useState(520);
  const viewport=useRef<HTMLDivElement>(null),trace=useRef<SVGPathElement>(null),elapsed=useRef(0);
  const measurement=measureHouseControl(props),geometry=controlWaveGeometry(width,0);
  // A perfect subset cannot certify the house when a required source is missing.
  const unconfirmed=props.coverageUnconfirmed??(props.tone==='INCOMPLETE'||(props.sourceState!==undefined&&props.sourceState!=='CURRENT'));
  const day=useHouseDayScore(props.scoreIdentity);
  const dialog=useRef<HTMLDialogElement>(null),[open,setOpen]=useState(false);
  const past=day?null:props.historical;
  const score=day?(day.score?.percent??null):past?.score??measurement.score;
  // The card validates the original timestamp and expires the snapshot. Never date a reading from render time.
  const stamp=past?.asOf??props.confirmedAt;
  const checkedAt=!day&&(past||unconfirmed)&&score!==null&&stamp
    ? new Date(stamp).toLocaleTimeString('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'})
    : null;
  const count=`${measurement.satisfied}/${measurement.total}`;
  const scoreText=score===null?"--":String(score);
  const indicator=past?styles.ringUnknown:houseControlScoreClass(score);
  const scoreState=day?.score?.partial?'PARTIAL':day?.busy?'UPDATING':score===null?'UNAVAILABLE':'DETAILS';
  const scoreLabel='House score '+(score===null?'unavailable':score+'%')+(day?.score?.partial?' · partial':'');
  const evidence=props.sourceState??"INCOMPLETE";
  useEffect(()=>{
    if(typeof window==='undefined')return;
    const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if(!media)return;
    const update=()=>setReduced(media.matches);update();media.addEventListener('change',update);
    return()=>media.removeEventListener('change',update);
  },[]);
  useEffect(()=>{
    if(!viewport.current||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>setWidth(Math.max(200,Math.round(entry.contentRect.width))));
    observer.observe(viewport.current);return()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const paint=()=>trace.current?.setAttribute('d',controlWaveGeometry(width,elapsed.current).path);
    paint();if(reduced||typeof document==='undefined')return;
    let timer:ReturnType<typeof setTimeout>,last=performance.now();
    const tick=()=>{const now=performance.now();if(!document.hidden)elapsed.current+=Math.min(64,now-last);last=now;paint();timer=setTimeout(tick,1000/30)};
    timer=setTimeout(tick,1000/30);return()=>clearTimeout(timer);
  },[width,reduced]);
  return <div ref={viewport} className={`${styles.instrument} ${indicator}`} data-control-instrument data-wave-paused={reduced} aria-label={day?undefined:past?`House controls stale · ${scoreText} percent at ${checkedAt} Mexico City. Current controls unconfirmed.`:checkedAt?`House controls ${scoreText} percent as of ${checkedAt} Mexico City. Current coverage unconfirmed.`:`House controls ${scoreText}${score===null?"":" percent"}. Control subset.`}>
    <svg className={styles.scope} viewBox={`0 0 ${width} ${geometry.height}`} aria-hidden="true">
      <circle className={styles.ringTrack} cx={geometry.cx} cy={geometry.cy} r={geometry.radius}/>
      <circle className={styles.ring} cx={geometry.cx} cy={geometry.cy} r={geometry.radius} pathLength="100" strokeDasharray={`${score??0} 100`} transform={`rotate(-90 ${geometry.cx} ${geometry.cy})`}/>
      <text className={styles.score} x={geometry.cx} y={geometry.cy+3}>{scoreText}{score===null?'':'%'}</text>
      <text className={styles.scoreUnit} x={geometry.cx} y={geometry.cy+19}><tspan x={geometry.cx}>{day?'HOUSE SCORE':past?'STALE':checkedAt?'AS OF':'OPERATIONAL'}</tspan><tspan x={geometry.cx} dy="11">{day?scoreState:checkedAt??'CONTROLS'}</tspan></text>
      <path ref={trace} className={styles.trace} d={geometry.path} data-control-wave/>
    </svg>
    {day&&<>
      <button type="button" className={styles.scoreButton} style={{width:geometry.cx*2,top:geometry.cy-geometry.cx}}
       aria-haspopup="dialog" aria-label={scoreLabel+' · View points lost'} onClick={()=>{setOpen(true);dialog.current?.showModal()}}/>
      <dialog className={styles.scoreDialog} ref={dialog} aria-label="House score details" onClose={()=>setOpen(false)}
       onClick={event=>{if(event.target===event.currentTarget)event.currentTarget.close()}}>
       <div className={styles.sheet}>
        <button type="button" className={styles.close} aria-label="Close House score details" onClick={()=>dialog.current?.close()}>×</button>
        {open&&<DayDetails {...day}/>}
       </div>
      </dialog>
    </>}
    {props.goal?<div className={styles.goalSlot} style={{left:`${100*(geometry.cx+geometry.radius+8)/width}%`}}>{props.goal}</div>:null}
    <div className={styles.readout}>{!day&&<>{checkedAt&&<span className={styles.srOnly}>OPERATIONAL CONTROLS</span>}<span className={props.goal?styles.srOnly:undefined}>{past?`STALE · ${checkedAt} CDMX`:score===null?"Controls unavailable":`${count} controls clear`} · {evidence.replaceAll("_"," ")}</span></>}</div>
  </div>;
}

/** The same permitted control facts, disclosed without another source read. */
export function HouseControlDetails(props:Props){
 const measurement=presentHouseControls(props);
 const score=measurement.score;
 return <div data-house-control-facts>
  <p>{props.signalCount} recorded operating signals · not a health score. This control subset is not the overall House condition.</p>
  <p>{measurement.satisfied}/{measurement.total} controls clear · control state {props.tone}.</p>
  <p>Equal weights: clear = 1 point, watch = ½, failed = 0. {score===null?'Score unavailable.':`${measurement.checks.reduce((sum,check)=>sum+check.points,0)}/${measurement.total} points = ${score}%.`} Revenue is not included.</p>
  <p>Recorded blocks, items needing attention and unconfirmed evidence can coexist. Missing evidence does not prove that staff failed. Assignment blocks are shown for inventory control and carry no score deduction.</p>
  <ul>{measurement.checks.map(check=><li key={check.id}><b>{check.label}: {check.meaning}</b> · {check.detail} <small>Score: {check.points}/1 ({check.level.toLowerCase()}).</small></li>)}</ul>
  {(props.commissioningHistoryBeds??0)>0&&<p data-commissioning-history>Commissioning history · {props.commissioningHistoryBeds} units with retired commissioning flags. Excluded from today's operational-control score and current alerts. This does not verify a bed, Cleaning work or READY capacity. Original records remain in Guest Care → History.</p>}
  {props.event.recorded===0&&<p>Event preflight is not recorded in this control subset and is not scored.</p>}
  {props.turnover.total===0&&<p>No turnover items are included in this control subset.</p>}
 </div>;
}
