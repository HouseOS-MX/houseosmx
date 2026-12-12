import type {BarPerformancePeriod} from '@/domain/bar-performance-report';
import {assessCounter} from '@/domain/bar-counter';

const date=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
const clock=(h:number)=>String(h%24).padStart(2,'0')+':00';
const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const cash=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const n=(x:number|null)=>x==null?'—':fmt.format(x);
function Usage({period,label}:{period:BarPerformancePeriod;label:string}){
 const rows=period.counter??assessCounter(period.days,period.comparisons);
 const used=rows.filter(r=>r.entries!==null&&r.entries>0).length;
 const unknown=rows.filter(r=>r.entries===null).length;
 const issues=rows.filter(r=>r.status==='Inconsistent'||r.status==='Likely forgotten');
 return <div>
  <h4>{label} · {period.startDate}{period.endDate!==period.startDate?' – '+period.endDate:''}</h4>
  <p><b>{used} of {rows.length} nights with entries</b>{unknown>0&&<> · {unknown} unknown</>}{issues.length>0&&<> · {issues.length} to review</>}</p>
  {issues.map(r=><p className="bar-analysis-next" key={r.date}>
   <b>{date(r.date)} · {r.status}</b>
   {r.gap ? <>{clock(r.gap.hour)}–{clock(r.gap.hour+2)} · {r.gap.entries} entries during {r.gap.paid} paying checks (MX${cash.format(r.gap.sales)}).
    {' '}The same hours on {r.gap.past.length} previous {new Date(r.date+'T12:00Z').toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'})}s had {Math.min(...r.gap.past.map(p=>p.entries))}–{Math.max(...r.gap.past.map(p=>p.entries))} entries.
    {' '}Check whether the counter stayed in use during this stretch.</>:
    <>{r.entries} entries across {r.paid} paying checks. Check whether the counter was in use throughout service.</>}
  </p>)}
  <table className="bar-analysis-table" aria-label={label+' Drink Counter usage'}>
   <thead><tr><th>Night</th><th>Paying checks</th><th>Entries</th><th>Prior avg.</th><th>Usage</th></tr></thead>
   <tbody>{rows.map(r=><tr key={r.date}><th scope="row">{date(r.date)}</th><td>{n(r.paid)}</td><td>{n(r.entries)}</td>
    <td>{n(r.average)}{r.baseline.length>0&&r.baseline.length<4&&<> ({r.baseline.length}/4)</>}</td>
    <td className={r.status==='Normal'?'bar-analysis-gain':r.status==='Likely forgotten'?'bar-analysis-loss':r.status==='Inconsistent'?'bar-counter-review':''}>{r.status}</td></tr>)}</tbody>
  </table>
  <details><summary>Compare earlier nights</summary>
   {rows.map(r=><div key={r.date}><p><b>{r.date}</b> · {period.days.find(d=>d.date===r.date)?.events?.map(e=>e.title).join(', ')||'No activity listed'}</p>
    {r.baseline.length===0&&<p>No comparable nights available.</p>}
    {r.baseline.map(p=>{
     const h=r.gap?.past.find(x=>x.date===p.date);
     return <div key={p.date}>{p.date} · {p.entries} entries / {p.paid} paying checks{h&&r.gap&&<> · {clock(r.gap.hour)}–{clock(r.gap.hour+2)} · {h.entries} entries / {h.paid} paying checks</>}</div>;
    })}
   </div>)}
  </details>
 </div>;
}

export function BarCounterAnalysis({first,second}:{first:BarPerformancePeriod;second?:BarPerformancePeriod}){
 const both=second&&(first.startDate!==second.startDate||first.endDate!==second.endDate);
 return <section className="card bar-analysis bar-counter" aria-label="Drink Counter">
  <h3>Drink Counter</h3>
  <p>Did the team use the counter during busy hours? Each night is compared with the previous four of the same weekday.</p>
  <div className={both?'bar-analysis-grid':''}>
   <Usage period={first} label={both?'A':'Selected nights'}/>
   {both&&<Usage period={second} label="B"/>}
  </div>
  <details><summary>How to read usage</summary>
   <p>Entries are manual taps after reversals. The average shows raw entries. The assessment compares entries per paying check with the median rate for that weekday. A low rate is a reason to ask what happened. It cannot prove a missed entry or how many drinks were served.</p>
   <p>Normal means the rate held up. Inconsistent means below half the usual rate for the night or below a quarter for two busy hours. Likely forgotten means three or fewer entries and below a tenth for the night. Activity and group orders can also change the pattern.</p>
   <p>We need complete hourly records, at least 20 paying checks and three comparable nights in the previous four weeks. A two-hour check requires at least five paying checks each hour, 20 combined and three earlier windows with at least ten each. We skip estimates below ten expected entries. Missing records stay unknown.</p>
  </details>
 </section>;
}
