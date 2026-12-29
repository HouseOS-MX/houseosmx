'use client';
import {useEffect,useState} from 'react';
import {shiftServiceDate} from '@/domain/reporting-period';
import {learningCsv,learningRanges,learningRows,learningSections,learningSummary,sectionKeys,
  type LearningItem,type LearningPeriod,type LearningReport,type LearningRange} from '@/domain/learning-report';
import css from './learning.module.css';

type Choice={period:LearningPeriod;date:string};
const display=(date:string)=>new Date(date+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const caption=(r:LearningRange)=>r.from===r.to?display(r.to):display(r.from)+' – '+display(r.to);
function initial(today:string):Choice{
  const q=new URLSearchParams(typeof window==='undefined'?'':window.location.search);
  const period=q.get('learningPeriod')==='month'?'month':'week';
  const date=q.get('learningDate')??shiftServiceDate(today,-1);
  try{
    const {current}=learningRanges(period,date,today);
    return {period,date:period==='week'?date:current.from};
  }catch{return {period,date:''}}
}
function offset({period,date}:Choice,direction:number){
  if(period==='week')return shiftServiceDate(date,direction*7);
  const d=new Date(date.slice(0,7)+'-01T12:00Z');
  d.setUTCMonth(d.getUTCMonth()+direction);
  return d.toISOString().slice(0,10);
}

function Finding({item}:{item:LearningItem}){
  const hasEvidence=!!(item.evidence?.length||item.links?.length);
  return <article className={css.row} data-tone={item.tone}>
    <div><h4>{item.title}</h4>
      {item.detail&&<p>{item.detail}</p>}
      {item.action&&<p className={css.action}>{item.action}</p>}
    </div>
    <div className={css.metric}>{item.value&&<strong>{item.value}</strong>}
      {item.prior&&<span>Previous · {item.prior}</span>}</div>
    {hasEvidence&&<details className={css.evidence}>
      <summary>View evidence</summary>
      {!!item.evidence?.length&&<ul>{item.evidence.map((line,i)=><li key={i}>{line}</li>)}</ul>}
      <div className={css.links}>{item.links?.map((link,i)=>
        <a key={i} href={link.href}>{link.label} ↗</a>)}</div>
    </details>}
  </article>;
}

function Exports({report}:{report:LearningReport}){
  const [message,setMessage]=useState('');
  async function copy(){
    try{await navigator.clipboard.writeText(learningSummary(report));setMessage('Summary copied.')}
    catch{setMessage('Could not copy. Try the CSV download.')}
  }
  function save(format:'csv'|'json'){
    const csv=format==='csv';
    const contents=csv?'\uFEFF'+learningCsv(report):JSON.stringify({current:report.current,previous:report.previous,
      asOf:report.asOf,findings:learningRows(report).map(([section,title,value,prior,detail,action])=>
        ({section,title,value,prior,detail,action}))},null,2);
    const a=document.createElement('a');
    a.download='learning-'+report.current.from+'-'+report.current.to+'.'+format;
    a.href=URL.createObjectURL(new Blob([contents],{type:csv?'text/csv;charset=utf-8':'application/json'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    setMessage(format.toUpperCase()+' download requested.');
  }
  return <div className={css.exports}>
    <button className="btn" onClick={()=>void copy()}>Copy summary</button>
    <button className="btn" onClick={()=>save('csv')}>CSV</button>
    <button className="btn" onClick={()=>save('json')}>JSON</button>
    <button className="btn" onClick={()=>window.print()}>Print</button>
    <span role="status">{message}</span>
  </div>;
}

function Results({report}:{report:LearningReport}){
  const visible=sectionKeys.filter(k=>report.parts[k].length);
  if(!visible.length)return <p role="status">No learning sources are available with your current report permissions.</p>;
  return <>
    <div className={css.dates}><strong>{caption(report.current)}</strong>
      <span>Compared with {caption(report.previous)} · Mexico City</span></div>
    <nav className={css.index} aria-label="Learning sections">
      {visible.map(k=><a key={k} href={'#learning-'+k}>{learningSections[k]}</a>)}
    </nav>
    {visible.map(key=><section className={css.group} key={key} id={'learning-'+key}>
      <h3>{learningSections[key]}</h3>
      {report.parts[key].map((item,i)=><Finding item={item} key={i}/>)}
    </section>)}
    <p className={css.note}>Shows data available to your role. Partial periods include only confirmed records.</p>
    {report.canExport&&<Exports report={report}/>}
  </>;
}

export function LearningReportView({today}:{today:string}){
  const [choice,choose]=useState(()=>initial(today));
  const {period,date}=choice;
  const [retry,refresh]=useState(0);
  const [response,setResponse]=useState<{key:string;report?:LearningReport;error?:string}>();
  const last=shiftServiceDate(today,-1),weekly=period==='week';
  const key=[period,date,today,retry].join('/');
  let valid=false;
  try{learningRanges(period,date,today);valid=true}catch{/* Keep the input editable. */}
  const next=valid?offset(choice,1):'';
  const data=response?.key===key?response:null;
  useEffect(()=>{
    if(!valid)return;
    const url=new URL(window.location.href);
    url.searchParams.set('report','LEARNING');
    url.searchParams.set('learningPeriod',period);
    url.searchParams.set('learningDate',date);
    window.history.replaceState(window.history.state,'',url);
    const controller=new AbortController();
    async function read(){
      try{
        const r=await fetch('/api/reports/learning?'+new URLSearchParams({range:period,date}),
          {cache:'no-store',signal:controller.signal});
        const result=await r.json();
        if(controller.signal.aborted)return;
        if(!r.ok||!result?.ok){
          setResponse({key,error:result?.error||'Could not load the Learning Report. Please refresh.'});return;
        }
        const expected=learningRanges(period,date,today);
        if(result.period!==period||result.current?.from!==expected.current.from||result.current?.to!==expected.current.to||
           !sectionKeys.every(k=>Array.isArray(result.parts?.[k])))throw Error();
        setResponse({key,report:result});
      }catch{if(!controller.signal.aborted)setResponse({key,error:'Could not confirm this period. Please refresh.'})}
    }
    void read();
    return ()=>controller.abort();
  },[period,date,key,today,valid]);
  function switchTo(p:LearningPeriod){
    const source=valid?learningRanges(period,date,today).current.to:last;
    choose({period:p,date:p==='week'?source:source.slice(0,7)+'-01'});
  }
  return <div className={css.root}>
    <div className={css.top}><h2>Learning Report</h2>
      <button className="btn" onClick={()=>refresh(n=>n+1)}>Refresh</button></div>
    <div className={css.controls}>
      <div className={css.toggle}>{(['week','month'] as const).map(p=>
        <button key={p} aria-pressed={p===period} onClick={()=>switchTo(p)}>{p==='week'?'Week':'Month'}</button>)}</div>
      <label>{weekly?'Week ending':'Month'}
        <input aria-label={weekly?'Week ending':'Month'} key={period} type={weekly?'date':'month'} min={weekly?'2000-01-01':'2000-01'}
          max={weekly?last:last.slice(0,7)} value={weekly?date:date.slice(0,7)}
          onChange={e=>choose({period,date:weekly||!e.target.value?e.target.value:e.target.value+'-01'})}/>
      </label>
      <div className={css.steps}>
        <button className="btn" disabled={!valid||offset(choice,-1)<'2000-01-01'} onClick={()=>choose({period,date:offset(choice,-1)})}>Previous</button>
        <button className="btn" disabled={!valid||next>last} onClick={()=>choose({period,date:next})}>Next</button>
        <button className="btn" onClick={()=>choose({period,date:weekly?last:last.slice(0,7)+'-01'})}>Latest</button>
      </div>
    </div>
    {!valid?<p role="alert">Choose a period through yesterday or select Latest.</p>:
      data?.error?<p role="alert">{data.error}</p>:data?.report?<Results key={key} report={data.report}/>:
        <p role="status">Checking saved records…</p>}
  </div>;
}
