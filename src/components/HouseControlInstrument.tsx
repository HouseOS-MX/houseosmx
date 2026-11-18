"use client";

import {useEffect,useRef,useState} from "react";
import {measureHouseControl,type HouseControlInput} from "@/domain/house-control";
import {controlWaveGeometry} from "./house-control-wave";
import type {StaffSourceState} from "@/domain/staff-overview";
import styles from "./HouseControlInstrument.module.css";
import {presentHouseControls} from './house-condition-presentation';

type Props=HouseControlInput&{
  tone:"CLEAR"|"WATCH"|"CRITICAL"|"INCOMPLETE";
  signalCount:number;
  sourceState?:StaffSourceState;
};
const ringTone=(tone:Props["tone"])=>tone==="CRITICAL"?styles.ringCritical:tone==="WATCH"?styles.ringWatch:tone==="CLEAR"?styles.ringClear:styles.ringUnknown;

export function HouseControlInstrument(props:Props){
  const [paused,setPaused]=useState(false),[reduced,setReduced]=useState(false),[width,setWidth]=useState(520);
  const viewport=useRef<HTMLDivElement>(null),trace=useRef<SVGPathElement>(null),elapsed=useRef(0);
  const measurement=measureHouseControl(props),geometry=controlWaveGeometry(width,0);
  const scoreText=measurement.score===null?"--":String(measurement.score);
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
    paint();if(paused||reduced||typeof document==='undefined')return;
    let timer:ReturnType<typeof setTimeout>,last=performance.now();
    const tick=()=>{const now=performance.now();if(!document.hidden)elapsed.current+=Math.min(64,now-last);last=now;paint();timer=setTimeout(tick,1000/30)};
    timer=setTimeout(tick,1000/30);return()=>clearTimeout(timer);
  },[width,paused,reduced]);
  return <div ref={viewport} className={`${styles.instrument} ${ringTone(props.tone)}`} data-control-instrument data-wave-paused={paused||reduced} aria-label={`House controls ${scoreText}${measurement.score===null?"":" percent"}. Control subset.`}>
    <svg className={styles.scope} viewBox={`0 0 ${width} ${geometry.height}`} aria-hidden="true">
      <circle className={styles.ringTrack} cx={geometry.cx} cy={geometry.cy} r={geometry.radius}/>
      <circle className={styles.ring} cx={geometry.cx} cy={geometry.cy} r={geometry.radius} pathLength="100" strokeDasharray={`${measurement.score??0} 100`} transform={`rotate(-90 ${geometry.cx} ${geometry.cy})`}/>
      <text className={styles.score} x={geometry.cx} y={geometry.cy+3}>{scoreText}{measurement.score===null?'':'%'}</text>
      <text className={styles.scoreUnit} x={geometry.cx} y={geometry.cy+19}><tspan x={geometry.cx}>OPERATIONAL</tspan><tspan x={geometry.cx} dy="11">CONTROLS</tspan></text>
      <path ref={trace} className={styles.trace} d={geometry.path} data-control-wave/>
    </svg>
    <div className={styles.readout}><span>{measurement.score===null?"Controls unavailable":`${measurement.satisfied}/${measurement.total} controls clear`} · {(props.sourceState??"INCOMPLETE").replaceAll("_"," ")}</span><button className={styles.pause} type="button" aria-pressed={paused} disabled={reduced} onClick={()=>setPaused(value=>!value)}>{reduced?'Reduced motion':paused?'Play wave':'Pause wave'}</button></div>
  </div>;
}

/** The same permitted control facts, disclosed without another source read. */
export function HouseControlDetails(props:Props){
 const measurement=presentHouseControls(props);
 return <div data-house-control-facts>
  <p>{props.signalCount} recorded operating signals · not a health score. This control subset is not the overall House condition.</p>
  <p>{measurement.satisfied}/{measurement.total} controls clear · control state {props.tone}.</p>
  <p>Equal weights: clear = 1 point, watch = ½, failed = 0. {measurement.score===null?'Score unavailable.':`${measurement.checks.reduce((sum,check)=>sum+check.points,0)}/${measurement.total} points = ${measurement.score}%.`} Revenue is not included.</p>
  <p>Recorded blocks, items needing attention and unconfirmed evidence can coexist. Missing evidence does not prove that staff failed. The original scoring and critical warning rules are unchanged.</p>
  <ul>{measurement.checks.map(check=><li key={check.id}><b>{check.label}: {check.meaning}</b> · {check.detail} <small>Score: {check.points}/1 ({check.level.toLowerCase()}).</small></li>)}</ul>
  {(props.commissioningHistoryBeds??0)>0&&<p data-commissioning-history>Commissioning history · {props.commissioningHistoryBeds} units with retired commissioning flags. Excluded from today's operational-control score and current alerts. This does not verify a bed, Cleaning work or READY capacity. Original records remain in Guest Care → History.</p>}
  {props.event.recorded===0&&<p>Event preflight is not recorded in this control subset and is not scored.</p>}
  {props.turnover.total===0&&<p>No turnover items are included in this control subset.</p>}
 </div>;
}
