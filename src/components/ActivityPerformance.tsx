'use client';
import {useEffect,useState} from 'react';
import {activityWindow,type ActivityReport} from '@/domain/activity-performance';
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
 const kind:Kind=query.get('activityKind')==='EVENT'?'EVENT':'ACTIVITY';
 const range:Range=query.get('activityPeriod')==='month'?'month':'week';
 const selected=query.get('activityDate')??'';
 const date=validDate(selected)&&selected<=today?selected:null;
 const lastWeek=shiftServiceDate(activityWindow('week',today).start,-7);
 return {range,kind,week:range==='week'&&date?date:lastWeek,month:range==='month'&&date?date:today};
}

function ActivityRow({row,rank,label,peak}:{row:Ranking;rank:number;label:string;peak:number}){
 return <li>
  <details className={s.row} data-label={label}>
   <summary className={s.rowGrid}>
    <span className={s.rank}>{rank}</span>
    <span className={s.name}><strong>{row.name}</strong>{label&&<span className={s.flag}>{label}</span>}</span>
    <span className={s.count}>{row.count}<span>{row.count===1?' event':' events'}</span></span>
    <span className={s.hour}>{money(row.perHour)}<span> / hr</span></span>
    <span className={s.price}>{money(row.average)}</span>
    <span className={s.track} aria-hidden="true"><span style={{width:peak>0?100*Math.max(0,row.average)/peak+'%':'0%'}}/></span>
    <span className={s.arrow} aria-hidden="true"/>
   </summary>
   <div className={s.drill}>
    {row.weekdays.length>1&&<div>
     <h4>Average by weekday</h4>
     <ul aria-label="Weekday averages">
      {row.weekdays.map(w=><li key={w.day}><b>{w.day}</b><span>{w.count} {w.count===1?'event':'events'}</span><b>{money(w.average)}</b></li>)}
     </ul>
    </div>}
    <div>
     <h4>Event sales</h4>
     <ul aria-label="Event sales">
      {row.events.map((event,i)=><li key={i}>
       <b>{stamp(event.date,{weekday:'short',month:'short',day:'numeric'})}</b>
       <span>{event.start}–{event.end}</span><b>{money(event.sales)}</b>
      </li>)}
     </ul>
     {row.count>1&&<div className={s.total}>Total <b>{money(row.total)}</b></div>}
    </div>
   </div>
  </details>
 </li>;
}

function Results({report,kind,select}:{report:ActivityReport;kind:Kind;select:(kind:Kind)=>void}){
 const {through,start,end,range}=report;
 const byKind=(key:Kind)=>report.rankings.filter(row=>(row.kind??'ACTIVITY')===key);
 const rankings=byKind(kind);
 const excluded=report.excluded.filter(row=>(row.kind??'ACTIVITY')===kind);
 const peak=rankings[0]?.average,low=rankings.at(-1)?.average;
 const period=range==='month'?stamp(start,{month:'long',year:'numeric'}):shortDate(start)+' – '+stamp(end,{month:'short',day:'numeric',year:'numeric'});
 return <>
  <div className={s.period} aria-live="polite">
   <strong>{period}</strong>
   {through&&through<end&&<span>Through {shortDate(through)}</span>}
  </div>
  <div className={s.tabs} role="group" aria-label="Calendar type">
   {(['ACTIVITY','EVENT'] as const).map(key=><button type="button" key={key} aria-pressed={kind===key} onClick={()=>select(key)}>
    {key==='ACTIVITY'?'Activities':'Events'}<span aria-hidden="true">{byKind(key).length}</span>
   </button>)}
  </div>
  {rankings.length?<>
   <div className={s.rowGrid+' '+s.heading}>
    <span>#</span><span>{kind==='ACTIVITY'?'Activity':'Event'}</span><span>Events</span><span>Per hour</span><span>Avg / event</span>
   </div>
   <ol key={kind} className={s.list} aria-label="Activity rankings">
    {rankings.map(row=>{
     const rank=rankings.findIndex(r=>r.average===row.average)+1;
     const label=rankings.length===1?'':peak===low?'Tied':row.average===peak?'Highest':row.average===low?'Lowest':'';
     return <ActivityRow key={row.name} row={row} rank={rank} peak={peak} label={label}/>;
    })}
   </ol>
  </>:<p role="status">{!through?'No closed days in this period yet.':kind==='ACTIVITY'?'No activities to rank for this period.':'No events to rank for this period.'}</p>}
  {excluded.length>0&&<details className={s.excluded} aria-label="Excluded events">
   <summary>{excluded.length} excluded</summary>
   {excluded.map((event,i)=><div key={i}><span>{shortDate(event.date)}</span><strong>{event.name}</strong><span>{event.reason}</span></div>)}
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
 const previous=validDate(priorDay)?activityWindow(range,priorDay).start:null;
 const next=shiftServiceDate(end,1);
 const change=(value:string)=>{if(validDate(value)&&value<=today)setSelection({...selection,[range]:value})};
 const current=result?.key===key?result:undefined;
 useEffect(()=>{
  const url=new URL(window.location.href);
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
    const response=await fetch('/api/reports/activity-performance?'+new URLSearchParams({range,date}),{cache:'no-store',signal:controller.signal});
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
   <div><h2>Activity Performance</h2><p>Net Bar sales during scheduled hours</p></div>
   <button type="button" className="btn" onClick={()=>refresh(v=>v+1)} disabled={!current}>Refresh</button>
  </header>
  <div className={s.controls}>
   <div className={s.toggle} role="group" aria-label="Report period">
    {(['week','month'] as const).map(value=><button type="button" key={value} aria-pressed={range===value} onClick={()=>setSelection({...selection,range:value})}>{value==='week'?'Week':'Month'}</button>)}
   </div>
   <div className={s.navigate}>
    <button type="button" className="btn" onClick={()=>previous&&change(previous)} disabled={!previous}>Previous</button>
    <input type="date" aria-label="Activity date" min="2000-01-01" value={date} max={today} onChange={e=>change(e.target.value)}/>
    <button type="button" className="btn" onClick={()=>change(next)} disabled={next>today}>Next</button>
   </div>
   <button type="button" className={'btn '+s.now} onClick={()=>change(today)}>This {range}</button>
  </div>
  {!current?<p role="status">Loading activities…</p>:current.report?<Results key={key} report={current.report} kind={kind} select={value=>setSelection({...selection,kind:value})}/>:<p role="alert">{current.error}</p>}
 </section>;
}
