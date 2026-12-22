'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {attendance,type AttendanceLog} from '@/domain/ops-attendance';
import {opsPeople,duration} from '@/domain/ops-visits';
import {shiftServiceDate} from '@/domain/reporting-period';
import {isDay} from '@/domain/ops-day';
import {opsUrl} from '@/lib/use-ops-tab';
import s from './attendance.module.css';

const label=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const heading=(value:string)=>label.format(new Date(value+'T12:00Z'));

export function OpsAttendance({selector,revision,canExport=false}:{selector?:ReactNode;revision?:number;canExport?:boolean}){
 const report=!!selector;
 const [log,setLog]=useState<AttendanceLog>();
 const [range,setRange]=useState<{from:string;to:string}>();
 const [person,setPerson]=useState('');
 const [error,setError]=useState(false);
 const [reload,setReload]=useState(0);
 useEffect(()=>{
  let live=true;
  async function load(){
   setLog(undefined);setError(false);
   try{
    const r=await fetch(opsUrl+'?summary&attendance',{cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw Error();
    const data:AttendanceLog=await r.json();
    if(!isDay(data.today)||!Array.isArray(data.visits))throw Error();
    if(live)setLog(data);
   }catch{if(live)setError(true)}
  }
  void load();
  const refresh=()=>{if(!document.hidden)void load()};
  document.addEventListener('visibilitychange',refresh);
  return ()=>{live=false;document.removeEventListener('visibilitychange',refresh)};
 },[revision,reload]);
 useEffect(()=>{
  if(!report)return;
  const query=new URLSearchParams(location.search);
  const from=query.get('opsFrom'),to=query.get('opsTo'),who=query.get('opsPerson');
  if(from!==null||to!==null)setRange({from:from??'',to:to??''});
  if(opsPeople.some(p=>p.personId===who))setPerson(who||'');
 },[report]);
 const today=log?.today||'';
 const {from,to}=range??{from:report&&today?shiftServiceDate(today,-6):today,to:today};
 function select(start:string,end=start,who=person){
  setRange({from:start,to:end});setPerson(who);
  if(!report)return;
  const url=new URL(location.href);
  url.searchParams.set('opsFrom',start);url.searchParams.set('opsTo',end);
  if(who)url.searchParams.set('opsPerson',who);else url.searchParams.delete('opsPerson');
  window.history.replaceState(window.history.state,'',url);
 }
 let data:ReturnType<typeof attendance>|undefined,warning='';
 if(log){
  try{data=attendance(log,from,to,person)}
  catch(e){warning=e instanceof Error&&/^(Choose a valid|Reporting period)/.test(e.message)?e.message:'Visit records could not be verified. Refresh to retry.'}
 }
 const valid=!!data&&isDay(from);
 return <section className={s.panel+(report?' card tool-full':'')} aria-label={report?'OPS visits report':'Team visit history'}>
  <div className={s.title}>
   <h2>{report?'OPS visits':'Team visit history'} <small>Private</small></h2>
   <div className={s.actions}>
    {selector}
    <button className="btn" onClick={()=>setReload(n=>n+1)}>Refresh visits</button>
    {report&&canExport&&<button className="btn primary" disabled={!data} onClick={()=>window.print()}>Print / Save PDF</button>}
    {!report&&valid&&<a href={'/tools/reports?report=OPS_VISITS&opsFrom='+from+'&opsTo='+to}>Open OPS report ↗</a>}
   </div>
  </div>
  {error?<p role="alert">Visit history unavailable. Refresh visits to retry.</p>:!log?<p role="status">Reading team visits…</p>:<>
   <div className={s.filters}>
    {!report&&<button className="btn" disabled={!valid||from<='0001-01-01'} onClick={()=>select(shiftServiceDate(from,-1))}>Previous day</button>}
    <label>{report?'From':'Check-in date'}<input type="date" min="0001-01-01" max={today} value={from} onChange={e=>select(e.target.value,report?to:e.target.value)}/></label>
    {report?<><label>Through<input type="date" max={today} value={to} onChange={e=>select(from,e.target.value)}/></label>
     <label>Person<select aria-label="Person" value={person} onChange={e=>select(from,to,e.target.value)}>
      <option value="">Everyone</option>{opsPeople.map(p=><option key={p.personId} value={p.personId}>{p.name}</option>)}
     </select></label>
     <button className="btn" onClick={()=>select(shiftServiceDate(today,-6),today)}>Last 7 days</button>
    </>:<button className="btn" disabled={!valid||from>=today} onClick={()=>select(shiftServiceDate(from,1))}>Next day</button>}
    <button className="btn" onClick={()=>select(today)}>Today</button>
   </div>
   {warning&&<p role="alert">{warning}</p>}
   {data&&<>
    {report&&<p>Apapacho · {heading(from)} – {heading(to)} · {opsPeople.find(p=>p.personId===person)?.name||'Everyone'}</p>}
    <div className={s.metrics}>
     <span><b>{data.people.length}</b> {data.people.length===1?'person':'people'}</span>
     <span><b>{data.visits}</b> {data.visits===1?'visit':'visits'}</span>
     <span><b>{duration(data.minutes)}</b> completed time</span>
     <span><b>{data.open}</b> without checkout</span>
    </div>
    <p className={s.hint}>Mexico City · Visits count on the day of check-in. Only checked-out visits count toward hours.</p>
    {report&&data.people.length>0&&<div className={s.people}>{data.people.map(p=><div key={p.name}><b>{p.name} · {duration(p.minutes)}</b>
     <span>{p.days} {p.days===1?'day':'days'} · {p.visits} {p.visits===1?'visit':'visits'}{p.open?' · '+p.open+' open':''}</span></div>)}</div>}
    {data.days.map(day=><div className={s.day} key={day.date}>
     <h3>{heading(day.date)}</h3>
     {!day.rows.length?<p>No check-ins recorded.</p>:<table aria-label={'Visits on '+day.date}>
      <thead><tr><th>Person</th><th>Check-in</th><th>Check-out</th><th>Duration</th></tr></thead>
      <tbody>{day.rows.map((v,i)=><tr key={i}>
       <th scope="row">{v.name}</th><td>{v.arrival}</td>
       <td>{v.end?<>{v.departure}{v.endDate!==day.date&&<small>{heading(v.endDate)}</small>}</>:<strong>{day.date===today?'Checked in':'No checkout'}</strong>}</td>
       <td>{v.end?duration(v.minutes):'—'}</td>
      </tr>)}</tbody>
     </table>}
    </div>)}
   </>}
  </>}
 </section>;
}
