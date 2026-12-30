'use client';
import {useEffect,useRef,useState} from 'react';
import {monthName,ownerMonthPattern,type EomMetric,type EomSection,type OwnerReport,type OwnerReportResponse} from '@/domain/owner-eom';
import css from './owner-eom.module.css';

function Metric({metric}:{metric:EomMetric}){
  return <div>
    <dt>{metric.label}</dt>
    <dd>{metric.value}{metric.partial&&metric.value!=='Unavailable'&&<small>Partial</small>}</dd>
    {metric.note&&<dd className={css.note}>{metric.note}</dd>}
  </div>;
}

const summaryIds=['revenue','profit','operations','learning'] as const;
function Detail({report}:{report:OwnerReport}){
  const [expanded,setExpanded]=useState<string[]>([]);
  const rows=report.sections;
  const summary=summaryIds.map(id=>rows.find(s=>s.id===id)!);
  const recs=rows.flatMap(row=>(row.recommendations??[]).map(item=>({...item,section:row.title})));
  const all=expanded.length===rows.length;
  const partial=rows.some(s=>s.headline.partial||s.metrics.some(m=>m.partial));
  const jump=(id:string)=>{
    const target=document.getElementById('eom-'+id);
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'start'});
  };
  const show=(id:string)=>{
    setExpanded(list=>list.includes(id)?list:[...list,id]);
    requestAnimationFrame(()=>jump(id));
  };
  return <>
    <div className={css.hero}>
      <div className={css.eyebrow}>Apapacho · {monthName(report.period)} · MXN</div>
      <div className={css.summary}>
        {summary.map(({id,headline:m})=><button type="button" key={id} onClick={()=>show(id)} aria-controls={'eom-details-'+id}>
          <span>{m.label} <span aria-hidden="true">↓</span></span>
          <strong>{m.value}</strong>
          {m.partial&&m.value!=='Unavailable'&&<small>Partial</small>}
        </button>)}
      </div>
      <div className={css.foot}>
        <span>Accounting closed · Version {report.version}</span>
        {recs.length>0&&<button type="button" onClick={()=>jump('actions')}>{recs.length} {recs.length===1?'recommendation':'recommendations'} ↓</button>}
      </div>
    </div>
    <div className={css.subhead}>
      <h3>Month in detail</h3>
      <button type="button" className="btn" onClick={()=>setExpanded(all?[]:rows.map(r=>r.id))}>{all?'Collapse all':'Expand all'}</button>
    </div>
    <p className={css.notice}>The P&amp;L uses signed accounting figures. Other sections use saved records for this month.
      {partial&&' Open incomplete sections to see coverage.'}</p>
    {rows.map(({title,id,headline,metrics,source}:EomSection)=>{
      const open=expanded.includes(id);
      const gap=headline.partial||metrics.some(m=>m.partial);
      return <section className={css.row} key={id}>
        <h4><button type="button" className={css.toggle} aria-expanded={open} id={'eom-'+id}
          aria-controls={'eom-details-'+id}
          onClick={()=>setExpanded(ids=>open?ids.filter(x=>x!==id):[...ids,id])}>
          <span>{title}{gap&&<small>Incomplete</small>}</span>
          <span className={css.short}>{headline.label!==title&&<span>{headline.label} </span>}{headline.value}</span>
          <span className={css.sign} aria-hidden="true">{open?'−':'+'}</span>
        </button></h4>
        <div className={css.details} id={'eom-details-'+id} hidden={!open}>
          <dl>{[headline,...metrics].map((metric,i)=><Metric key={i} metric={metric}/>)}</dl>
          <p>{source}</p>
        </div>
      </section>;
    })}
    <section className={css.actions}>
      <h3 id="eom-actions" tabIndex={-1}>Recommendations</h3>
      {recs.length?recs.map((item,i)=><article key={i}>
        <div className={css.eyebrow}>{item.section}</div>
        <h4>{item.finding}</h4>
        <dl>{[['Evidence',item.evidence],['Impact',item.impact],['Action',item.action]].map(([label,value])=>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </article>):<p>No recommendations supported by the available records for this month.</p>}
    </section>
  </>;
}

function saveSelection(period:string|null){
  const url=new URL(window.location.href);
  if(period)url.searchParams.set('eomMonth',period);
  else url.searchParams.delete('eomMonth');
  window.history.replaceState(window.history.state,'',url);
}
export function OwnerEom({canPrint,previousMonth}:{canPrint:boolean;previousMonth:string}){
  const [selection,select]=useState(()=>({
    month:typeof window==='undefined'?null:new URL(window.location.href).searchParams.get('eomMonth'),revision:0,
  }));
  const [response,setResponse]=useState<OwnerReportResponse|{ok:false;error:string}>();
  const lastPeriod=useRef<string|null>(null);
  const request=(month:string|null)=>{
    setResponse(undefined);
    saveSelection(month);
    select(s=>({month,revision:s.revision+1}));
  };
  useEffect(()=>{
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),60000);
    let active=true;
    async function read(){
      const {month}=selection;
      try{
        const res=await fetch('/api/reports/owner-eom'+(month===null?'':'?period='+encodeURIComponent(month)),{cache:'no-store',signal:controller.signal});
        const data:OwnerReportResponse|{ok:false;error:string}=await res.json();
        if(!active)return;
        if(!data.ok){setResponse(data);return;}
        if(!res.ok||!Array.isArray(data.periods)||data.report&&month!==null&&data.report.period!==month)throw Error();
        lastPeriod.current=data.report?.period??null;
        if(data.report)saveSelection(data.report.period);
        setResponse(data);
      }catch{if(active)setResponse({ok:false,error:'Could not load Owner EOM. Refresh to try again.'})}
      finally{clearTimeout(timeout)}
    }
    void read();
    return ()=>{active=false;controller.abort();clearTimeout(timeout)};
  },[selection]);
  const data=response?.ok?response:null;
  const report=data?.report;
  const selected=selection.month;
  const valid=selected!==null&&ownerMonthPattern.test(selected);
  return <section className={css.report} aria-label="Owner EOM">
    <header className={css.header}>
      <h2>Owner EOM</h2>
      <div className={css.controls}>
        {!!data?.periods.length&&<select aria-label="Closed month" value={report?.period??''} onChange={e=>request(e.target.value)}>
          {!report&&<option disabled value="">Choose a closed month</option>}
          {data.periods.map(month=><option key={month} value={month}>{monthName(month)}</option>)}
        </select>}
        <button type="button" className="btn" disabled={!response} onClick={()=>request(selected??lastPeriod.current)}>Refresh</button>
        {report&&canPrint&&<button type="button" className="btn primary" onClick={()=>window.print()}>Print / Save PDF</button>}
      </div>
    </header>
    {!response?<p role="status">Checking Accounting close and monthly records…</p>:
      !response.ok?<div role="alert"><p>{response.error}</p>{selected!==null&&<button type="button" className="btn" onClick={()=>request(null)}>Latest closed month</button>}</div>:
      report?<Detail key={report.period} report={report}/>:
      <div className={css.empty} role="status">
        <h3>{valid?monthName(selected)+' is not closed':'No closed month yet'}</h3>
        <p>Owner EOM uses the latest version signed off by Accounting. Provisional and reopened months stay out until closed.</p>
        <a href={'/operations/money?tab=pnl&period='+(valid?selected:previousMonth)}>View P&amp;L and Accounting close → {monthName(valid?selected:previousMonth)}</a>
      </div>}
  </section>;
}
