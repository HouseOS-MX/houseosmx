'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {PageHeader} from '@/components/Primitives';
import {ToolsNav} from '@/components/ToolsNav';
import {useAccessSession} from '@/components/AccessGate';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {canReadBedInspections,type InspectionReport} from '@/domain/bed-inspection-report';
import {operatingDateFor} from '@/domain/operating-day';
import {shiftServiceDate} from '@/domain/reporting-period';
import './report.css';

export default function BedInspectionsPage(){
  const {profile,user}=useAccessSession();
  return <div className="page tools-page bed-history">
    <PageHeader eyebrow="Reports / Housekeeping" title="Bed Inspections" right="Apapacho · Mexico City"/>
    <ToolsNav/>
    <p><Link href="/tools/reports" prefetch={false}>← Reports</Link></p>
    {user&&canReadBedInspections(profile)?<InspectionHistory key={clientSecurityIdentity(user,profile)}/>:<p>Housekeeping report access required.</p>}
  </div>;
}

function InspectionHistory(){
  const today=operatingDateFor();
  const [selection,setSelection]=useState<{from:string;to:string}|null>(null);
  const [report,setReport]=useState<InspectionReport|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const query=new URLSearchParams(window.location.search);
    const current=operatingDateFor();
    setSelection({from:query.get('from')??shiftServiceDate(current,-1),to:query.get('to')??current});
  },[]);
  useEffect(()=>{
    if(!selection)return;
    const controller=new AbortController();
    const params=new URLSearchParams(selection);
    async function load(){
      try{
        const response=await fetch('/api/reports/bed-inspections?'+params,{cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(controller.signal.aborted)return;
        if(!response.ok||!data.report){setError(data.error||'Inspection history unavailable. Try again.');return;}
        setReport(data.report);
        window.history.replaceState(window.history.state,'','?'+params);
      }catch{if(!controller.signal.aborted)setError('Inspection history unavailable. Try again.');}
    }
    void load();
    return ()=>controller.abort();
  },[selection]);
  if(!selection)return <p role="status">Loading inspections…</p>;
  return <>
    <form className="card" onSubmit={event=>{
      event.preventDefault();
      const fields=new FormData(event.currentTarget);
      setReport(null);setError('');
      setSelection({from:String(fields.get('from')),to:String(fields.get('to'))});
    }}>
      <label>From<input name="from" type="date" required max={today} defaultValue={selection.from}/></label>
      <label>Through<input name="to" type="date" required max={today} defaultValue={selection.to}/></label>
      <button className="btn primary" type="submit">Show inspections</button>
      <small>Choose up to 7 days. Each day starts at 7 a.m. Mexico City time.</small>
    </form>
    {error?<p role="alert">{error}</p>:!report?<p role="status">Loading inspections…</p>:<>
      <p role="status">Updated at {report.asOf} · Times show when staff saved all 12 checks.</p>
      <div className="bed-history-days">{report.days.map(({date,rows,missing})=>
        <section key={date} className="card">
          <div className="cardhead"><h3>{date===today?'Today · ':date===shiftServiceDate(today,-1)?'Yesterday · ':''}{date}</h3>
          <strong>{rows.length} completed</strong></div>
          {missing===null?<p>Check-in history unavailable.</p>:!!missing?.length&&<details>
            <summary>{missing.length} checked in without a recorded inspection</summary>
            <p>No matching completed inspection was on file when Cloudbeds showed these beds occupied after release.</p>
            <ul>{missing.map(unit=><li key={unit}>{unit}</li>)}</ul>
          </details>}
          {!rows.length?<p>No completed inspections recorded.</p>:<>
            <p>First {rows[0].time}{rows[0].nextMorning?' (+1 day)':''} · Last {rows[rows.length-1].time}{rows[rows.length-1].nextMorning?' (+1 day)':''}</p>
            <table aria-label={'Inspections on '+date}>
              <thead><tr><th>Saved</th><th>Room and bed</th><th>Verified by</th></tr></thead>
              <tbody>{rows.map((row,i)=><tr key={i}>
                <td>{row.time}{row.nextMorning&&<small> +1 day</small>}</td><td>{row.unit}</td><td>{row.verifier}</td>
              </tr>)}</tbody>
            </table>
          </>}
        </section>
      )}</div>
    </>}
  </>;
}
