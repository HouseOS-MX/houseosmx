'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {captureRate,dobDates,dobTotals,type DobDay} from '@/domain/daily-dob';
import {shiftServiceDate} from '@/domain/reporting-period';
import {HOUSE_TIME_ZONE} from '@/domain/operating-day';
import styles from './DailyDobReport.module.css';

const label=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:HOUSE_TIME_ZONE});
type Range={from:string;to:string};
export function DailyDobReport({today,selector}:{today:string;selector:ReactNode}){
  const {user,profile,verification}=useAccessSession();
  if(verification!=='AUTHENTICATED'||!profile||!hasPropertyAccess(profile,'8335835769864192')||
    !hasPermission(profile,'TOOLS_REPORTS')||!hasPermission(profile,'REPORT_GUEST_VIEW'))
    return <section className="card tool-full">{selector}<p role="status">Guest reporting access is required.</p></section>;
  return <Selection key={user.id} today={today} selector={selector}/>;
}

function Selection({today,selector}:{today:string;selector:ReactNode}){
  const [range,setRange]=useState<Range>(()=>{
    const q=new URLSearchParams(window.location.search);
    return {from:q.get('dobFrom')??shiftServiceDate(today,-6),to:q.get('dobTo')??today};
  });
  const [applied,setApplied]=useState<Range|null>(range);
  const [days,setDays]=useState<DobDay[]|null>(null);
  const [error,setError]=useState('');
  function choose(next:Range,load:boolean){
    setRange(next);setDays(null);setError('');setApplied(load?{...next}:null);
    const url=new URL(window.location.href);
    url.searchParams.set('dobFrom',next.from);url.searchParams.set('dobTo',next.to);
    window.history.replaceState(window.history.state,'',url);
  }
  useEffect(()=>{
    if(!applied)return;
    const controller=new AbortController();
    async function read(selection:Range){
      try{
        const expected=dobDates(selection.from,selection.to,today).reverse();
        const response=await fetch('/api/reports/daily-dob?'+new URLSearchParams(selection),{cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!response.ok||!data?.ok)throw Error(data?.error||'Could not load DOB capture.');
        if(!Array.isArray(data.days)||expected.length!==data.days.length||expected.some((day,i)=>data.days[i]?.date!==day))
          throw Error('The saved dates do not match this selection. Please reload.');
        if(!controller.signal.aborted)setDays(data.days);
      }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not load DOB capture.');}
    }
    void read(applied);
    return ()=>controller.abort();
  },[applied,today]);
  const total=dobTotals(days??[]);
  const covered=days?.filter(day=>day.guests>0).length??0;
  const yesterday=shiftServiceDate(today,-1);
  return <>
    <section className="card tool-full no-print">
      <form className={styles.controls} onSubmit={e=>{e.preventDefault();choose(range,true);}}>
        {selector}
        <label>From<input type="date" required max={today} value={range.from} onChange={e=>choose({...range,from:e.target.value},false)}/></label>
        <label>To<input type="date" required min={range.from} max={today} value={range.to} onChange={e=>choose({...range,to:e.target.value},false)}/></label>
        <button className="btn primary" type="submit">Load report</button>
        <button className="btn" type="button" onClick={()=>choose({from:yesterday,to:yesterday},true)}>Yesterday</button>
        {[7,30].map(n=><button key={n} className="btn" type="button" onClick={()=>choose({from:shiftServiceDate(today,1-n),to:today},true)}>Last {n} days</button>)}
      </form>
    </section>
    <section className={'card tool-full '+styles.report} aria-label="Daily DOB Capture">
      <div className="cardhead"><h3>Daily DOB Capture</h3><span>Mexico City · Up to 31 days</span></div>
      <p>Of the guests who checked in each day, how many had a date of birth on file in that day’s saved records?</p>
      {error?<p role="alert">{error}</p>:!applied?<p role="status">Select Load report to view these dates.</p>:!days?<p role="status">Checking saved arrivals…</p>:<>
        <div className={styles.summary} role="status">
          <div><small>Capture rate</small><strong>{captureRate(total.captured,total.guests)}</strong></div>
          <div><small>With DOB / matched guests</small><strong>{covered?total.captured+' / '+total.guests:'—'}</strong></div>
          <div><small>Missing DOB</small><strong>{covered?total.missing:'—'}</strong></div>
          <div><small>Unconfirmed</small><strong>{covered?total.unknown:'—'}</strong></div>
        </div>
        <p>{applied.from} – {applied.to} · {covered} of {days.length} days with matched guests.
          {days.some(d=>d.partial)&&' Partial coverage. Rates use matched guests only. Some guests may be absent from the saved roster.'}</p>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Daily results">
          <table><thead><tr>{['Date','Capture','Matched guests','With DOB','Missing','Unconfirmed','Saved records'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{days.map(d=><tr key={d.date}>
            <th scope="row"><time dateTime={d.date}>{label.format(new Date(d.date+'T12:00Z'))}</time></th>
            <td><b>{captureRate(d.captured,d.guests)}</b></td>
            {[d.guests,d.captured,d.missing,d.unknown].map((n,i)=><td key={i}>{d.guests?n:'—'}</td>)}
            <td>{!d.bookings?'No check-in records':!d.observedAt?'Roster unavailable':
              [d.date===today?'In progress':'',d.partial?'Partial':'Recorded',clock.format(new Date(d.observedAt)),
              d.unmatched?d.unmatched+' unmatched booking'+(d.unmatched===1?'':'s'):''].filter(Boolean).join(' · ')}</td>
          </tr>)}</tbody></table>
        </div>
        <details><summary>How the percentage works</summary>
          <p>We match Cloudbeds reservation check-ins to the same day’s saved guest list. Each identified guest counts once per day, including each person on a shared booking. The time shown is the roster update. A DOB may have been collected earlier or added later that day.</p>
          <p>With DOB divided by matched guests gives the capture rate. Missing means a confirmed blank. Unconfirmed means the lookup was inconclusive and counts in the denominator. The period uses the combined counts across days. A dash means there is no usable count.</p>
        </details>
      </>}
    </section>
  </>;
}
