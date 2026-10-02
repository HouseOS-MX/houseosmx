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
    <div><span>Nationality known</span><b>{count(s?.knownNationality)}</b><small>explicit nationality only</small></div>
    <div><span>Unresolved</span><b>{count(s?.unresolvedNationality)}</b><small>no country assigned</small></div>
    <div><span>Coverage</span><b>{nationalityPercent(s?.coveragePct??null)}</b><small>{report?.metadata.populationCompleteness==="PARTIAL"?"POPULATION PARTIAL":"known / guests in house"}</small></div>
    <div><span>Nationalities represented</span><b>{count(s?.uniqueNationalities)}</b><small>distinct known nationalities</small></div>
  </section>;
}
export function NationalityReportBody({report,loading,error,operatingDate}:{report:NationalityReport|null;loading:boolean;error:string;operatingDate:string}){
  const m=report?.metadata,s=report?.summary;
  return <section className="card tool-main" data-nationality-report="true">
    <div className="cardhead"><h3>Nationality Report</h3><span>Apapacho · {m?.operatingDate??operatingDate}</span></div>
    <div className="report-section"><h4>Current in-house nationality snapshot</h4><p className="policy">Operating date: {m?.operatingDate??operatingDate}</p>
      {!report?<p role={error?"alert":"status"}>{loading?"Reading canonical current-in-house nationality…":"NATIONALITY SOURCE UNAVAILABLE"}</p>:<>
        <div style={{overflowX:"auto"}}><table className="table"><thead><tr><th>Nationality</th><th>Guests</th><th>% of known</th></tr></thead><tbody>
          {report.nationalities.map(row=><tr key={row.code||row.name}><td><b>{flag(row.code)} {row.name}</b></td><td>{row.count}</td><td>{nationalityPercent(row.percentOfKnown)}</td></tr>)}
          <tr><td><b>UNRESOLVED NATIONALITY</b></td><td>{s!.unresolvedNationality}</td><td>—</td></tr>
        </tbody></table></div>
        <p className="policy" style={{marginTop:10}}>Nationality shares use known-nationality guests only.</p>
      </>}
    </div>
    <div className="report-section"><h4>Source integrity</h4><div className="rows">
      <div className="row"><div><b>CLOUDBEDS NATIONALITY</b><p>{m?.limitation??(report?"Canonical current-in-house population · explicit nationality evidence":"No confirmed current nationality snapshot is available.")}</p></div><span className="mini-tag">{m?.sourceStatus??"UNAVAILABLE"}</span></div>
      <div className="row"><b>CURRENT IN-HOUSE POPULATION</b><span>{count(s?.totalGuests)} guests{m?.populationCompleteness==="PARTIAL"?" · POPULATION PARTIAL":""}</span></div>
      <div className="row"><b>EXPLICIT NATIONALITY</b><span>{count(s?.knownNationality)} resolved</span></div>
      <div className="row"><b>UNRESOLVED</b><span>{count(s?.unresolvedNationality)}</span></div>
    </div><p className="policy" style={{marginTop:10}}>{NATIONALITY_REPORT_POLICY}</p>{m&&<p className="policy">Source confirmed: {m.sourceTimestamp}</p>}</div>
  </section>;
}
