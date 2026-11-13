"use client";

import {useEffect,useRef,useState} from 'react';
import {peakDrinkHour,type BarHourlyDrinkMix} from "@/domain/bar-drink-mix";
import styles from './BarHourlyMixChart.module.css';

export function BarHourlyMixChart({rows,complete=false,itemRows,compact=false}: {rows:BarHourlyDrinkMix[];complete?:boolean;itemRows?:number;compact?:boolean}){
  const plot=useRef<HTMLDivElement>(null),[frame,setFrame]=useState({width:720,height:280}),hasRows=rows.length>0;
  useEffect(()=>{
    const element=plot.current;if(!element||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>{if(!entry)return;const width=Math.round(entry.contentRect.width),height=Math.round(entry.contentRect.height);if(width>0&&height>0)setFrame(prior=>prior.width===width&&prior.height===height?prior:{width,height});});
    observer.observe(element);return()=>observer.disconnect();
  },[hasRows]);
  const coverage=<p className="policy" role={complete?undefined:"status"} style={{margin:"0 0 10px"}}><b>{complete?"COMPLETE ITEM / HOURLY COVERAGE":"INCOMPLETE ITEM / HOURLY COVERAGE"}</b>{itemRows!==undefined?` · ${itemRows} source item rows`:""}. {complete?"Empty hours are confirmed zero.":"Observed quantities are partial, not final totals. Missing hours are unavailable, not zero; order totals do not certify item coverage."}</p>;
  if(!rows.length)return <div>{compact?<><p className="policy" role="status">Hourly sales unavailable · {complete?"complete item coverage; no hourly rows":"incomplete item / hourly coverage"}.</p><details><summary>Hourly coverage details</summary>{coverage}<p className="policy">Hourly sold-item data is unavailable for this calendar-day population.</p></details></>:<>{coverage}<p className="policy">Hourly sold-item data is unavailable for this calendar-day population.</p></>}</div>;
  const observedMax=Math.max(0,...rows.flatMap(row=>[row.beer,row.other]));
  const roughStep=Math.max(1,observedMax)/5,magnitude=10**Math.floor(Math.log10(roughStep));
  const step=Math.max(1,([1,2,5,10].find(value=>value>=roughStep/magnitude)??10)*magnitude);
  const maxValue=Math.max(step,Math.ceil(observedMax/step)*step);
  const width=Math.max(160,frame.width),height=frame.height,left=Math.max(42,String(maxValue).length*7+12),right=18,top=20,bottom=40;
  const plotWidth=width-left-right,plotHeight=height-top-bottom;
  const hours=rows.map(row=>Number(row.hour.slice(0,2))),firstHour=Math.min(...hours),lastHour=Math.max(...hours);
  const minHour=complete?0:firstHour,maxHour=complete?23:lastHour,padding=complete?0:8;
  const x=(index:number)=>maxHour===minHour?left+plotWidth/2:left+padding+(hours[index]-minHour)/(maxHour-minHour)*(plotWidth-padding*2);
  const y=(value:number)=>top+plotHeight-(value/maxValue)*plotHeight;
  const observedSegments:number[][]=[];
  rows.forEach((row,index)=>{
    const previous=rows[index-1],segment=observedSegments[observedSegments.length-1];
    if(previous&&Number(row.hour.slice(0,2))===Number(previous.hour.slice(0,2))+1)segment.push(index);
    else observedSegments.push([index]);
  });
  const lineSegments=complete?[rows.map((_,index)=>index)]:observedSegments.filter(segment=>segment.length>1);
  const points=(segment:number[],key:"beer"|"other")=>segment.map(index=>`${x(index)},${y(rows[index][key])}`).join(" ");
  const peak=peakDrinkHour(rows);
  const ticks=Array.from({length:Math.round(maxValue/step)+1},(_,index)=>index*step);
  const labelIndexes=[0];
  for(let index=1;index<rows.length-1;index++)if(x(index)-x(labelIndexes[labelIndexes.length-1])>=52&&x(rows.length-1)-x(index)>=52)labelIndexes.push(index);
  if(rows.length>1)labelIndexes.push(rows.length-1);
  return <div style={{width:"100%",minWidth:0}}>
    {compact?<p className="policy" role={complete?undefined:"status"}>{complete?"COMPLETE ITEM / HOURLY COVERAGE":"INCOMPLETE ITEM / HOURLY COVERAGE"}{itemRows!==undefined?` · ${itemRows} source item rows`:""}</p>:coverage}
    <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:8}}>
      <div style={{display:"flex",gap:14,alignItems:"center",font:"8px var(--mono)",textTransform:"uppercase"}}>
        <span style={{display:"inline-flex",gap:6,alignItems:"center"}}><i style={{width:18,borderTop:"2px solid var(--green)"}}/>Beer</span>
        <span style={{display:"inline-flex",gap:6,alignItems:"center"}}><i style={{width:18,borderTop:"2px solid var(--ink)"}}/>Everything else</span>
      </div>
      <b style={{font:"9px var(--mono)"}}>{peak?`${complete?"PEAK":"OBSERVED PEAK"} ${peak.hour} · ${peak.beer+peak.other} ITEMS`:"PEAK —"}</b>
    </div>
    {!complete&&<p className="policy" style={{margin:"0 0 4px"}}>Observed hours · {rows[0].hour}–{rows[rows.length-1].hour}. Hours outside this window remain unavailable.</p>}
    <div ref={plot} className={styles.plot}>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Hourly active Parrot sold-item quantities: beer compared with everything else">
      {ticks.map(value=>{const gy=y(value);return <g key={value}><line x1={left} x2={width-right} y1={gy} y2={gy} stroke="var(--line)" strokeWidth="1"/><text x={left-8} y={gy+3} textAnchor="end" fill="var(--muted)" fontSize="10" fontFamily="var(--mono)">{value}</text></g>})}
      {lineSegments.map(segment=><g key={rows[segment[0]].hour}><polyline points={points(segment,"other")} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
      <polyline points={points(segment,"beer")} fill="none" stroke="var(--green)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/></g>)}
      {rows.map((row,index)=><g key={row.hour}>
        <circle cx={x(index)} cy={y(row.other)} r="3" fill="var(--paper2)" stroke="var(--ink)" strokeWidth="1.5"/>
        <circle cx={x(index)} cy={y(row.beer)} r="3" fill="var(--paper2)" stroke="var(--green)" strokeWidth="1.5"/>
        {labelIndexes.includes(index)&&<text x={x(index)} y={height-14} textAnchor="middle" fill="var(--muted)" fontSize="10" fontFamily="var(--mono)">{row.hour}</text>}
      </g>)}
    </svg>
    </div>
    {compact?<details><summary>Hourly coverage details</summary>{coverage}<p className="policy" style={{margin:"4px 0 0"}}>America/Mexico_City calendar days · 00:00–23:59, not the 07:00 House operating day or an event window. Active item quantities from finished orders, grouped by item creation hour. Everything else means all sold items not classified as beer, including other drinks, food and unclassified products; it is not an alcohol-only total. Beer uses inventory categories and conservative beer-name matches.</p></details>:<p className="policy" style={{margin:"4px 0 0"}}>America/Mexico_City calendar days · 00:00–23:59, not the 07:00 House operating day or an event window. Active item quantities from finished orders, grouped by item creation hour. Everything else means all sold items not classified as beer, including other drinks, food and unclassified products; it is not an alcohol-only total. Beer uses inventory categories and conservative beer-name matches.</p>}
  </div>;
}
