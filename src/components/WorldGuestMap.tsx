"use client";

import {useId,useState,type KeyboardEvent} from "react";
import countries from "./world-guest-map/countries.json";
import styles from "./WorldGuestMap.module.css";

export type WorldGuestMapSummary={
 countries:Array<{code:string|null;name:string;count:number}>;
 representedGuests:number;totalGuests:number;uniqueCountries:number;unknownGuests:number;
};
type Props={summary?:WorldGuestMapSummary;retained?:boolean;failed?:boolean;confirmedAt?:string;onViewGaps:()=>void};
const shapes=new Map(countries.map(country=>[country.code,country]));
const codeFor=(code:string|null)=>code?.toUpperCase()??"";
const guests=(count:number)=>`${count} guest${count===1?"":"s"}`;

export function WorldGuestMap({summary,retained=false,failed=false,confirmedAt,onViewGaps}:Props){
 const id=useId(),[selected,setSelected]=useState<string|null>(null);
 // This is a view of the canonical projection, never a second guest/country calculation.
 const ranked=[...(summary?.countries??[])].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
 const represented=new Map(ranked.filter(row=>row.code).map(row=>[codeFor(row.code),row]));
 const active=ranked.find(row=>codeFor(row.code)===selected)??ranked.find(row=>shapes.has(codeFor(row.code)));
 const shape=active?shapes.get(codeFor(active.code)):undefined;
 const lastConfirmed=confirmedAt&&Number.isFinite(Date.parse(confirmedAt))?new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(confirmedAt)):null;
 const source=summary?failed?"Last confirmed · latest refresh unavailable":retained?"Last confirmed · refreshing":"Current guest context":failed?"Country context unavailable":"Connecting to current guest country context";
 const labelX=shape?Math.min(710,Math.max(18,shape.anchor[0]+(shape.anchor[0]>650?-170:28))):0;
 const labelY=shape?Math.min(340,Math.max(28,shape.anchor[1]-34)):0;
 const activate=(code:string)=>setSelected(code);

 return <div className={styles.root} data-world-guest-map data-source-state={summary?failed||retained?"RETAINED":"CURRENT":failed?"UNAVAILABLE":"LOADING"}>
  <div className={styles.summary}>
   <div className={styles.intro}><span className={styles.eyebrow}>CURRENT HOUSE POPULATION</span><p>The world, under one roof.</p></div>
   <dl className={styles.totals} aria-label="House country context totals">
    <div><dt>Guests with country context</dt><dd>{summary?`${summary.representedGuests} / ${summary.totalGuests}`:"—"}</dd></div>
    <div><dt>Countries represented</dt><dd>{summary?summary.uniqueCountries:"—"}</dd></div>
    <div><dt>Unresolved</dt><dd>{summary?summary.unknownGuests:"—"}</dd></div>
   </dl>
  </div>
  <div className={styles.body}>
   <div className={styles.mapPanel}>
    <div className={styles.mapCaption}><span>APAPACHO · WORLD GUEST MAP</span><span>COUNTRY CONTEXT / IN HOUSE</span></div>
    <svg className={styles.map} viewBox="0 0 900 390" role="group" aria-labelledby={`${id}-title ${id}-description`}>
     <title id={`${id}-title`}>Countries represented by current guests</title>
     <desc id={`${id}-description`}>Orange countries have guests in the current country projection. Hover or focus a country, or use the ranked list for exact counts. Small territories use a location marker. No individual guest locations are shown.</desc>
     <g className={styles.graticule} aria-hidden="true">{[100,175,250,325].map(y=><path key={y} d={`M0,${y}H900`}/>)}{[150,300,450,600,750].map(x=><path key={x} d={`M${x},15V370`}/>)}</g>
     {countries.map(country=>{
      const row=represented.get(country.code),isActive=active&&codeFor(active.code)===country.code;
      const interactive=row?{tabIndex:0,role:"button", "aria-label":`${row.name}: ${guests(row.count)}`,"aria-pressed":Boolean(isActive),onFocus:()=>activate(country.code),onMouseEnter:()=>activate(country.code),onClick:()=>activate(country.code),onKeyDown:(event:KeyboardEvent<SVGPathElement>)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activate(country.code)}}}:{};
      return <path key={country.code} d={country.path} className={`${styles.country} ${row?styles.represented:""} ${isActive?styles.active:""}`} data-map-country={country.code} data-represented={Boolean(row)} {...interactive}>{row&&<title>{row.name}: {guests(row.count)}</title>}</path>;
     })}
     <g aria-hidden="true" className={styles.markers}>{ranked.filter(row=>shapes.get(codeFor(row.code))?.small).map(row=>{
      const country=shapes.get(codeFor(row.code))!;
      return <circle key={country.code} data-territory-marker={country.code} cx={country.anchor[0]} cy={country.anchor[1]} r="4" onMouseEnter={()=>activate(country.code)} onClick={()=>activate(country.code)}/>;
     })}</g>
     {shape&&active&&<g className={styles.callout} aria-hidden="true" pointerEvents="none">
      <path d={`M${shape.anchor[0]},${shape.anchor[1]}L${labelX+(labelX<shape.anchor[0]?150:0)},${labelY+25}`}/>
      <circle cx={shape.anchor[0]} cy={shape.anchor[1]} r="2.5"/>
      <rect x={labelX} y={labelY} width="162" height="42" rx="3"/>
      <text x={labelX+10} y={labelY+17}>{active.name.length>23?active.name.slice(0,21)+"…":active.name}</text>
      <text className={styles.calloutCount} x={labelX+10} y={labelY+32}>{guests(active.count)}</text>
     </g>}
    </svg>
    {!summary&&<div className={styles.empty} role="status"><span>{failed?"SOURCE UNAVAILABLE":"ESTABLISHING COUNTRY CONTEXT"}</span><p>{failed?"Current guest countries could not be confirmed.":"Connecting to current guest country context"}</p></div>}
    {summary&&summary.totalGuests===0&&<div className={styles.empty}><span>NO GUESTS IN HOUSE</span><p>No countries represented in the current population.</p></div>}
    {summary&&summary.totalGuests>0&&ranked.length===0&&<div className={styles.empty}><span>COUNTRY CONTEXT UNRESOLVED</span><p>Guests are in house; country context has not been established.</p></div>}
    <div id={`${id}-selection`} className={styles.selection} role="status">{active?<><span className={styles.selectionDot}/><strong>{active.name}</strong><span>{guests(active.count)}</span>{!shape&&<span>Map location unavailable</span>}</>:<span>Country counts appear when source context is available.</span>}<small>Hover or focus to explore</small></div>
   </div>
   <aside className={styles.ranking} aria-label="Countries by guest count">
    <h4>COUNTRIES BY GUEST COUNT</h4><div className={styles.rankingHead}><span>COUNTRY</span><span>GUESTS</span></div>
    <ol>{ranked.map((row,index)=><li key={row.code??row.name}>
     <button type="button" className={active===row?styles.selectedRow:""} onMouseEnter={()=>activate(codeFor(row.code))} onFocus={()=>activate(codeFor(row.code))} onClick={()=>activate(codeFor(row.code))} aria-label={`${row.name}: ${guests(row.count)}`} aria-pressed={active===row} data-country-row={row.code??row.name}>
      <span className={styles.rank}>{String(index+1).padStart(2,"0")}</span><span className={styles.countryName}>{row.name}{!shapes.has(codeFor(row.code))&&<small>Map location unavailable</small>}</span><b data-country-count>{row.count}</b>
     </button>
    </li>)}</ol>
    {ranked.length===0&&<p className={styles.rankingEmpty}>{summary?"No represented countries":failed?"Country data unavailable":"Awaiting guest context"}</p>}
   </aside>
  </div>
  <div className={styles.footer}>
   <div className={styles.gaps}><span><b>{summary?summary.unknownGuests:"—"}</b> unresolved</span><button type="button" disabled={!summary} aria-label={`Open country context gaps: ${summary?.unknownGuests??0} unresolved`} onClick={onViewGaps}>View Gaps <span aria-hidden="true">↗</span></button></div>
   <div className={styles.legend}><span><i/>Guests represented</span><span><i/>Not represented</span></div>
   <div className={styles.freshness}><span className={summary&&!failed&&!retained?styles.liveDot:styles.pendingDot}/><span>{source}{summary&&` · ${lastConfirmed??"confirmation time unavailable"}`}<small>Cloudbeds · existing Guest Intelligence refresh</small></span></div>
  </div>
 </div>;
}
