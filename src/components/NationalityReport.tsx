"use client";
import {useEffect,useMemo,useRef} from "react";
import {WorldGuestMap,type WorldGuestMapSummary} from "@/components/WorldGuestMap";
import styles from "./NationalityReport.module.css";
import {openCountryContextGaps,reportCountryContext} from "@/domain/country-context-gaps";
import {NATIONALITY_REPORT_POLICY,nationalityPercent,type NationalityReport} from "@/domain/nationality-report";
const flag=(code:string|null)=>{
  if(!code||!/^[A-Z]{2}$/.test(code)||["ZZ","EU","UN"].includes(code))return "";
  if(!new Intl.DisplayNames(["en"],{type:"region",fallback:"none"}).of(code))return "";
  return[...code].map(char=>String.fromCodePoint(127397+char.charCodeAt(0))).join("");
};
export function NationalityReportBody({report,loading,error,operatingDate}:{report:NationalityReport|null;loading:boolean;error:string;operatingDate:string}){
  const m=report?.metadata,s=report?.summary;
  const details=useRef<HTMLDetailsElement>(null);
  // Print complete detail, then restore the operator's prior disclosure state.
  useEffect(()=>{
    let priorOpen:boolean|undefined;
    const beforePrint=()=>{if(details.current){priorOpen=details.current.open;details.current.open=true}};
    const afterPrint=()=>{if(details.current&&priorOpen!==undefined){details.current.open=priorOpen;priorOpen=undefined}};
    window.addEventListener?.("beforeprint",beforePrint);window.addEventListener?.("afterprint",afterPrint);
    return()=>{window.removeEventListener?.("beforeprint",beforePrint);window.removeEventListener?.("afterprint",afterPrint)};
  },[]);
  // Presentation only: use canonical totals without mutating report country order.
  const mapSummary=useMemo<WorldGuestMapSummary|undefined>(()=>report?{
    countries:report.countries.map(({code,name,count})=>({code,name,count})),
    representedGuests:report.summary.representedGuests,totalGuests:report.summary.totalGuests,
    uniqueCountries:report.summary.uniqueCountries,unknownGuests:report.summary.unresolvedGuests,
  }:undefined,[report]);
  const partial=m?.sourceStatus==="PARTIAL"||m?.populationCompleteness==="PARTIAL";
  const sourceState=!report?loading?"LOADING":"UNAVAILABLE":error?"RETAINED":partial?"PARTIAL":loading?"RETAINED":"CURRENT";
  const sourceLabel=!report?loading?"Reading canonical current-in-house country context…":"Country context unavailable":error?"Last confirmed · latest refresh unavailable":partial?`Partial country context${loading?" · refreshing":""}`:loading?"Last confirmed · refreshing":"Current guest context";
  return <section className={`card tool-full ${styles.report}`} data-nationality-report="true">
    <div className="cardhead"><h3>House makeup · countries represented</h3><span>Apapacho · {m?.operatingDate??operatingDate}</span></div>
    {(error||partial||m?.limitation||!report)&&<div className={styles.notice} role={error?"alert":"status"}>
      <strong>{error||(!report?(loading?"Reading canonical current-in-house country context…":"NATIONALITY SOURCE UNAVAILABLE"):m?.populationCompleteness==="PARTIAL"?"POPULATION PARTIAL":"COUNTRY CONTEXT PARTIAL")}</strong>
      {m?.limitation&&<p>{m.limitation}</p>}
    </div>}
    <WorldGuestMap summary={mapSummary} failed={Boolean(error)||(!report&&!loading)} confirmedAt={m?.sourceConfirmedAt}
      sourcePresentation={{state:sourceState,label:sourceLabel,detail:"Cloudbeds · canonical report snapshot"}}
      onViewGaps={()=>report&&openCountryContextGaps(reportCountryContext(report))}/>
    <details ref={details} className={styles.details} data-country-details><summary>Country details</summary>
    <div className="report-section"><h4>Current in-house country context</h4><p className="policy">Operating date: {m?.operatingDate??operatingDate}</p>
      {!report?<p role={error?"alert":"status"}>{loading?"Reading canonical current-in-house country context…":"NATIONALITY SOURCE UNAVAILABLE"}</p>:<>
        <p className="policy">Coverage {nationalityPercent(s!.coveragePct)}</p><div className={styles.table}><table className="table"><thead><tr><th>Country</th><th>Guests</th><th>% of represented</th></tr></thead><tbody>
          {report.countries.map(row=><tr key={row.code||row.name}><td><b>{flag(row.code)} {row.name}</b></td><td>{row.count}</td><td>{nationalityPercent(row.percentOfRepresented)}</td></tr>)}
          <tr onClick={()=>openCountryContextGaps(reportCountryContext(report))} style={{cursor:"pointer"}}><td><button type="button" aria-label={`Open country context gaps table: ${s!.unresolvedGuests} unresolved`} onClick={event=>{event.stopPropagation();openCountryContextGaps(reportCountryContext(report))}} style={{border:0,background:"transparent",color:"inherit",font:"inherit",padding:0,cursor:"pointer"}}><b>UNRESOLVED COUNTRY CONTEXT</b></button></td><td>{s!.unresolvedGuests}</td><td>—</td></tr>
        </tbody></table></div>
        <p className="policy" style={{marginTop:10}}>Country shares use represented guests only.</p>
      </>}
    </div>
    <div className="report-section"><h4>Source integrity</h4><div className="rows">
      <div className="row"><div><b>CLOUDBEDS COUNTRY CONTEXT</b><p>{m?.limitation??(report?"Canonical current-in-house country context · shared with Overview":"No confirmed current country context is available.")}</p></div><span className="mini-tag">{m?.sourceStatus??"UNAVAILABLE"}</span></div>
      <div className="row"><b>CURRENT IN-HOUSE POPULATION</b><span>{s?.totalGuests??"N/A"} guests{m?.populationCompleteness==="PARTIAL"?" · POPULATION PARTIAL":""}</span></div>
      <div className="row"><b>COUNTRY CONTEXT KNOWN</b><span>{s?.representedGuests??"N/A"} represented</span></div>
      <div className="row"><b>UNRESOLVED</b><span>{s?.unresolvedGuests??"N/A"}</span></div>
    </div><p className="policy" style={{marginTop:10}}>{NATIONALITY_REPORT_POLICY}</p>{m&&<p className="policy">Source confirmed: {m.sourceTimestamp}</p>}</div>
    </details>
  </section>;
}
