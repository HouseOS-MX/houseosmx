import {analyzeNights} from '@/domain/bar-night-analysis';
import {barPeriodSummary} from '@/domain/bar-performance-comparison';
import {barRound,type BarReportDay, type BarPerformancePeriod} from '@/domain/bar-performance-report';

const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const money=(n:number)=>'MX$'+fmt.format(n);
const change=(n:number)=> (n<0?'−':n>0?'+':'')+money(Math.abs(n));
const date=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const clock=(h:number)=>String(h%24).padStart(2,'0')+':00';
const pair=(a:number|null,b:number|null,format:(n:number)=>string=fmt.format)=>
 [a,b].map(n=>n==null?'—':format(n)).join(' → ');
const pct=(n:number)=>fmt.format(n)+'%';
const plans=(d:BarReportDay)=>d.roster?.filter(s=>s.function==='Bar').length??null;
const events=(d:BarReportDay)=>d.events===null?'—':d.events.map(e=>e.title).join(', ')||'None listed';
type Analysis=NonNullable<ReturnType<typeof analyzeNights>>;

function CheckStory({data}:{data:Analysis}){
 const {checksA:a,checksB:b,volume,ticketImpact}=data;
 if(!a||!b)return <p>Paying and zero-peso checks could not be separated reliably.</p>;
 const paid=b.paid-a.paid;
 const ticket=a.ticket!==null && b.ticket!==null ? barRound(b.ticket-a.ticket) : null;
 const direction=(v:number)=>v>0?'rose':v<0?'fell':'held steady';
 return <>
  <p>Paying checks {direction(paid)} ({a.paid} → {b.paid}){ticket!==null &&
   <>, and average spend per paying check {direction(ticket)} ({pair(a.ticket,b.ticket,money)})</>}.
   {' '}Zero-peso checks went from {a.zero} to {b.zero}.</p>
  {volume!==null && ticketImpact!==null && (volume!==0 || ticketImpact!==0) &&
   <p className="policy">At Night A’s average, the change in paying checks accounts for {change(volume)}. The change in spend per check accounts for {change(ticketImpact)}.</p>}
 </>;
}

function Products({title,rows}:{title:string;rows:Analysis['up']}){
 if(!rows.length)return null;
 return <div><h4>{title}</h4>
  {rows.map(p=><div className="bar-analysis-row" key={p.name}>
   <span>{p.name}<small>{pair(p.before.units,p.after.units)} paid units</small></span><b>{change(p.delta)}</b>
  </div>)}
 </div>;
}

export function BarNightAnalysis({first,second}:{first:BarPerformancePeriod;second:BarPerformancePeriod}){
 if(first.startDate!==first.endDate||second.startDate!==second.endDate)return null;
 const a=first.days[0],b=second.days[0];
 const data=a&&b&&analyzeNights(a,b);
 if(first.startDate===second.startDate || !data)return <section className="card" aria-label="Performance analysis">
  <h3>Performance analysis</h3><p>{first.startDate===second.startDate?'Choose two different nights to see what changed.':'A full comparison needs complete hourly sales for both nights. Available figures are shown below.'}</p>
 </section>;
 const {delta,up,down,strongest:w,missing,gapA,gapB}=data;
 const categories=data.categories.filter(c=>c.delta!==0);
 const focus=(delta<0?down:up)[0];
 const driver=categories.find(c=>c.delta*delta>0);
 const mix=categories.find(c=>c.delta*delta<0);
 const offered=focus && focus.before.units>0 && focus.after.units>0;
 const x=barPeriodSummary(first),y=barPeriodSummary(second);
 const airport=(s:typeof x)=>s.weather.covered===6?s.weather.value:null;
 const country=(s:typeof x)=>s.countries[0] ? s.countries[0].name+' ('+s.countries[0].represented+')' : '—';
 const windowLabel=w && clock(w.hour)+'–'+clock(w.hour+2);
 return <section className="card bar-analysis" aria-label="Performance analysis">
  <div className="cardhead"><h3>Performance analysis</h3><span>A · {date(a.date)} → B · {date(b.date)}</span></div>
  <h2>{delta===0?'Sales were equal':<>Night B sold {money(Math.abs(delta))} {delta>0?'more':'less'}{a.net!>0 && <> ({(Math.abs(delta)/a.net!*100).toFixed(1)}%)</>}</>}</h2>
  <p><b>{pair(a.net,b.net,money)}</b> · {pair(a.checks,b.checks)} finished checks</p>
  <CheckStory data={data}/>
  {driver && <p><b>{driver.name}</b> {delta>0?'added':'lost'} {money(Math.abs(driver.delta))} in comparable hours{mix && <>, while {mix.name} moved the other way ({change(mix.delta)})</>}.</p>}
  <div className="bar-analysis-grid">
   <div><h4>Biggest two-hour swing</h4>
    {w ? <><b>{windowLabel} · {change(w.delta)}</b>
     <p>{pair(w.before,w.after,money)} during these hours. The rest of the night combined changed by {change(barRound(delta-w.delta))}.</p></> :
     <p>No net change in any two-hour window.</p>}
   </div>
   <div><h4>Sales mix</h4>
    {categories.slice(0,4).map(c=><div key={c.name} className="bar-analysis-row"><span>{c.name}</span><b>{change(c.delta)}</b></div>)}
    {!categories.length && <p>{data.categories.length?'Category sales were unchanged across comparable hours.':'No comparable item sales recorded.'}</p>}
   </div>
   <Products title="Biggest product gains" rows={up}/>
   <Products title="Biggest product declines" rows={down}/>
  </div>
  {missing>0 && <p className="policy">Product comparison excludes {missing} {missing===1?'hour':'hours'} from both nights with incomplete item detail ({pair(data.unmatchedA,data.unmatchedB,money)} in sales). Night totals include them.</p>}
  {(gapA!==0||gapB!==0) && <p className="policy">Check totals minus product lines for comparable hours · {pair(gapA,gapB,money)}. This difference is unallocated.</p>}
  <p className="bar-analysis-next"><b>What to check next</b> {delta!==0 && focus
   ? <>{delta>0?'Ask the team what helped sell ':'Check stock and availability for '}{focus.name} on Night B. {focus.after.units!==focus.before.units
     ? <>Paid units went from {focus.before.units} to {focus.after.units}.</>
     : <>Paid units held steady. Compare prices and discounts.</>} {offered && <>Net sales per paid unit · {pair(focus.before.net/focus.before.units,focus.after.net/focus.after.units,money)}.</>}</>
   : w ? <>Compare service and orders during {windowLabel} with another matching weekday.</>
   : <>Compare another night before drawing conclusions.</>}</p>
  <details><summary>Operating context · A → B</summary>
   <div className="bar-analysis-context">{[
    ['In-house guests',pair(a.guests,b.guests)],['Sales per in-house guest',pair(x.salesPerGuest,y.salesPerGuest,money)],
    ['Occupancy',pair(a.occupancy,b.occupancy,pct)],['Largest guest country group',country(x)+' → '+country(y)],
    ['Scheduled bar shifts',pair(plans(a),plans(b))],['Activities and events',events(a)+' → '+events(b)],
    ['Game taps',pair(a.taps,b.taps)],['Airport °C · 18:00–23:59',pair(airport(x),airport(y))],
    ['Recorded discounts',pair(a.discounts,b.discounts,money)]
   ].map(([label,value])=><div className="bar-analysis-row" key={label}><span>{label}</span><b>{value}</b></div>)}</div>
   <p className="policy">A dash means incomplete data. Staffing is planned. Guest counts cover the house. These comparisons alone cannot establish cause.</p>
  </details>
 </section>;
}
