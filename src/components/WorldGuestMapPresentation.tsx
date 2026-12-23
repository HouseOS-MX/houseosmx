"use client";
import {useId,useState,type ReactNode} from "react";
import {worldMapCountryCodes} from "./world-guest-map/country-codes";
import styles from "./WorldGuestMap.module.css";

export type WorldGuestMapSummary={
 countries:Array<{code:string|null;name:string;count:number}>;
 representedGuests:number;totalGuests:number;uniqueCountries:number;unknownGuests:number;
};
export type WorldGuestMapProps={selectionOnly?:boolean;summary?:WorldGuestMapSummary;retained?:boolean;failed?:boolean;confirmedAt?:string;onViewGaps?:()=>void;
 // Optional wording for explicit partial-population metadata. Overview defaults stay unchanged.
 sourcePresentation?:{state:"CURRENT"|"PARTIAL"|"RETAINED"|"UNAVAILABLE"|"LOADING";label:string;detail:string}};
export type MapGeometryProps={selectionOnly?:boolean;id:string;ranked:WorldGuestMapSummary["countries"];active:WorldGuestMapSummary["countries"][number]|undefined;rows:WorldGuestMapSummary["countries"]|undefined;activate:(code:string)=>void};
const codeFor=(code:string|null)=>code?.toUpperCase()??"";
const guests=(count:number)=>`${count} guest${count===1?"":"s"}`;

export function WorldGuestMapPresentation({selectionOnly=false,summary,retained=false,failed=false,confirmedAt,onViewGaps,sourcePresentation,renderMap,onExplore}:WorldGuestMapProps&{renderMap:(props:MapGeometryProps)=>ReactNode;onExplore?:()=>void}){
 const id=useId(),[selected,setSelected]=useState<string|null>(null);
 // This is a view of the canonical projection, never a second guest/country calculation.
 const ranked=[...(summary?.countries??[])].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
 const keyFor=(row:WorldGuestMapSummary["countries"][number])=>codeFor(row.code)||"name:"+row.name;
 const active=ranked.find(row=>keyFor(row)===selected)??(selectionOnly?undefined:ranked.find(row=>worldMapCountryCodes.has(codeFor(row.code))));
 const mappedActive=active&&worldMapCountryCodes.has(codeFor(active.code));
 const lastConfirmed=confirmedAt&&Number.isFinite(Date.parse(confirmedAt))?new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(confirmedAt)):null;
 const source=summary?failed?"Last confirmed · latest refresh unavailable":retained?"Last confirmed · refreshing":"Current guest context":failed?"Country context unavailable":"Connecting to current guest country context";
 const activate=(code:string)=>{setSelected(previous=>selectionOnly&&previous===code?null:code);onExplore?.()};

 return <div className={styles.root} data-world-guest-map onKeyDown={selectionOnly?event=>{if(event.key==="Escape")setSelected(null)}:undefined} data-source-state={sourcePresentation?.state??(summary?failed||retained?"RETAINED":"CURRENT":failed?"UNAVAILABLE":"LOADING")}>
  <div className={styles.summary}>
   <div className={styles.intro}><span className={styles.eyebrow}>CURRENT HOUSE POPULATION</span><p>The world under our roof.</p></div>
   <dl className={styles.totals} aria-label="House country context totals">
    <div><dt>Guests with country context</dt><dd>{summary?`${summary.representedGuests} / ${summary.totalGuests}`:"—"}</dd></div>
    <div><dt>Countries represented</dt><dd>{summary?summary.uniqueCountries:"—"}</dd></div>
    <div><dt>Unresolved</dt><dd>{summary?summary.unknownGuests:"—"}</dd></div>
   </dl>
  </div>
  <div className={styles.body}>
   <div className={styles.mapPanel}>
    <div className={styles.mapCaption}><span>APAPACHO · WORLD GUEST MAP</span><span>COUNTRY CONTEXT / IN HOUSE</span></div>
    {renderMap({selectionOnly,id,ranked,active,activate,rows:summary?.countries})}
    {!summary&&<div className={styles.empty} role="status"><span>{failed?"SOURCE UNAVAILABLE":"ESTABLISHING COUNTRY CONTEXT"}</span><p>{failed?"Current guest countries could not be confirmed.":"Connecting to current guest country context"}</p></div>}
    {summary&&summary.totalGuests===0&&<div className={styles.empty}><span>NO GUESTS IN HOUSE</span><p>No countries represented in the current population.</p></div>}
    {summary&&summary.totalGuests>0&&ranked.length===0&&<div className={styles.empty}><span>COUNTRY CONTEXT UNRESOLVED</span><p>Guests are in house; country context has not been established.</p></div>}
    <div id={`${id}-selection`} className={styles.selection} role="status">{active?<><span className={styles.selectionDot}/><strong>{active.name}</strong><span>{guests(active.count)}</span>{!mappedActive&&<span>Map location unavailable</span>}</>:<span>{selectionOnly&&ranked.length?"Select a country":"Country counts appear when source context is available."}</span>}{selectionOnly?(active&&<small>Select again to clear</small>):<small>Hover or focus to explore</small>}</div>
   </div>
   <aside className={styles.ranking} aria-label="Countries by guest count">
    <h4>COUNTRIES BY GUEST COUNT</h4><div className={styles.rankingHead}><span>COUNTRY</span><span>GUESTS</span></div>
    <ol>{ranked.map((row,index)=><li key={row.code??row.name}>
     <button type="button" className={active===row?styles.selectedRow:""} onMouseEnter={selectionOnly?undefined:()=>activate(keyFor(row))} onFocus={selectionOnly?onExplore:()=>activate(keyFor(row))} onClick={()=>activate(keyFor(row))} aria-label={`${row.name}: ${guests(row.count)}`} aria-pressed={active===row} data-country-row={row.code??row.name}>
      <span className={styles.rank}>{String(index+1).padStart(2,"0")}</span><span className={styles.countryName}>{row.name}{!worldMapCountryCodes.has(codeFor(row.code))&&<small>Map location unavailable</small>}</span><b data-country-count>{row.count}</b>
     </button>
    </li>)}</ol>
    {ranked.length===0&&<p className={styles.rankingEmpty}>{summary?"No represented countries":failed?"Country data unavailable":"Awaiting guest context"}</p>}
   </aside>
  </div>
  <div className={styles.footer}>
   <div className={styles.gaps}><span><b>{summary?summary.unknownGuests:"—"}</b> unresolved</span>{onViewGaps&&<button type="button" disabled={!summary} aria-label={`Open country context gaps: ${summary?.unknownGuests??0} unresolved`} onClick={onViewGaps}>View Gaps <span aria-hidden="true">↗</span></button>}</div>
   <div className={styles.legend}><span><i/>Guests represented</span><span><i/>Not represented</span></div>
   <div className={styles.freshness}><span className={(sourcePresentation?sourcePresentation.state==="CURRENT":summary&&!failed&&!retained)?styles.liveDot:styles.pendingDot}/><span>{sourcePresentation?.label??source}{summary&&` · ${lastConfirmed??"confirmation time unavailable"}`}<small>{sourcePresentation?.detail??"Cloudbeds \u00b7 existing Guest Intelligence refresh"}</small></span></div>
  </div>
 </div>;
}
