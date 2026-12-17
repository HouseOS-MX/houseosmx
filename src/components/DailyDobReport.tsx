'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {captureRate,dobDates,dobTotals,type DobDay,type HouseDob} from '@/domain/daily-dob';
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
  const house=days?.flatMap(day=>day.inHouse?[day.inHouse]:[])??[];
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
      <p>Guests with a date of birth on file, shown by check-in day and by who was in the house at the time shown.</p>
      {error?<p role="alert">{error}</p>:!applied?<p role="status">Select Load report to view these dates.</p>:!days?<p role="status">Checking saved guest records…</p>:<>
        <div className={styles.summary} role="status">
          <Summary title="Check-ins" rows={days} count={days.length}/>
          <Summary title="In-house" rows={house} count={days.length}/>
        </div>
        <p>{applied.from} – {applied.to} · Check-ins include matched guests only. In-house includes stayovers and counts each day separately.</p>
        <table aria-label="Daily results">
          <thead><tr><th scope="col">Date</th><th scope="col">Check-ins</th><th scope="col">In-house</th></tr></thead>
          <tbody>{days.map(d=><tr key={d.date}>
            <th scope="row"><time dateTime={d.date}>{label.format(new Date(d.date+'T12:00Z'))}</time>
              {d.date===today&&<small>In progress</small>}</th>
            <Result row={d.observedAt?d:null} empty={d.auditUnavailable?'Check-ins unavailable':!d.bookings?'No check-in records':'Roster unavailable'}/>
            <Result row={d.inHouse} empty="No saved count"/>
          </tr>)}</tbody>
        </table>
        <details><summary>How the percentages work</summary>
          <p><b>Check-ins.</b> We match Cloudbeds check-ins to the guest list saved that day. Each identified guest counts once, including guests on shared bookings. The time is the roster update. A DOB may have been collected before or after check-in.</p>
          <p><b>In-house.</b> Today uses the latest confirmed Front Desk count when available. Daily Brief counts show who was in the house at the recorded time. Later arrivals and departures can change the total.</p>
          <p><b>Partial</b> means some records are incomplete. Missing means a confirmed blank. Unconfirmed guests count in the total but their DOB status is unknown. A dash means no rate is available. Each period rate divides the combined DOB count by the combined guest count for the days with data.</p>
        </details>
      </>}
    </section>
  </>;
}

function Summary({title,rows,count}:{title:string;rows:(DobDay|HouseDob)[];count:number}){
  const total=dobTotals(rows);
  const covered=rows.filter(r=>r.guests>0).length;
  return <div><small>{title}</small><strong>{captureRate(total.captured,total.guests)}</strong>
    {covered>0&&<span>{total.captured} / {total.guests} with DOB</span>}
    <small>{covered} of {count} days with guests{rows.some(r=>r.guests&&r.partial)&&' · Partial'}</small>
    {covered>0&&<small>{total.missing} missing · {total.unknown} unconfirmed</small>}
  </div>;
}

function Result({row,empty}:{row:DobDay|HouseDob|null;empty:string}){
  if(!row)return <td>—<small>{empty}</small></td>;
  return <td><b>{captureRate(row.captured,row.guests)}</b>
    <span>{row.guests?row.captured+' / '+row.guests:'source' in row?'No guests':'No matches'}</span>
    <small>{'source' in row?(row.source==='BRIEF'?'Daily Brief':'Front Desk'):'Roster'} · {clock.format(new Date(row.observedAt!))}{row.partial&&' · Partial'}</small>
    {row.guests>0&&<small>{row.missing} missing · {row.unknown} unconfirmed</small>}
    {'unmatched' in row&&!!row.unmatched&&<small>{row.unmatched} unmatched booking{row.unmatched===1?'':'s'}</small>}
  </td>;
}
