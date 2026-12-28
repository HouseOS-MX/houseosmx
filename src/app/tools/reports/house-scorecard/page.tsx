'use client';

import Link from 'next/link';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {PageHeader} from '@/components/Primitives';
import {ToolsNav} from '@/components/ToolsNav';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {BAR_REPORT_PROPERTY,barReportDates} from '@/domain/bar-performance-report';
import {closedDates,localDate,readIndependent,reviewWeek,type Independent,type ScoreSource} from '@/domain/house-scorecard';
import {shiftServiceDate} from '@/domain/reporting-period';
import {ScoreReport} from './report';
import './scorecard.css';

type Result={report:ScoreSource;canExport:boolean};
type Selection={from:string;to:string};
export default function HouseScorecard(){
  const {user,profile}=useAccessSession();
  if(!user||!canReadHouseScorecard(profile))return <div className="page">Apapacho reporting access required.</div>;
  return <Reader key={clientSecurityIdentity(user,profile)}/>;
}

function Reader(){
  const [dates,setDates]=useState<Selection>({from:'',to:''});
  const [selection,select]=useState<Selection|null>(null);
  const [result,setResult]=useState<Result|null>(null),[error,setError]=useState('');
  const [detail,setDetail]=useState(false),[file,setFile]=useState<Independent|null>(null),[fileError,setFileError]=useState('');
  const reading=useRef(0);
  const today=localDate(new Date());
  const lastWeek=reviewWeek(today);
  function generate(next:Selection){
    setError('');setResult(null);setDates(next);
    try{barReportDates(next.from,next.to,localDate(new Date()))}
    catch{select(null);setError('Select up to 31 consecutive dates through today in Mexico City.');return}
    const url=new URL(window.location.href);
    url.search=new URLSearchParams(next).toString();
    window.history.replaceState(window.history.state,'',url);
    select({...next});
  }
  useEffect(()=>{
    const q=new URLSearchParams(window.location.search);
    if(q.size===0)generate(reviewWeek(localDate(new Date())));
    else if(q.size===2&&q.has('from')&&q.has('to'))generate({from:q.get('from')!,to:q.get('to')!});
    else setError('Invalid selection. Choose the review week or enter both dates.');
  },[]);
  useEffect(()=>{
    if(!selection)return;
    const controller=new AbortController();
    async function read(range:Selection){
      try{
        const response=await fetch('/api/reports/house-scorecard?'+new URLSearchParams(range),{cache:'no-store',signal:controller.signal});
        const body=await response.json(),r=body.report as ScoreSource;
        if(!response.ok||!body.ok||!r||r.propertyId!==BAR_REPORT_PROPERTY||r.from!==range.from||r.to!==range.to||
          r.today!==localDate(new Date(r.created))||!Array.isArray(r.days)||
          JSON.stringify(r.days.map(d=>d.date))!==JSON.stringify(closedDates(range.from,range.to,new Date(r.created))))throw Error();
        if(!controller.signal.aborted)setResult({report:r,canExport:body.canExport===true});
      }catch{if(!controller.signal.aborted)setError('Could not confirm this selection. Check your access and generate again.')}
    }
    void read(selection);
    return ()=>controller.abort();
  },[selection]);
  async function loadFile(input:HTMLInputElement){
    const chosen=input.files?.[0],ticket=++reading.current;
    input.value='';setFile(null);setFileError('');
    if(!chosen)return;
    try{
      if(chosen.size>32768)throw Error();
      const data=readIndependent(JSON.parse(await chosen.text()),today);
      if(ticket===reading.current)setFile(data);
    }catch{if(ticket===reading.current)setFileError('Use a valid Apapacho aggregate file with closed dates. No figures were imported.')}
  }
  const dirty=dates.from!==selection?.from||dates.to!==selection?.to;
  return <div className="page tools-page sc-page">
    <div className="sc-navigation"><PageHeader eyebrow="Reports / Apapacho" title="House Scorecard" right="Mexico City · MXN"/><ToolsNav/></div>
    <div className="sc-shell">
      <form className="sc-controls" onSubmit={(e:FormEvent)=>{e.preventDefault();generate(dates)}}>
        <label>From<input type="date" required max={today} value={dates.from} onChange={e=>setDates({...dates,from:e.target.value})}/></label>
        <label>Through<input type="date" required max={today} value={dates.to} onChange={e=>setDates({...dates,to:e.target.value})}/></label>
        <button className="btn primary" type="submit">Generate</button>
        <button className="btn" type="button" onClick={()=>generate(lastWeek)}>Friday – Thursday</button>
        {lastWeek.to!==today&&<button className="btn" type="button" onClick={()=>generate({from:shiftServiceDate(lastWeek.to,1),to:today})}>Current week</button>}
        <Link href="/tools/reports">All reports</Link>
      </form>
      <details className="sc-import">
        <summary>Guest Journeys &amp; Social Rank · {file?'local figures loaded':'separate reporting windows'}</summary>
        <p>New Hostelworld reviews follow the selected closed dates, using the day first seen in Mexico City. Guest Journeys and PULSE density keep their own dates. A local file can replace only journeys and badges.</p>
        <label>Load aggregate JSON for this tab only <input type="file" accept=".json,application/json" onChange={e=>void loadFile(e.currentTarget)}/></label>
        {file&&<button className="btn" onClick={()=>{reading.current++;setFile(null)}}>Clear local figures</button>}
        <p>Enter unique guests and onward stays. For each scan, enter Apapacho’s badge number and nine rival values in order. Use null for a missing badge or an omitted source.</p>
        <p>Files stay in your browser. Refresh restores saved sources. <a href="/house-scorecard-format.json" download>Download the empty format</a></p>
        {fileError&&<span role="alert">{fileError}</span>}
      </details>
      {error?<p role="alert">{error}</p>:dirty?<p role="status">Generate to apply the selected dates.</p>:!result?<p role="status">Reading saved House OS records…</p>:<>
        <div className="sc-toolbar"><div role="group" aria-label="Report view">
          <button aria-pressed={!detail} onClick={()=>setDetail(false)}>Scorecard</button>
          <button aria-pressed={detail} onClick={()=>setDetail(true)}>Supporting detail</button>
        </div>{result.canExport&&<button className="btn" onClick={()=>window.print()}>Print / Save PDF</button>}</div>
        <div className={result.canExport?'sc-printable':'sc-screen'}>
          <ScoreReport source={result.report} detail={detail} file={file}/>
        </div>
      </>}
    </div>
  </div>;
}
