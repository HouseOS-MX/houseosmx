import {analyzePeriods} from '@/domain/bar-night-analysis';
import {barPeriodSummary,barPeriodsOverlap} from '@/domain/bar-performance-comparison';
import {barRound,barTotal,type BarPerformancePeriod as Period} from '@/domain/bar-performance-report';

const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const cents=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=(n:number)=>'MX$'+(Number.isInteger(barRound(n))?fmt:cents).format(n);
const change=(n:number)=> (n<0?'−':n>0?'+':'')+money(Math.abs(n));
const date=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const dates=(p:Period)=>date(p.startDate)+(p.startDate===p.endDate?'':' – '+date(p.endDate));
const clock=(h:number)=>String(h%24).padStart(2,'0')+':00';
const pair=(a:number|null,b:number|null,format:(n:number)=>string=fmt.format)=>
 [a,b].map(n=>n==null?'—':format(n)).join(' → ');
const pct=(n:number)=>fmt.format(n)+'%';
const plans=(p:Period)=>barTotal(p.days,d=>d.roster?.filter(s=>s.function==='Bar').length??null);
const events=(p:Period)=>p.days.some(d=>d.events===null)?'—':
 [...new Set(p.days.flatMap(d=>d.events!.map(e=>e.title)))].join(', ')||'None listed';
type Analysis=NonNullable<ReturnType<typeof analyzePeriods>>;
type Row=[string,number|null,number|null,('money'|'count'|'sales'|'percent')?];

function Measures({label,rows,headings}:{label:string;rows:Row[];headings:[string,string]}){
 return <table className="bar-analysis-table" aria-label={label}>
  <thead><tr><th scope="col">{label}</th><th scope="col">{headings[0]}</th><th scope="col">{headings[1]}</th><th scope="col">Change</th></tr></thead>
  <tbody>{rows.map(([name,a,b,kind='money'])=>{
   const value=(n:number|null)=>n===null?'—':kind==='count'?fmt.format(n):kind==='percent'?pct(n):money(n);
   const delta=a===null||b===null?null:barRound(b-a);
   const sign=delta===null||!delta?'':delta>0?'+':'−';
   const diff=delta===null?'—':kind==='money'?change(delta):
    kind==='sales'&&a!>0 ? sign+(Math.abs(b!-a!)/a!*100).toFixed(1)+'%' :
    kind==='sales'?change(delta):sign+fmt.format(Math.abs(delta))+(kind==='percent'?' pp':'');
   const color=kind!=='count'&&kind!=='percent'&&delta ? (delta>0?'bar-analysis-gain':'bar-analysis-loss'):'';
   return <tr key={name}><th scope="row">{name}</th><td>{value(a)}</td><td>{value(b)}</td><td className={color}>{diff}</td></tr>;
  })}</tbody>
 </table>;
}

function CheckStory({data,base}:{data:Analysis;base:string}){
 const {checksA:a,checksB:b,volume,ticketImpact}=data;
 if(!a||!b)return <p>Paying and zero-peso checks could not be separated reliably.</p>;
 const paid=b.paid-a.paid;
 const ticket=a.ticket!==null && b.ticket!==null ? barRound(b.ticket-a.ticket) : null;
 const direction=(v:number)=>v>0?'rose':v<0?'fell':'held steady';
 return <>
  <p>Paying checks {direction(paid)} ({pair(a.paid,b.paid)}){ticket!==null &&
   <>, and average spend per paying check {direction(ticket)} ({pair(a.ticket,b.ticket,money)})</>}.
   {a.zero!==b.zero && <> Zero-peso checks went from {fmt.format(a.zero)} to {fmt.format(b.zero)}.</>}</p>
  {volume!==null && ticketImpact!==null && volume!==0 && ticketImpact!==0 &&
   <p className="bar-analysis-note">At {base}’s average, the change in paying checks accounts for {change(volume)}. The change in spend per check accounts for {change(ticketImpact)}.</p>}
 </>;
}

function Products({title,rows,unit}:{title:string;rows:Analysis['up'];unit:string}){
 if(!rows.length)return null;
 return <div><h4>{title}</h4>
  {rows.map(p=><div className="bar-analysis-row" key={p.name}>
   <span>{p.name}<small>{pair(p.before.units,p.after.units)} paid units{unit}</small></span><b>{change(p.delta)}</b>
  </div>)}
 </div>;
}

export function BarNightAnalysis({first,second}:{first:Period;second:Period}){
 const range=first.startDate!==first.endDate||second.startDate!==second.endDate;
 const same=first.startDate===second.startDate&&first.endDate===second.endDate;
 const data=analyzePeriods(first,second);
 if(same || !data)return <section className="card" aria-label="Performance analysis">
  <h3>Performance analysis</h3><p>{same?'Choose two different '+(range?'periods':'nights')+' to see what changed.':
   'A full comparison needs complete hourly sales for both '+(range?'periods':'nights')+'. Available figures are shown below.'}</p>
 </section>;
 const {delta,up,down,strongest:w,missing,gapA,gapB,perNight,salesA,salesB,checksA,checksB,bigDay}=data;
 const zeroDifference=checksA && checksB ? barRound(checksB.zero-checksA.zero) : 0;
 const finishedDifference=barRound((data.finishedB??0)-(data.finishedA??0));
 const explainChecks=zeroDifference*finishedDifference>0 && Math.abs(zeroDifference)>Math.abs(finishedDifference)/2 &&
  Math.abs(zeroDifference)<=Math.abs(finishedDifference);
 const unit=perNight?' per night':'';
 const label=range?'Period':'Night';
 const headings:[string,string]=[label+' A',label+' B'];
 const focus=(delta<0?down:up)[0];
 const driver=data.categories.find(c=>c.delta*delta>0);
 const mix=data.categories.find(c=>c.delta*delta<0);
 const offered=focus && focus.before.units>0 && focus.after.units>0;
 const x=barPeriodSummary(first),y=barPeriodSummary(second);
 const airport=(s:typeof x)=>s.weather.covered===6*s.nights?s.weather.value:null;
 const country=(s:typeof x)=>s.countryDays===s.nights && s.countries[0] ? s.countries[0].name+' ('+s.countries[0].represented+')' : '—';
 const windowLabel=w && clock(w.hour)+'–'+clock(w.hour+2);
 const avg=(n:number|null,s:typeof x)=>n===null?null:n/(perNight?s.nights:1);
 const complete=(s:typeof x['guests'])=>s.covered===s.total?s.value:null;
 const special=data.categories.find(c=>c.name.toLowerCase()==='apapacho classics and specials');
 const share=(key:'before'|'after')=>{
  const itemNet=data.categories.reduce((n,c)=>n+c[key].net,0);
  return special && itemNet>0?100*special[key].net/itemNet:null;
 };
 const metrics:Row[]=[
  ['Bar sales',salesA,salesB,'sales'],
  ['Finished checks',data.finishedA,data.finishedB,'count'],
  ['Zero-peso checks',checksA?.zero??null,checksB?.zero??null,'count'],
  ['Paying checks',checksA?.paid??null,checksB?.paid??null,'count'],
  ['Average including zero-peso checks',x.ticket,y.ticket,'sales'],
  ['Average paying check',checksA?.ticket??null,checksB?.ticket??null,'sales'],
  [range?'Mean in-house guests':'In-house guests',complete(x.guests),complete(y.guests),'count'],
  [range?'Sales per guest-night':'Sales per in-house guest',x.salesPerGuest,y.salesPerGuest,'sales']
 ];
 if(special)metrics.push(['Classics & specials share of matched items',share('before'),share('after'),'percent']);
 return <section className="card bar-analysis" aria-label="Performance analysis">
  <div className="cardhead"><h3>Performance analysis</h3><span>A · {dates(first)} → B · {dates(second)}</span></div>
  <h2>{delta===0?'Sales were equal'+unit:<>{label} B sold {money(Math.abs(delta))} {delta>0?'more':'less'}{unit}{salesA>0 && <> ({(Math.abs(delta)/salesA*100).toFixed(1)}%)</>}</>}</h2>
  {range && <p>{x.nights} vs {y.nights} service nights. {perNight?'Sales, checks, units and operating counts are nightly averages. The weekday mix can differ.':'Sales and check counts cover both full selections.'}</p>}
  {barPeriodsOverlap(first,second)&&<p className="bar-performance-warning">The periods overlap. Shared nights are included in both.</p>}
  <CheckStory data={data} base={headings[0]}/>
  {explainChecks && <p>Zero-peso checks account for <b>{fmt.format(Math.abs(zeroDifference))} of the {fmt.format(Math.abs(finishedDifference))} {finishedDifference<0?'fewer':'additional'} checks{unit}</b>.</p>}
  {driver && <p><b>{driver.name}</b> {delta>0?'added':'lost'} {money(Math.abs(driver.delta))}{unit} in comparable hours{mix && <>, while {mix.name} moved the other way ({change(mix.delta)})</>}.</p>}
  <Measures label={'Key figures'+unit} rows={metrics} headings={headings}/>
  {bigDay && <p><b>Largest change on matching weekdays</b> · {date(bigDay.before)} → {date(bigDay.after)} · {change(bigDay.delta)}</p>}
  <div className="bar-analysis-grid">
   <div><h4>Biggest two-hour swing{unit}</h4>
    {w ? <><b>{windowLabel} · {change(w.delta)}</b>
     <p>{pair(w.before,w.after,money)} during these hours. The other hours combined changed by {change(barRound(delta-w.delta))}{unit}.</p></> :
     <p>No net change in any two-hour window.</p>}
    {!!data.timeBands.length && <Measures label="Time · CDMX" headings={headings} rows={data.timeBands.map(t=>[clock(t.from)+'–'+clock(t.to),t.before,t.after])}/>}
   </div>
   <div><h4>Sales mix{unit}</h4>
    {data.categories.length ? <Measures label="Category" headings={headings} rows={data.categories.map(c=>[c.name,c.before.net,c.after.net])}/> : <p>No comparable item sales recorded.</p>}
    {missing>0 && <p className="bar-analysis-note">Product comparison excludes {missing} {missing===1?'hour':'hours'} {perNight?'across every selected night':'from both selections'} with incomplete item detail ({pair(data.unmatchedA,data.unmatchedB,money)} in sales{unit}). Bar sales include them.</p>}
    {(gapA!==0||gapB!==0) && <p className="bar-analysis-note">Check totals minus product lines for comparable hours · {pair(gapA,gapB,money)}{unit}. This difference is unallocated.</p>}
   </div>
   <Products title="Biggest product gains" rows={up} unit={unit}/>
   <Products title="Biggest product declines" rows={down} unit={unit}/>
  </div>
  <h4>What else changed?</h4>
  <div className="bar-analysis-context">{[
    ['Occupancy',pair(complete(x.occupancy),complete(y.occupancy),pct)],
    ['Scheduled bar shifts'+unit,pair(avg(plans(first),x),avg(plans(second),y))],
    ['Activities and events',events(first)+' → '+events(second)],
    ['Game taps'+unit,pair(avg(x.taps,x),avg(y.taps,y))],
    ['Airport °C · 18:00–23:59',pair(airport(x),airport(y))]
  ].map(([name,value])=><div className="bar-analysis-row" key={name}><span>{name}</span><b>{value}</b></div>)}</div>
  <p className="bar-analysis-next"><b>What to check next</b> {w && <>Review orders between {clock(w.hour)} and {clock(w.hour+2)}. </>}{delta!==0 && focus
   ? <>{delta>0?'Ask the team what helped sell ':'Check stock and availability for '}{focus.name} {range?'during Period B':'on Night B'}. {focus.after.units!==focus.before.units
     ? <>Paid units{unit} went from {fmt.format(focus.before.units)} to {fmt.format(focus.after.units)}.</>
     : <>Paid units held steady. Compare prices and discounts.</>} {offered && <>Net sales per paid unit · {pair(focus.before.net/focus.before.units,focus.after.net/focus.after.units,money)}.</>}</>
   : w ? <>Check whether the same pattern holds on matching weekdays.</>
   : <>Compare another {range?'period':'night'} before drawing conclusions.</>}</p>
  <details><summary>Operating context · A → B</summary>
   <p>Largest guest country group{range?' by daily observations':''} · {country(x)} → {country(y)}</p>
   <p>Recorded discounts{unit} · {pair(avg(barTotal(first.days,d=>d.discounts),x),avg(barTotal(second.days,d=>d.discounts),y),money)}</p>
   <p className="bar-analysis-note">A dash means incomplete data. Staffing is planned. Guest counts cover the house. These comparisons alone cannot establish cause.</p>
  </details>
 </section>;
}
