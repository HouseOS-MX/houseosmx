"use client";

import {useState,type CSSProperties} from "react";
import {measureHouseControl,type HouseControlInput} from "@/domain/house-control";
import styles from "./HouseControlInstrument.module.css";

type Props=HouseControlInput&{
  tone:"CLEAR"|"WATCH"|"CRITICAL"|"INCOMPLETE";
  signalCount:number;
};

const ringTone=(tone:Props["tone"])=>tone==="CRITICAL"?styles.ringCritical:tone==="WATCH"?styles.ringWatch:tone==="CLEAR"?styles.ringClear:styles.ringUnknown;
const pulseTone=(tone:Props["tone"],signalCount:number)=>tone==="CRITICAL"?styles.pulseHigh:tone==="INCOMPLETE"?styles.pulseUnavailable:tone==="WATCH"?(signalCount<=2?styles.pulseActive:styles.pulseElevated):styles.pulseQuiet;

export function HouseControlInstrument(props:Props){
  const [paused,setPaused]=useState(false);
  const measurement=measureHouseControl(props);
  const scoreText=measurement.score===null?"--":String(measurement.score);
  const title=measurement.checks.map(check=>`${check.label}: ${check.level} · ${check.detail}`).join("\n");
  return <div className={styles.instrument} title={title} aria-label={`House controls ${scoreText}${measurement.score===null?"":" percent"}. ${props.signalCount} recorded operating signals. This control subset is not the overall House condition.`}>
    <div className={`${styles.ring} ${ringTone(props.tone)}`} style={{"--score":`${measurement.score??0}%`} as CSSProperties}>
      <div className={styles.ringCore}><b className={styles.score}>{scoreText}</b><span className={styles.scoreUnit}>control</span></div>
    </div>
    <div className={styles.readout}>
      <span className={styles.tone}>HOUSE CONTROLS · {props.tone}</span>
      <span className={styles.meta}>{measurement.satisfied}/{measurement.total} controls clear</span>
      <div className={styles.pulseRow}>
        <div className={styles.pulseViewport} aria-hidden="true"><div className={`${styles.pulseTrack} ${pulseTone(props.tone,props.signalCount)} ${paused?styles.pulsePaused:""}`}>
          <svg viewBox="0 0 66 13" preserveAspectRatio="none"><polyline points="0,7 12,7 18,7 22,3 26,11 30,1 34,9 38,7 50,7 66,7"/></svg>
          <svg viewBox="0 0 66 13" preserveAspectRatio="none"><polyline points="0,7 12,7 18,7 22,3 26,11 30,1 34,9 38,7 50,7 66,7"/></svg>
        </div></div>
        <span className={styles.signalCount}>{props.signalCount} recorded signal{props.signalCount===1?"":"s"} · not a health score</span>
        <button className={styles.pause} type="button" aria-pressed={paused} onClick={()=>setPaused(value=>!value)}>{paused?"Play":"Pause"} wave</button>
      </div>
    </div>
  </div>;
}

