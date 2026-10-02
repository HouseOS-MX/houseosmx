"use client";
import {openCountryContextGaps,reportCountryContext} from "@/domain/country-context-gaps";
import {NATIONALITY_REPORT_POLICY,nationalityPercent,type NationalityReport} from "@/domain/nationality-report";
const flag=(code:string|null)=>{
  if(!code||!/^[A-Z]{2}$/.test(code)||["ZZ","EU","UN"].includes(code))return "";
  if(!new Intl.DisplayNames(["en"],{type:"region",fallback:"none"}).of(code))return "";
  return[...code].map(char=>String.fromCodePoint(127397+char.charCodeAt(0))).join("");
};
const count=(value:number|undefined)=>value===undefined?"N/A":String(value);
export function NationalityReportHero({report}:{report:NationalityReport|null}){
  const s=report?.summary;
  return <section className="card report-hero" data-nationality-summary="true">
    <div><span>Guests in house</span><b>{count(s?.totalGuests)}</b><small>current canonical population</small></div>
    <div><span>Country context known</span><b>{count(s?.representedGuests)}</b><small>nationality → residence fallback</small></div>
    <div><button type="button" disabled={!report} aria-label={`Open country context gaps: ${count(s?.unresolvedGuests)} unresolved`} onClick={()=>report&&openCountryContextGaps(reportCountryContext(report))} style={{border:0,background:"transparent",color:"inherit",font:"inherit",textAlign:"left",padding:0,width:"100%",cursor:report?"pointer":"default"}}><span>Unresolved</span><b>{count(s?.unresolvedGuests)}</b><small>country context unavailable · view gaps</small></button></div>
    <div><span>Coverage</span><b>{nationalityPercent(s?.coveragePct??null)}</b><small>{report?.metadata.populationCompleteness==="PARTIAL"?"POPULATION PARTIAL":"represented / guests in house"}</small></div>
    <div><span>Countries represented</span><b>{count(s?.uniqueCountries)}</b><small>distinct represented countries</small></div>
  </section>;
}
export function NationalityReportBody({report,loading,error,operatingDate}:{report:NationalityReport|null;loading:boolean;error:string;operatingDate:string}){
  const m=report?.metadata,s=report?.summary;
  return <section className="card tool-main" data-nationality-report="true">
    <div className="cardhead"><h3>Nationality Report</h3><span>Apapacho · {m?.operatingDate??operatingDate}</span></div>
    <div className="report-section"><h4>Current in-house country context</h4><p className="policy">Operating date: {m?.operatingDate??operatingDate}</p>
      {!report?<p role={error?"alert":"status"}>{loading?"Reading canonical current-in-house country context…":"NATIONALITY SOURCE UNAVAILABLE"}</p>:<>
        <div style={{overflowX:"auto"}}><table className="table"><thead><tr><th>Country</th><th>Guests</th><th>% of represented</th></tr></thead><tbody>
          {report.countries.map(row=><tr key={row.code||row.name}><td><b>{flag(row.code)} {row.name}</b></td><td>{row.count}</td><td>{nationalityPercent(row.percentOfRepresented)}</td></tr>)}
          <tr onClick={()=>openCountryContextGaps(reportCountryContext(report))} style={{cursor:"pointer"}}><td><button type="button" aria-label={`Open country context gaps table: ${s!.unresolvedGuests} unresolved`} onClick={event=>{event.stopPropagation();openCountryContextGaps(reportCountryContext(report))}} style={{border:0,background:"transparent",color:"inherit",font:"inherit",padding:0,cursor:"pointer"}}><b>UNRESOLVED COUNTRY CONTEXT</b></button></td><td>{s!.unresolvedGuests}</td><td>—</td></tr>
        </tbody></table></div>
        <p className="policy" style={{marginTop:10}}>Country shares use represented guests only.</p>
      </>}
    </div>
    <div className="report-section"><h4>Source integrity</h4><div className="rows">
      <div className="row"><div><b>CLOUDBEDS COUNTRY CONTEXT</b><p>{m?.limitation??(report?"Canonical current-in-house country context · shared with Overview":"No confirmed current country context is available.")}</p></div><span className="mini-tag">{m?.sourceStatus??"UNAVAILABLE"}</span></div>
      <div className="row"><b>CURRENT IN-HOUSE POPULATION</b><span>{count(s?.totalGuests)} guests{m?.populationCompleteness==="PARTIAL"?" · POPULATION PARTIAL":""}</span></div>
      <div className="row"><b>COUNTRY CONTEXT KNOWN</b><span>{count(s?.representedGuests)} represented</span></div>
      <div className="row"><b>UNRESOLVED</b><span>{count(s?.unresolvedGuests)}</span></div>
    </div><p className="policy" style={{marginTop:10}}>{NATIONALITY_REPORT_POLICY}</p>{m&&<p className="policy">Source confirmed: {m.sourceTimestamp}</p>}</div>
  </section>;
}
