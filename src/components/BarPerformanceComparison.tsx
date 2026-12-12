import {barPeriodSummary,barPeriodsOverlap} from '@/domain/bar-performance-comparison';
import type {BarPerformancePeriod} from '@/domain/bar-performance-report';
const money=(n:number|null)=>n===null?'Unavailable':new Intl.NumberFormat('en-MX',{style:'currency',currency:'MXN',minimumFractionDigits:2}).format(n);
const number=(n:number|null)=>n===null?'Unknown':new Intl.NumberFormat('en',{maximumFractionDigits:2}).format(n);
const pct=(n:number|null)=>n===null?'Unknown':number(n)+'%';
const coverage=(m:{covered:number;total:number})=>`${m.covered}/${m.total} observed`;
export const barPeriodLabel=(p:BarPerformancePeriod,label:string)=>p.startDate===p.endDate?`Night ${label} · ${p.startDate}`:`Period ${label} · ${p.startDate} → ${p.endDate}`;
type PeriodSummary = ReturnType<typeof barPeriodSummary>;
const shortDate = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',timeZone:'UTC'});
function CountryComparison({first,second,a,b}:{
 first:BarPerformancePeriod; second:BarPerformancePeriod; a:PeriodSummary; b:PeriodSummary;
}){
 const left = new Map(a.countries.map(c=>[c.key,c]));
 const right = new Map(b.countries.map(c=>[c.key,c]));
 const rows = [...new Set([...left.keys(),...right.keys()])].map(key=>{
  const x = left.get(key), y = right.get(key);
  return {key,name:(x??y)!.name,x,y,total:(x?.represented??0)+(y?.represented??0)};
 }).sort((x,y)=>y.total-x.total||x.name.localeCompare(y.name));
 const complete = (s:PeriodSummary)=>s.countryDays>0 && s.countryDays===s.nights;
 const comparable = complete(a) && complete(b) && a.nights===b.nights;
 const single = a.nights===1 && b.nights===1;
 const dates = single && first.startDate!==second.startDate && first.startDate.slice(0,4)===second.startDate.slice(0,4);
 function heading(p:BarPerformancePeriod,label:string){
  return dates ? shortDate.format(new Date(p.startDate+'T12:00Z')) : (single?'Night ':'Period ')+label;
 }
 function count(c:PeriodSummary['countries'][number]|undefined,s:PeriodSummary){
  if(!c && !complete(s))return <td>—</td>;
  return <td>{number(c?.represented??0)}<small>{c?.nationality??0} / {c?.fallback??0}</small></td>;
 }
 return <details className="bar-country-comparison">
  <summary>Guest countries</summary>
  {!dates && <p className="policy">{barPeriodLabel(first,'A')} · {barPeriodLabel(second,'B')}</p>}
  {!comparable && <p>Country data covers {a.countryDays}/{a.nights} nights for {heading(first,'A')} and {b.countryDays}/{b.nights} for {heading(second,'B')}. Change requires complete periods of equal length.</p>}
  {!single && <p className="policy">Counts are daily observations, not distinct people.</p>}
  {rows.length ? <>
   <label><input type="checkbox"/> Show country sources</label>
   <p className="policy bar-country-key">Below each count, the first number is explicit nationality and the second is residence fallback. Change is {heading(second,'B')} minus {heading(first,'A')}.</p>
   <table aria-label="Guest counts by country">
    <thead><tr><th scope="col">Country</th>
     <th scope="col">{heading(first,'A')}</th><th scope="col">{heading(second,'B')}</th>
     <th scope="col">Change</th></tr></thead>
    <tbody>{rows.map(({key,name,x,y})=>{
     const change=(y?.represented??0)-(x?.represented??0);
     return <tr key={key}><th scope="row">{name}</th>{count(x,a)}{count(y,b)}
      <td>{comparable ? (change>0?'+':'')+number(change) : '—'}</td></tr>;
    })}</tbody>
   </table>
   <p className="policy">Counts cover in-house guests with a recorded country, regardless of bar visits.</p>
  </> : <p>No guest countries recorded for these dates.</p>}
 </details>;
}
export function BarPerformanceComparison({first,second}:{first:BarPerformancePeriod;second:BarPerformancePeriod}){
 const a=barPeriodSummary(first),b=barPeriodSummary(second);
 const rows:Array<[string,string,string]>=[
  ['Service-night sales',money(a.sales),money(b.sales)],['Sales per selected night',money(a.salesPerNight),money(b.salesPerNight)],['Finished checks',number(a.checks),number(b.checks)],['Checks per selected night',number(a.checksPerNight),number(b.checksPerNight)],['Sales per check · not per guest',money(a.ticket),money(b.ticket)],
  ['Sales per in-house guest-night',money(a.salesPerGuest),money(b.salesPerGuest)],
  ['Mean snapshot occupancy',`${pct(a.occupancy.value)} · ${coverage(a.occupancy)}`,`${pct(b.occupancy.value)} · ${coverage(b.occupancy)}`],['Mean in-house guests',`${number(a.guests.value)} · ${coverage(a.guests)}`,`${number(b.guests.value)} · ${coverage(b.guests)}`],['Mean arrivals',`${number(a.arrivals.value)} · ${coverage(a.arrivals)}`,`${number(b.arrivals.value)} · ${coverage(b.arrivals)}`],
  ['Mean 18:00–23:59 regional °C',`${number(a.weather.value)} · ${coverage(a.weather)} hours`,`${number(b.weather.value)} · ${coverage(b.weather)} hours`],['Net game taps · not purchases',`${number(a.taps)} · ${a.gameDays}/${a.nights} nights covered`,`${number(b.taps)} · ${b.gameDays}/${b.nights} nights covered`],['Taps per selected night',number(a.tapsPerNight),number(b.tapsPerNight)],
 ];
 return <section className="card" aria-label="Selected period comparison"><div className="cardhead"><h3>Your selected comparison</h3><span>Independent selection · same definitions</span></div>
  <div className="bar-performance-period-labels">{[[first,a,'A'],[second,b,'B']].map(([period,summary,label])=>{const p=period as BarPerformancePeriod,s=summary as ReturnType<typeof barPeriodSummary>,missing=p.days.filter(d=>d.net===null).map(d=>d.date);return <div key={String(label)}><b>{barPeriodLabel(p,String(label))}</b><p>{s.nights} selected night(s) · {s.coveredNights} fully covered</p>{missing.length>0&&<p className="bar-performance-warning">{barPeriodLabel(p,String(label))}: sales unavailable on {missing.join(', ')}. Unknown is not zero.</p>}</div>})}</div>
  {a.nights!==b.nights&&<p className="bar-performance-warning">Unequal ranges: compare per-night figures, not totals alone. Per-night sales/checks use all selected nights and remain unavailable if any selected night is incomplete.</p>}
  {barPeriodsOverlap(first,second)&&<p className="policy">These ranges overlap or are identical. They are not independent samples and their totals must not be added.</p>}
  <div className="bar-performance-table bar-performance-comparison-table"><table className="table"><thead><tr><th scope="col">Measure</th><th scope="col">{barPeriodLabel(first,'A')}</th><th scope="col">{barPeriodLabel(second,'B')}</th></tr></thead><tbody>{rows.map(([label,left,right])=><tr key={label}><th scope="row">{label}</th><td>{left}</td><td>{right}</td></tr>)}</tbody></table></div>
  <p className="policy">Sales use 07:00–06:59 service nights, not the POS calendar-day goal. Snapshot means use only available dated observations with their sample counts shown; they are not rooftop traffic. Weather means give each available hour equal weight and describe the airport, not the terrace.</p>
  <CountryComparison first={first} second={second} a={a} b={b}/>
  <details><summary>Planned staffing and activities</summary><div className="bar-performance-factor-columns">{[[first,a,'A'],[second,b,'B']].map(([period,summary,label])=>{const p=period as BarPerformancePeriod,s=summary as ReturnType<typeof barPeriodSummary>;return <div key={String(label)}><h4>{barPeriodLabel(p,String(label))}</h4>
   <h4>Published Front Desk + Bar plans · {s.rosterDays}/{s.nights} nights</h4>{p.days.map(d=><div key={d.date}><b>{d.date}</b>{d.roster===null?<p>Roster history unavailable.</p>:d.roster.length?<ul>{d.roster.map((r,i)=><li key={i}>{r.function} / {r.position} · {r.person} · {r.date} {r.start}–{r.end} (ends {r.endDate})</li>)}</ul>:<p>No retained published row; this does not prove no staff were present.</p>}</div>)}<p className="policy">Actual attendance and invitations are not established by a roster. Hourly overlap remains in each period’s service-hour detail.</p>
   <h4>Activity type and recorded outcome · {s.eventDays}/{s.nights} nights</h4>{p.days.map(d=><div key={d.date}><b>{d.date}</b>{d.events===null?<p>Event history unavailable.</p>:d.events.length?d.events.map((e,i)=><article key={i}><p><b>{e.title} · {e.type}</b> · {e.start}–{e.end} · Scheduled lead {e.lead||'unconfirmed'}</p><p>Recorded participants: unique {number(e.unique)}; average {number(e.average)}; peak {number(e.peak)}.</p><p style={{whiteSpace:'pre-line'}}>{e.notes||'No recorded debrief; outcome unknown.'}</p></article>):<p>No retained published event; no inference of absence.</p>}</div>)}<p className="policy">Debrief is attributed context, not a causal finding. Game taps and POS checks are separate measures. Neither period establishes that a staff action or nationality caused a sales difference.</p>
  </div>})}</div></details>
 </section>;
}
