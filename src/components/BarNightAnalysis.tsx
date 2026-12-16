import {BarSalesLines} from './BarSalesLines';
import {compareActivity,Teams} from './BarActivityResults';
import {BarOperatingStory,rainSignal} from './BarOperatingStory';
import {CounterHeadline} from './BarCounterAnalysis';
import {analyzePeriods,incompleteBarDates} from '@/domain/bar-night-analysis';
import {barPeriodSummary,barPeriodsOverlap} from '@/domain/bar-performance-comparison';
import {barRound,barTotal,type BarPerformancePeriod as Period} from '@/domain/bar-performance-report';

const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const cents=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=(n:number)=>'MX$'+(Number.isInteger(barRound(n))?fmt:cents).format(n);
const change=(n:number)=> (n<0?'−':n>0?'+':'')+money(Math.abs(n));
const date=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const dates=(p:Period)=>date(p.startDate)+(p.startDate===p.endDate?'':' – '+date(p.endDate));
function shortPeriod(p:Period,year:boolean){
 const label=(d:string)=>year?date(d):date(d).split(',')[0];
 if(p.startDate===p.endDate)return label(p.startDate);
 if(!year&&p.startDate.slice(0,7)===p.endDate.slice(0,7))return label(p.startDate)+'–'+Number(p.endDate.slice(-2));
 return label(p.startDate)+' – '+label(p.endDate);
}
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
   return <tr key={name}><th scope="row">{name}</th><td data-col={headings[0]}>{value(a)}</td><td data-col={headings[1]}>{value(b)}</td><td data-col="Change" className={color}>{diff}</td></tr>;
  })}</tbody>
 </table>;
}

function salesDriver(data:Analysis){
 const {checksA:a,checksB:b,volume,ticketImpact,delta}=data;
 if(!a||!b)return 'The saved checks do not reliably separate paid orders from zero-peso checks. We can compare sales, but cannot tell how much came from order count or spending per order.';
 if(!a.paid&&!b.paid)return 'Neither selection recorded a paying check. There is no average paying check to compare.';
 if(!a.paid||!b.paid)return 'Only '+(!a.paid?'B':'A')+' recorded paying checks. We need paying checks on both sides to compare average spending.';
 if(volume===null||ticketImpact===null||a.ticket===null||b.ticket===null)return 'The average paying check is unavailable.';
 if(!delta)return volume===0?'Paying check count and average spend were steady.':'The change in paying checks offset the change in average spend.';
 if((b.paid-a.paid)*(b.ticket-a.ticket)<0){
  if(delta>0)return b.ticket>a.ticket?'Higher spending per paying check more than made up for fewer paying checks.':'The increase in paying checks outweighed the lower spend per check.';
  return b.ticket<a.ticket?'There were more paying checks, but average spending fell enough to bring sales down.':'Higher spending per paying check could not make up for fewer paying checks.';
 }
 if(b.paid===a.paid)return 'The number of paying checks held steady. The difference came from average spend.';
 if(b.ticket===a.ticket)return 'Average spending held steady. The difference came from the number of paying checks.';
 const main=Math.abs(ticketImpact)-Math.abs(volume);
 return 'Paying checks and average spend both '+(delta>0?'rose':'fell')+
  (main===0?' and contributed equally to the change.':'. '+(main>0?'Average spend':'The number of paying checks')+' accounted for more of the sales change.');
}

function movement(a:number,b:number,format:(n:number)=>string=fmt.format){
 return format(a)===format(b)?'held at '+format(a):'went from '+format(a)+' to '+format(b);
}

function ManagementRead({data,first,second}:{data:Analysis;first:Period;second:Period}){
 const {delta,volume,ticketImpact,perNight,strongest:w,windowProduct,checksA,checksB}=data;
 const unit=perNight?' per night':'';
 const a=barPeriodSummary(first),b=barPeriodSummary(second);
 const normalized=a.salesPerGuest!=null&&b.salesPerGuest!=null?barRound(b.salesPerGuest-a.salesPerGuest):null;
 const aligned=w&&w.delta*delta>0;
 const share=w&&aligned?Math.abs(w.delta/delta)*100:0;
 const item=data.categories.find(c=>c.delta*delta>0);
 const activity=compareActivity(first.days,second.days);
 const spend=volume!=null&&ticketImpact!=null&&Math.abs(ticketImpact)>Math.abs(volume);
 return <div className="bar-management">
  {volume!=null&&ticketImpact!=null&&checksA&&checksB&&<p>
   {delta!==0&&volume!==0&&ticketImpact!==0&&Math.sign(volume)===Math.sign(ticketImpact)?
    <>Of the {money(Math.abs(delta))} {delta>0?'gain':'decline'}{unit}, <b>{money(Math.abs(spend?ticketImpact:volume))} ({fmt.format(Math.abs((spend?ticketImpact:volume)/delta)*100)}%)</b> came from {spend?'spend per paying check':'the number of paying checks'}. The other {money(Math.abs(spend?volume:ticketImpact))} came from {spend?'the number of paying checks':'spend per paying check'}. </>:
    <>The change in paying orders contributed {change(volume)}{unit} and the change in spending per order contributed {change(ticketImpact)}{unit}. </>}
   {normalized!=null&&delta!==0&&<> Sales per {first.days.length+second.days.length>2?'guest-night':'in-house guest'} changed by <b>{change(normalized)}</b>.
    {normalized*delta>0?' The difference persists after allowing for house size.':' The overall trend does not hold per guest.'}</>}
  </p>}
  {w&&<p><b>{clock(w.hour)}–{clock(w.hour+2)}</b> had the biggest swing. Sales went from {money(w.before)} to {money(w.after)}{unit} ({change(w.delta)}{unit}).
   {aligned&&share<=100&&<> That accounts for {fmt.format(share)}% of the net change.</>}
   {(!aligned||share>100)&&<> The other hours combined contributed {change(barRound(delta-w.delta))}{unit}.</>}
   {windowProduct&&<> In that window, {windowProduct.name} changed by {change(windowProduct.delta)}{unit}.</>}
   {item&&<> Across hours with matched product detail, <b>{item.name}</b> led the {delta>0?'increase':'decline'} ({change(item.delta)}{unit}).</>}
  </p>}
  {activity&&<p>{activity}</p>}
  <p>{rainSignal(first.days,second.days)}</p>
  {delta!==0&&<p><b>Where to start</b> · {spend?
   'Check what guests ordered per paying check. Compare rounds, substitutions and discounts'+(item?' for '+item.name:'')+'.':
   volume==null?'Review the paid and zero-peso receipts before comparing average spend.':
   'Start with the change in paying orders. Compare activity attendance and when guests started ordering.'}
   {' '}Ask Front Desk how they introduced the evening and ask Bar what guests requested{w?' between '+clock(w.hour)+' and '+clock(w.hour+2):''}. The roster shows scheduled coverage only.</p>}
 </div>;
}

function CheckStory({data,base}:{data:Analysis;base:string}){
 const {checksA:a,checksB:b,volume,ticketImpact,perNight,finishedA,finishedB}=data;
 if(!a||!b)return null;
 const unit=perNight?' per night':'';
 const zeros=barRound(b.zero-a.zero);
 const finished=finishedA===null||finishedB===null?0:barRound(finishedB-finishedA);
 const explain=zeros*finished>0 && Math.abs(zeros)>Math.abs(finished)/2 && Math.abs(zeros)<=Math.abs(finished);
 return <p>Paying checks{unit} {movement(a.paid,b.paid)}.
  {a.ticket!==null && b.ticket!==null && <> The average paying check {movement(a.ticket,b.ticket,money)}.</>}
  {explain ? <> Zero-peso checks account for <b>{fmt.format(Math.abs(zeros))} of the {fmt.format(Math.abs(finished))} {finished<0?'fewer':'additional'} checks{unit}</b>.</> :
   zeros!==0 && <> Zero-peso checks{unit} went from {fmt.format(a.zero)} to {fmt.format(b.zero)}.</>}
  {volume!==null && ticketImpact!==null && volume!==0 && ticketImpact!==0 &&
   <> Using the average check for {base}, the change in paying checks was worth {change(volume)}{unit}. The change in spend per paying check accounted for {change(ticketImpact)}{unit}.</>}
 </p>;
}

function coverageNote(p:Period){
 const missing=incompleteBarDates(p);
 if(!missing.length)return null;
 return missing.slice(0,3).map(date).join(', ')+(missing.length>3?' and '+(missing.length-3)+' more':'');
}

function Products({title,rows,unit}:{title:string;rows:Analysis['up'];unit:string}){
 if(!rows.length)return null;
 return <div><h4>{title}</h4>
  {rows.map(p=><div className="bar-analysis-row" key={p.name}>
   <span>{p.name}<small>{pair(p.before.units,p.after.units)} paid units{unit}</small></span><b>{change(p.delta)}</b>
  </div>)}
 </div>;
}

export function SelectedSummary({period}:{period:Period}){
 const x=barPeriodSummary(period);
 return <section className="card bar-analysis" aria-label="Selected sales summary">
  <h2>Executive Takeaway</h2>
  <p className="bar-lead">{dates(period)} · {x.sales===null||coverageNote(period)?'Sales coverage is incomplete.':<>Bar sales were <b>{money(x.sales)}</b>{x.checks!==null&&<> across {fmt.format(x.checks)} finished checks</>}.</>}</p>
  <p>Matching weekdays are unavailable. Choose Load saved report to try again, or select comparison dates.</p>
 </section>;
}

export function BarNightAnalysis({first,second,automatic=false}:{first:Period;second:Period;automatic?:boolean}){
 const range=first.startDate!==first.endDate||second.startDate!==second.endDate;
 const same=first.startDate===second.startDate&&first.endDate===second.endDate;
 const data=analyzePeriods(first,second);
 const historical=[...first.days,...second.days].some(d=>d.basis==='RETAINED_STUDY');
 const header=<><div className="cardhead"><h3>Performance analysis</h3><span>{automatic?'Previous matching weekdays':'A'} · {dates(first)} → {automatic?'Selected':'B'} · {dates(second)}</span></div>{historical&&<p className="bar-performance-warning">This comparison includes a frozen historical study. Current receipts could not be confirmed.</p>}</>;
 if(same || !data){
  const gaps=same?[]:[coverageNote(first),coverageNote(second)].filter(Boolean);
  return <section className="card bar-analysis" aria-label="Performance analysis">
   {header}
   <div className="bar-takeaway">
    <h2>Executive Takeaway</h2>
    {same?<><p>Both selections cover the same {range?'period':'night'}. Comparing them would repeat the same sales.</p>
     <p>Choose two different {range?'periods':'nights'} and load the report again to see what changed.</p></>:
     <><p>A full comparison needs complete hourly sales for both {range?'periods':'nights'}.</p>
      <p>{gaps.length?'Hourly sales are incomplete or do not add up for '+gaps.join(' and ')+'.':'The saved dates do not match both selections.'} Missing hours could change which {range?'period':'night'} performed better. The available figures appear below.</p>
      <p>Check the saved receipts for those dates before drawing conclusions. A service night includes sales through 06:59 the next morning.</p></>}
    {automatic&&!coverageNote(second)&&<p>Selected sales · <b>{money(barPeriodSummary(second).sales!)}</b></p>}
    {!same&&<BarOperatingStory first={first} second={second}/>}
    {!same&&<CounterHeadline first={first} second={second}/>}
   </div>
  </section>;
 }
 const {delta,up,down,strongest:w,missing,gapA,gapB,perNight,salesA,salesB,checksA,checksB,bigDay}=data;
 const unit=perNight?' per night':'';
 const year=new Set([first.startDate,first.endDate,second.startDate,second.endDate].map(d=>d.slice(0,4))).size>1;
 const headings:[string,string]=[shortPeriod(first,year),shortPeriod(second,year)];
 const driver=data.categories.find(c=>c.delta*delta>0);
 const focus=driver?(delta<0?down:up)[0]:undefined;
 const mix=data.categories.find(c=>c.delta*delta<0);
 const offered=focus && focus.before.units>0 && focus.after.units>0;
 const x=barPeriodSummary(first),y=barPeriodSummary(second);
 const airport=(s:typeof x)=>s.weather.covered===6*s.nights?s.weather.value:null;
 const country=(s:typeof x)=>s.countryDays===s.nights && s.countries[0] ? s.countries[0].name+' ('+s.countries[0].represented+')' : '—';
 const windowLabel=w && clock(w.hour)+'–'+clock(w.hour+2);
 const avg=(n:number|null,s:typeof x)=>n===null?null:n/(perNight?s.nights:1);
 const complete=(s:typeof x['guests'])=>s.covered===s.total?s.value:null;
 const shiftsA=avg(plans(first),x),shiftsB=avg(plans(second),y);
 const tapsA=avg(x.taps,x),tapsB=avg(y.taps,y);
 const special=data.categories.find(c=>c.name.toLowerCase()==='apapacho classics and specials');
 const share=(key:'before'|'after')=>{
  const itemNet=data.categories.reduce((n,c)=>n+c[key].net,0);
  return special && itemNet>0?100*special[key].net/itemNet:null;
 };
 const {basketA,basketB,unitEffect,mixEffect,daily,windowProduct}=data;
 const aligned=daily.length>0;
 const gains=daily.filter(d=>d.delta>0).length;
 const firstTwo=aligned&&daily.length>2?barRound(daily[0].delta+daily[1].delta):0;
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
 if(basketA&&basketB)metrics.push(
  ['Paid units · matched hours',basketA.units,basketB.units,'count'],
  ['Sales per paid unit · matched hours',basketA.average,basketB.average,'sales']);
 if(special)metrics.push(['Classics & specials share of matched items',share('before'),share('after'),'percent']);
 return <section className="card bar-analysis" aria-label="Performance analysis">
  {header}
  <div className="bar-takeaway">
   <h2>Executive Takeaway</h2>
   <p className="bar-lead"><strong>{delta===0?'Sales were equal'+unit:<>{headings[1]} · We sold {money(Math.abs(delta))} {delta>0?'more':'less'}{unit}{salesA>0 && <> ({(Math.abs(delta)/salesA*100).toFixed(1)}%)</>}</>}.</strong> {salesDriver(data)}</p>
   {range && <p className="bar-analysis-note">{x.nights} vs {y.nights} service nights. {perNight?'Sales, checks, units and operating counts are nightly averages. The weekday mix can differ.':'Sales and check counts cover both full selections.'}</p>}
   {barPeriodsOverlap(first,second)&&<p className="bar-performance-warning">The periods overlap. Shared nights are included in both.</p>}
   <ManagementRead data={data} first={first} second={second}/>
   <BarSalesLines points={data.hourlySales} labels={headings} perNight={perNight}/>
   <div className="bar-brief bar-coverage">
    <Teams days={first.days} label={headings[0]}/>
    <Teams days={second.days} label={headings[1]}/>
   </div>
   <div className="bar-brief">
    <div className="bar-highlights">
     <div><span>Bar sales{unit}</span><b>{pair(salesA,salesB,money)}</b></div>
     <div><span>Average paying check</span><b>{checksA?.ticket==null&&checksB?.ticket==null?'Unavailable':pair(checksA?.ticket??null,checksB?.ticket??null,money)}</b></div>
     <div><span>{range?'Sales per guest-night':'Sales per in-house guest'}</span><b>{x.salesPerGuest===null&&y.salesPerGuest===null?'Unavailable':pair(x.salesPerGuest,y.salesPerGuest,money)}</b></div>
    </div>
    <CounterHeadline first={first} second={second}/>
   </div>
   <div className="bar-stories">
   <div><h4>Checks and spending</h4>
   <CheckStory data={data} base={headings[0]}/>
   {x.salesPerGuest!==null && y.salesPerGuest!==null && <p>{range?'Average in-house guest count':'In-house guest count'} {movement(x.guests.value!,y.guests.value!)}. Sales per {range?'guest-night':'in-house guest'} {movement(x.salesPerGuest,y.salesPerGuest,money)}.
    {delta!==0 && barRound(y.salesPerGuest-x.salesPerGuest)*delta>0 && <> Sales were still {delta>0?'higher':'lower'} after accounting for how many guests stayed.</>}</p>}
   {!checksA||!checksB?<p>Use the sales totals until the split between paying and zero-peso checks is available.</p>:null}
   </div>
   {(basketA&&basketB||driver||delta!==0)&&<div><h4>Products and prices</h4>
   {basketA&&basketB&&unitEffect!==null&&mixEffect!==null&&<p>
    In hours with product detail on both sides, paid units{unit} {movement(basketA.units,basketB.units)} and
    sales per paid unit {movement(basketA.average,basketB.average,money)}.
    {unitEffect!==0&&<> At the average price for {headings[0]}, the change in units accounted for <b>{change(unitEffect)}</b>{unit}.</>}
    {mixEffect!==0&&<> The mix of items, prices and discounts accounts for <b>{change(mixEffect)}</b>{unit}.</>}
   </p>}
   {driver ? <p>{!basketA||!basketB?'In hours with item details on both sides, ':''}<b>{driver.name}</b> had the largest {delta>0?'gain':'decline'} at {change(driver.delta)}{unit}{mix && <>, while {mix.name} moved the other way ({change(mix.delta)}{unit})</>}.
    {focus && <> The biggest individual {delta>0?'gain':'decline'} was {focus.name} ({change(focus.delta)}{unit}). Paid units{unit} {movement(focus.before.units,focus.after.units)}.</>}
    {(missing>0||gapA!==0||gapB!==0) && <> The item breakdown covers only part of the sales comparison.</>}</p> :
    delta!==0 && <p>The available product lines do not explain the sales change.</p>}
   </div>}
   <div><h4>When sales changed</h4>
   {w ? <p>The largest two-hour change was <b>{windowLabel}</b> ({change(w.delta)}{unit}). {barRound(delta-w.delta)===0?'The remaining hours added up to the same sales on both sides.':'Across the rest of the service night, the difference was '+change(barRound(delta-w.delta))+unit+'.'}
    </p> : <p>No two-hour window showed a net change.</p>}
   {w&&windowProduct&&<p>During {windowLabel}, <b>{windowProduct.name}</b> had the biggest {w.delta>0?'gain':'decline'} in item sales ({change(windowProduct.delta)}{unit}). Paid units{unit} {movement(windowProduct.before.units,windowProduct.after.units)}.</p>}
   </div>
   {(aligned||bigDay)&&<div><h4>Matching weekdays</h4>
   {aligned&&<p>{gains===daily.length?'Sales rose on every matching weekday.':daily.every(d=>d.delta<0)?'Sales fell on every matching weekday.':
    'Of '+daily.length+' matching weekdays, sales rose on '+gains+', fell on '+daily.filter(d=>d.delta<0).length+' and held steady on '+daily.filter(d=>!d.delta).length+'.'}
    {firstTwo*delta>0&&Math.abs(firstTwo)<=Math.abs(delta)&&<> The first two nights accounted for {pct(barRound(100*firstTwo/delta))} of the net {delta>0?'increase':'decrease'} ({change(firstTwo)}).</>}</p>}
   {bigDay && <p><b>Largest change on matching weekdays</b> · {date(bigDay.before)} to {date(bigDay.after)} ({change(bigDay.delta)}). From 22:00 to close, sales {movement(bigDay.lateA,bigDay.lateB,money)}.
    {bigDay.zeroA!=null&&bigDay.zeroB!=null&&<> Zero-peso checks for the full night {movement(bigDay.zeroA,bigDay.zeroB)}.</>}</p>}
   </div>}
   {shiftsA!==null && shiftsB!==null && tapsA!==null && tapsB!==null &&
    <div><h4>Staffing and counter use</h4><p>Scheduled bar shifts{unit} {movement(shiftsA,shiftsB)}, and Drink Counter entries{unit} {movement(tapsA,tapsB)}. These figures alone cannot tell us why sales {delta?'changed':'held steady'}.</p></div>}
   </div>
   <BarOperatingStory first={first} second={second} summarized/>
   <p className="bar-analysis-next"><b>What to check next</b>
    {w && <>Review orders from {clock(w.hour)} to {clock(w.hour+2)} on the selected dates. </>}
    {focus ? <>{focus.after.units===focus.before.units ? <>Paid units of {focus.name} held steady. Compare prices and discounts.</> :
     focus.after.units>focus.before.units ? <>Ask the team whether recommendations or larger rounds helped sell more {focus.name}. {w && 'Check whether those orders coincided with the biggest swing.'}</> :
     <>Ask the team whether {focus.name} was available throughout service and check for substitutions or price changes.</>}
     {offered && <> Net sales per paid unit {movement(focus.before.net/focus.before.units,focus.after.net/focus.after.units,money)}.</>}</> :
     delta===0 && !w ? 'Compare another pair of dates to see whether this pattern repeats.' : 'Compare item availability, discounts and staffing for the same hours before drawing conclusions.'}
   </p>
  </div>
  <nav className="bar-jumps" aria-label="Report sections"><a href="#bar-drivers">Hours and products</a><a href="#drink-counter">Drink Counter</a><a href="#bar-comparison">Guests, staff and activities</a><a href="#bar-evidence">Hourly records</a></nav>
  <Measures label={'Key figures'+unit} rows={metrics} headings={headings}/>
  {aligned&&<details><summary>Sales by matching weekday</summary>
   <Measures label="Service nights" headings={headings} rows={daily.map(d=>[date(d.before)+' → '+date(d.after),d.salesA,d.salesB])}/>
   {daily.map(d=>d.driver&&<p key={d.after}><b>{date(d.after)} · {clock(d.driver.from)}–{clock(d.driver.to)}</b> · {d.driver.item.name} {change(d.driver.item.delta)} ({pair(d.driver.item.before.units,d.driver.item.after.units)} paid units).</p>)}
   <p className="bar-analysis-note">Each example shows the largest item change in the direction of that day’s sales movement, across time bands with matching product detail.</p>
  </details>}
  <div id="bar-drivers" className="bar-analysis-grid">
   <div><h4>Biggest two-hour swing{unit}</h4>
    {w ? <><b>{windowLabel} · {change(w.delta)}</b>
     <p>{pair(w.before,w.after,money)} during these hours. The other hours combined changed by {change(barRound(delta-w.delta))}{unit}.</p></> :
     <p>No net change in any two-hour window.</p>}
    {!!data.timeBands.length && <Measures label="Time · CDMX" headings={headings} rows={data.timeBands.map(t=>[clock(t.from)+'–'+clock(t.to),t.before,t.after])}/>}
   </div>
   <div><h4>Sales mix{unit}</h4>
    {data.categories.length ? <>{driver&&<p><b>{driver.name}</b> · {change(driver.delta)}{unit}</p>}<Measures label="Category" headings={headings} rows={data.categories.map(c=>[c.name,c.before.net,c.after.net])}/></> : <p>No comparable item sales recorded.</p>}
    {missing>0 && <p className="bar-analysis-note">Product comparison excludes {missing} {missing===1?'hour':'hours'} {perNight?'across every selected night':'from both selections'} with incomplete item detail ({pair(data.unmatchedA,data.unmatchedB,money)} in sales{unit}). Bar sales include them.</p>}
    {(gapA!==0||gapB!==0) && <p className="bar-analysis-note">Check totals minus product lines for comparable hours · {pair(gapA,gapB,money)}{unit}. This difference is unallocated.</p>}
   </div>
   <Products title="Biggest product gains" rows={up} unit={unit}/>
   <Products title="Biggest product declines" rows={down} unit={unit}/>
  </div>
  <h4>What else changed?</h4>
  <div className="bar-analysis-context">{[
    ['Occupancy',pair(complete(x.occupancy),complete(y.occupancy),pct)],
    ['Scheduled bar shifts'+unit,pair(shiftsA,shiftsB)],
    ['Activities and events',events(first)+' → '+events(second)],
    ['Drink Counter entries'+unit,pair(tapsA,tapsB)],
    ['Airport °C · 18:00–23:59',pair(airport(x),airport(y))]
  ].map(([name,value])=><div className="bar-analysis-row" key={name}><span>{name}</span><b>{value}</b></div>)}</div>
  <details><summary>Operating context · A → B</summary>
   <p>Largest guest country group{range?' by daily observations':''} · {country(x)} → {country(y)}</p>
   <p>Recorded discounts{unit} · {pair(avg(barTotal(first.days,d=>d.discounts),x),avg(barTotal(second.days,d=>d.discounts),y),money)}</p>
   <p className="bar-analysis-note">A dash means incomplete data. Staffing is planned. Guest counts cover the house. These comparisons alone cannot establish cause.</p>
  </details>
 </section>;
}
