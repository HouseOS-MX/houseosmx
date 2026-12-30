'use client';
import {useEffect,useState} from 'react';
import {activityWindow,type ActivityReport,type ActivityResult} from '@/domain/activity-performance';
import {shiftServiceDate} from '@/domain/reporting-period';
import s from './ActivityPerformance.module.css';

type Range=ActivityReport['range'];
type Kind='ACTIVITY'|'EVENT';
type Ranking=ActivityReport['rankings'][number];
const moneyFormat=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const money=(n:number)=>'MX$'+moneyFormat.format(n);
const day=(date:string)=>new Date(date+'T12:00Z');
const stamp=(date:string,options:Intl.DateTimeFormatOptions)=>day(date).toLocaleDateString('en-US',{timeZone:'UTC',...options});
const shortDate=(date:string)=>stamp(date,{month:'short',day:'numeric'});
const validDate=(date:string)=>/^20\d{2}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(day(date).getTime())&&day(date).toISOString().slice(0,10)===date;

function initialSelection(today:string){
 const query=new URLSearchParams(typeof window==='undefined'?'':new URL(window.location.href).search);
 const kind:Kind=query.get('report')==='EVENT'||query.get('activityKind')==='EVENT'?'EVENT':'ACTIVITY';
 const period=query.get('activityPeriod');
 const selected=query.get('activityDate')??'';
 const date=validDate(selected)&&selected<=today?selected:null;
 const lastWeek=shiftServiceDate(activityWindow('week',today).start,-7);
 const range:Range=period==='month'?'month':period==='weekEnding'&&date?'weekEnding':'week';
 return {range,kind,week:range!=='month'&&date?date:lastWeek,weekEnding:date??today,month:range==='month'&&date?date:today};
}

const value=(n:number|null)=>n===null?'Unrecorded':money(n);
const timing=(before:boolean|null)=>before===null?'':before?'Before start':'At or after start';
const localTime=(iso:string)=>new Date(iso).toLocaleString('en-GB',{timeZone:'America/Mexico_City',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

function EventResult({result,night,reason,restore}:{result:ActivityResult;night?:Ranking['events'][number];reason?:string;restore:string}){
 const {eventId,date,title,start,end,outcomes:o,money:m,desk}=result;
 const {execution,debrief}=o;
 const record=(open:boolean)=>{
  const url=new URL(window.location.href);
  if(open)url.searchParams.set('activityEvent',eventId);
  else if(url.searchParams.get('activityEvent')===eventId)url.searchParams.delete('activityEvent');
  else return;
  window.history.replaceState(window.history.state,'',url);
 };
 return <details className={'activity-result '+s.result} data-event-id={eventId} open={restore===eventId}
  onToggle={e=>record(e.currentTarget.open)}>
  <summary aria-label={'View results for '+title+' on '+date}>
   <b>{stamp(date,{weekday:'short',month:'short',day:'numeric'})}</b>
   <span>{!night&&<strong>{title}</strong>}{start&&end&&<small>{start}–{end}</small>}
    {night&&night.serviceDate!==date&&<small>Night of {shortDate(night.serviceDate)}</small>}
    {night?.shared&&<small>Shared night</small>}
   </span>
   {night?<b>{money(night.sales)}</b>:reason?<small>{reason}</small>:<small>Results</small>}
   <i aria-hidden="true"/>
  </summary>
  <div className={s.sheet}>
   <dl className={s.metrics}>
    <div><dt>Attendance</dt><dd>{o.participants??'Unrecorded'}</dd>
     {o.participationRatePct!==null&&<small>{o.participationRatePct}% participation</small>}
     {m&&m.spotsSold!==null&&<small>{m.spotsSold} sold{m.ticketPrice!==null?' at '+money(m.ticketPrice):''}</small>}
    </div>
    {m&&<>
     <div><dt>Event revenue</dt><dd>{value(m.totalRevenue??m.eventRevenue)}</dd>
      {m.totalRevenue!==null?<small>Event total</small>:m.eventRevenue!==null&&<small>Reported event revenue</small>}
      {m.eventBarRevenue!==null&&<small>Attributed Bar {money(m.eventBarRevenue)}{m.barSalesBasis==='GROSS_BEFORE_DISCOUNTS'?' gross':m.barSalesBasis?' net':''}</small>}
     </div>
     <div><dt>Costs</dt><dd>{value(m.actualCosts)}</dd>
      {m.commissionAmount!==null&&<small>Commission {money(m.commissionAmount)}{m.actualCosts!==null?' included':''}</small>}
     </div>
     <div><dt>Profit</dt><dd>{m.profit===null?'Unconfirmed':money(m.profit)}</dd>
      <small>{m.status==='AMBIGUOUS'?'Check conflicting records':m.profitBasis==='RECORDED'?'Recorded profit':m.profitBasis==='CALCULATED'?'Revenue less costs':'Needs verified totals'}</small>
     </div>
    </>}
    <div><dt>Preflight</dt><dd>{o.decision??'Unconfirmed'}</dd>
     {o.decisionAt&&<small>{[localTime(o.decisionAt),timing(o.beforeStart)].filter(Boolean).join(' · ')}</small>}
     {desk&&<small>Front Desk · {desk.checked}/{desk.total} checks{desk.beforeStart!==null?' · '+timing(desk.beforeStart):''}</small>}
    </div>
    <div><dt>Execution</dt><dd>{execution?execution.done+'/'+execution.total+' done':'Unrecorded'}</dd>
     {execution&&execution.blocked>0&&<small>{execution.blocked} blocked</small>}
    </div>
   </dl>
   <section className={s.notes}>
    <h4>Debrief</h4>
    {!debrief?'Unrecorded':<>
     <strong>{debrief.complete?'Complete':'Partial'}</strong>
     {Object.entries({'Worked':debrief.worked,'Improve':debrief.improve,'Unexpected':debrief.surprised,'Next change':debrief.nextChange,'Owner':debrief.improvementOwner})
      .map(([label,text])=>text&&<div key={label}><b>{label}</b> {text}</div>)}
    </>}
   </section>
   {m&&m.profit===null&&<details className={s.help}>
    <summary>How to confirm profit</summary>
    Use verified MXN actuals for “Total event revenue” and “Total event costs” including commission once, or “Event profit”. Use manual observation for this occurrence. Full-night bar sales stay separate.
   </details>}
   <a href={result.href}>Open Event Command <span aria-hidden="true">→</span></a>
  </div>
 </details>;
}

function ActivityRow({row,rank,label,peak,records,restore}:{row:Ranking;rank:number;label:string;peak:number;records:Map<string,ActivityResult>;restore:string}){
 const detailed=row.events.some(e=>e.eventId&&records.has(e.eventId));
 return <li>
  <details className={s.row} data-label={label} open={row.events.some(e=>e.eventId===restore)}>
   <summary className={s.rowGrid}>
    <span className={s.rank}>{rank}</span>
    <span className={s.name}><strong>{row.name}</strong>{label&&<span className={s.flag}>{label}</span>}</span>
    <span className={s.count}>{row.count}<span>{row.count===1?' night':' nights'}</span></span>
    <span className={s.revenue}><span>Total </span>{money(row.total)}</span>
    <span className={s.price}>{money(row.average)}</span>
    <span className={s.track} aria-hidden="true"><span style={{width:peak>0?100*Math.max(0,row.average)/peak+'%':'0%'}}/></span>
    <span className={s.arrow} aria-hidden="true"/>
   </summary>
   <div className={s.drill+(detailed?' '+s.expanded:'')}>
    {row.weekdays.length>1&&<div>
     <h4>Average by weekday</h4>
     <ul aria-label="Weekday averages">
      {row.weekdays.map(w=><li key={w.day}><b>{w.day}</b><span>{w.count} {w.count===1?'night':'nights'}</span><b>{money(w.average)}</b></li>)}
     </ul>
    </div>}
    <div>
     <h4>Full-night bar revenue</h4>
     {detailed?row.events.map(e=>{
      const result=records.get(e.eventId!);
      return result&&<EventResult key={result.eventId} result={result} night={e} restore={restore}/>;
     }):<>
     <ul aria-label="Full-night bar revenue">
      {row.events.map((event,i)=><li key={i}>
       <b>{stamp(event.date,{weekday:'short',month:'short',day:'numeric'})}</b>
       <span>{event.start}–{event.end}{event.serviceDate!==event.date&&' · Night of '+shortDate(event.serviceDate)}{event.shared&&' · Shared night'}</span><b>{money(event.sales)}</b>
      </li>)}
     </ul>
     </>}
    </div>
   </div>
  </details>
 </li>;
}

function Results({report,kind,select}:{report:ActivityReport;kind:Kind;select:(kind:Kind)=>void}){
 const {through,start,end,range}=report;
 const [restore]=useState(()=>new URL(window.location.href).searchParams.get('activityEvent')??'');
 const records=new Map(report.results?.map(e=>[e.eventId,e]));
 const dated=(key:Kind)=>report.results?.filter(e=>e.kind===key)??[];
 const operational=report.financial===false;
 const byKind=(key:Kind)=>report.rankings.filter(row=>(row.kind??'ACTIVITY')===key);
 const rankings=byKind(kind);
 const excluded=report.excluded.filter(row=>(row.kind??'ACTIVITY')===kind);
 const peak=rankings[0]?.average,low=rankings.at(-1)?.average;
 const shared=rankings.some(row=>row.events.some(e=>e.shared));
 const period=range==='month'?stamp(start,{month:'long',year:'numeric'}):shortDate(start)+' – '+stamp(end,{month:'short',day:'numeric',year:'numeric'});
 return <>
  <div className={s.period} aria-live="polite">
   <strong>{period}</strong>
   {through&&through<end&&<span>Through {shortDate(through)}</span>}
  </div>
  <div className={s.tabs} role="group" aria-label="Calendar type">
   {(['ACTIVITY','EVENT'] as const).map(key=><button type="button" key={key} aria-pressed={kind===key} onClick={()=>select(key)}>
    {key==='ACTIVITY'?'Activities':'Events'}<span aria-hidden="true">{report.results?dated(key).length:byKind(key).length}</span>
   </button>)}
  </div>
  {report.barUnavailable&&<p role="status">Bar sales unavailable. You can still review individual results.</p>}
  {operational&&dated(kind).length?dated(kind).map(result=><EventResult key={result.eventId} result={result} restore={restore}/>):rankings.length?<>
   {shared&&<p className={s.shared}>Shared nights count once per activity or event.</p>}
   <div className={s.rowGrid+' '+s.heading}>
    <span>#</span><span>{kind==='ACTIVITY'?'Activity':'Event'}</span><span>Nights</span><span>Total bar revenue</span><span>Avg / night</span>
   </div>
   <ol key={kind} className={s.list} aria-label="Activity rankings">
    {rankings.map(row=>{
     const rank=rankings.findIndex(r=>r.average===row.average)+1;
     const label=rankings.length===1?'':peak===low?'Tied':row.average===peak?'Highest':row.average===low?'Lowest':'';
     return <ActivityRow key={row.name} row={row} rank={rank} peak={peak} label={label} records={records} restore={restore}/>;
    })}
   </ol>
  </>:excluded.length?null:<p role="status">{!through?'No closed days in this period yet.':kind==='ACTIVITY'?'No activities for this period.':'No events for this period.'}</p>}
  {excluded.length>0&&<details key={kind} className={s.excluded} aria-label="Excluded events" open={!rankings.length||excluded.some(e=>e.eventId===restore)}>
   <summary>{excluded.length} excluded from ranking</summary>
   {excluded.map((event,i)=>{
    const result=event.eventId&&records.get(event.eventId);
    return result?<EventResult key={result.eventId} result={result} reason={event.reason} restore={restore}/>:<div key={i}><span>{shortDate(event.date)}</span><strong>{event.name}</strong><span>{event.reason}</span></div>})}
  </details>}
 </>;
}

export function ActivityPerformance({today}:{today:string}){
 const [selection,setSelection]=useState(()=>initialSelection(today));
 const [revision,refresh]=useState(0);
 const [result,setResult]=useState<{key:string;report?:ActivityReport;error?:string}>();
 const {range,kind}=selection,date=selection[range],key=[range,date,revision].join('/');
 const {start,end}=activityWindow(range,date);
 const priorDay=shiftServiceDate(start,-1);
 const previous=validDate(priorDay)?(range==='weekEnding'?priorDay:activityWindow(range,priorDay).start):null;
 const next=shiftServiceDate(end,range==='weekEnding'?7:1);
 const change=(value:string)=>{if(validDate(value)&&value<=today)setSelection({...selection,[range]:value})};
 const current=result?.key===key?result:undefined;
 useEffect(()=>{
  const url=new URL(window.location.href);
  if(url.searchParams.get('activityKind')!==kind||url.searchParams.get('activityPeriod')!==range||url.searchParams.get('activityDate')!==date)url.searchParams.delete('activityEvent');
  url.searchParams.set('report','ACTIVITY_PERFORMANCE');
  url.searchParams.set('activityPeriod',range);
  url.searchParams.set('activityDate',date);
  url.searchParams.set('activityKind',kind);
  window.history.replaceState(window.history.state,'',url);
 },[range,date,kind]);
 useEffect(()=>{
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),45000);
  let live=true;
  async function load(){
   try{
    const response=await fetch('/api/reports/activity-performance?'+new URLSearchParams({range,date,details:'1'}),{cache:'no-store',signal:controller.signal});
    const body=await response.json() as ActivityReport|{ok:false;error:string};
    if(!body.ok){
     if(live)setResult({key,error:body.error||'Activity Performance unavailable.'});
     return;
    }
    if(!response.ok||body.range!==range||body.start!==start||body.end!==end||!Array.isArray(body.rankings)||!Array.isArray(body.excluded))throw Error();
    if(live)setResult({key,report:body});
   }catch{
    if(live)setResult({key,error:'Could not load Activity Performance. Please refresh.'});
   }finally{clearTimeout(timeout)}
  }
  void load();
  return ()=>{live=false;clearTimeout(timeout);controller.abort()};
 },[range,date,start,end,key]);

 return <section className={s.report} aria-label="Activity Performance">
  <header className={s.header}>
   <div><h2>Activity Performance</h2><p>{current?.report?.financial===false?'Select a date for event results':'Ranked by average net bar revenue per night · 7 am to 7 am, Mexico City'}</p></div>
   <button type="button" className="btn" onClick={()=>refresh(v=>v+1)} disabled={!current}>Refresh</button>
  </header>
  <div className={s.controls}>
   <div className={s.toggle} role="group" aria-label="Report period">
    {(['week','month'] as const).map(value=><button type="button" key={value} aria-pressed={(range==='weekEnding'?'week':range)===value} onClick={()=>setSelection({...selection,range:value})}>{value==='week'?'Week':'Month'}</button>)}
   </div>
   <div className={s.navigate}>
    <button type="button" className="btn" onClick={()=>previous&&change(previous)} disabled={!previous}>Previous</button>
    <input type="date" aria-label={range==='weekEnding'?'Week ending':'Activity date'} min="2000-01-01" value={date} max={today} onChange={e=>change(e.target.value)}/>
    <button type="button" className="btn" onClick={()=>change(next)} disabled={next>today}>Next</button>
   </div>
   <button type="button" className={'btn '+s.now} onClick={()=>range==='weekEnding'?setSelection({...selection,range:'week',week:today}):change(today)}>This {range==='weekEnding'?'week':range}</button>
  </div>
  {!current?<p role="status">Loading activities…</p>:current.report?<Results key={key+kind} report={current.report} kind={kind} select={value=>setSelection({...selection,kind:value})}/>:<p role="alert">{current.error}</p>}
 </section>;
}
