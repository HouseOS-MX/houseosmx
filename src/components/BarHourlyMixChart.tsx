"use client";

import {peakDrinkHour,type BarHourlyDrinkMix} from "@/domain/bar-drink-mix";

export function BarHourlyMixChart({rows,complete=false,itemRows,compact=false}: {rows:BarHourlyDrinkMix[];complete?:boolean;itemRows?:number;compact?:boolean}){
  const coverage=<p className="policy" role={complete?undefined:"status"} style={{margin:"0 0 10px"}}><b>{complete?"COMPLETE ITEM / HOURLY COVERAGE":"INCOMPLETE ITEM / HOURLY COVERAGE"}</b>{itemRows!==undefined?` · ${itemRows} source item rows`:""}. {complete?"Empty hours are confirmed zero.":"Observed quantities are partial, not final totals. Missing hours are unavailable, not zero; order totals do not certify item coverage."}</p>;
  if(!rows.length)return <div>{compact?<><p className="policy" role="status">Hourly sales unavailable · {complete?"complete item coverage; no hourly rows":"incomplete item / hourly coverage"}.</p><details><summary>Hourly coverage details</summary>{coverage}<p className="policy">Hourly sold-item data is unavailable for this calendar-day population.</p></details></>:<>{coverage}<p className="policy">Hourly sold-item data is unavailable for this calendar-day population.</p></>}</div>;
  const width=720,height=250,left=42,right=18,top=20,bottom=48;
  const plotWidth=width-left-right,plotHeight=height-top-bottom;
  const maxValue=Math.max(1,...rows.flatMap(row=>[row.beer,row.other]));
  const x=(index:number)=>left+Number(rows[index].hour.slice(0,2))/23*plotWidth;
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
  const grid=[0,.25,.5,.75,1];
  return <div style={{width:"100%"}}>
    {compact?<p className="policy" role={complete?undefined:"status"}>{complete?"COMPLETE ITEM / HOURLY COVERAGE":"INCOMPLETE ITEM / HOURLY COVERAGE"}{itemRows!==undefined?` · ${itemRows} source item rows`:""}</p>:coverage}
    <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:8}}>
      <div style={{display:"flex",gap:14,alignItems:"center",font:"8px var(--mono)",textTransform:"uppercase"}}>
        <span style={{display:"inline-flex",gap:6,alignItems:"center"}}><i style={{width:18,borderTop:"2px solid var(--green)"}}/>Beer</span>
        <span style={{display:"inline-flex",gap:6,alignItems:"center"}}><i style={{width:18,borderTop:"2px solid var(--ink)"}}/>Everything else</span>
      </div>
      <b style={{font:"9px var(--mono)"}}>{peak?`${complete?"PEAK":"OBSERVED PEAK"} ${peak.hour} · ${peak.beer+peak.other} ITEMS`:"PEAK —"}</b>
    </div>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Hourly active Parrot sold-item quantities: beer compared with everything else" style={{width:"100%",height:"auto",display:"block",overflow:"visible"}}>
      {grid.map(step=>{const gy=top+plotHeight-step*plotHeight;return <g key={step}><line x1={left} x2={width-right} y1={gy} y2={gy} stroke="var(--line)" strokeWidth="1"/><text x={left-8} y={gy+3} textAnchor="end" fill="var(--muted)" fontSize="8" fontFamily="var(--mono)">{Math.round(maxValue*step)}</text></g>})}
      {lineSegments.map(segment=><g key={rows[segment[0]].hour}><polyline points={points(segment,"other")} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
      <polyline points={points(segment,"beer")} fill="none" stroke="var(--green)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/></g>)}
      {rows.map((row,index)=><g key={row.hour}>
        <circle cx={x(index)} cy={y(row.other)} r="3" fill="var(--paper2)" stroke="var(--ink)" strokeWidth="1.5"/>
        <circle cx={x(index)} cy={y(row.beer)} r="3" fill="var(--paper2)" stroke="var(--green)" strokeWidth="1.5"/>
        <text x={x(index)} y={height-20} textAnchor="middle" fill="var(--muted)" fontSize="8" fontFamily="var(--mono)">{row.hour}</text>
      </g>)}
    </svg>
    {compact?<details><summary>Hourly coverage details</summary>{coverage}<p className="policy" style={{margin:"4px 0 0"}}>America/Mexico_City calendar days · 00:00–23:59, not the 07:00 House operating day or an event window. Active item quantities from finished orders, grouped by item creation hour. Everything else means all sold items not classified as beer, including other drinks, food and unclassified products; it is not an alcohol-only total. Beer uses inventory categories and conservative beer-name matches.</p></details>:<p className="policy" style={{margin:"4px 0 0"}}>America/Mexico_City calendar days · 00:00–23:59, not the 07:00 House operating day or an event window. Active item quantities from finished orders, grouped by item creation hour. Everything else means all sold items not classified as beer, including other drinks, food and unclassified products; it is not an alcohol-only total. Beer uses inventory categories and conservative beer-name matches.</p>}
  </div>;
}
