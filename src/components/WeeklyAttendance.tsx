'use client';
import {useEffect,useState} from 'react';
import {localClock,type AttendanceWeek} from '@/domain/time-clock';
import {addScheduleDays} from '@/domain/schedule-roster';
import {attendanceDays,attendancePresets,periodError,attendanceStaff,attendanceSummary,type AttendancePeriod} from '@/domain/attendance-period';
import s from './WeeklyAttendance.module.css';

const day=(date:string)=>new Date(date+'T12:00Z').toLocaleDateString('en-US',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const initialSelection=()=>{
 const q=new URLSearchParams(typeof window==='undefined'?'':window.location.search);
 const hour=(name:string)=>{const v=q.get(name)??'';return /^([01]\d|2[0-3]):[0-5]\d$/.test(v)?v:'';};
 const period=q.has('attendanceFrom')||q.has('attendanceTo')
  ?{from:q.get('attendanceFrom')??'',to:q.get('attendanceTo')??''}
  :attendancePresets(localClock(new Date()).day)['This week'];
 return {period,after:hour('shiftFrom'),before:hour('shiftTo'),personId:q.get('attendancePerson')??''};
};
export function WeeklyAttendance(){
 const [initial]=useState(initialSelection);
 const [period,setPeriod]=useState(initial.period);
 const [after,setAfter]=useState(initial.after),[before,setBefore]=useState(initial.before);
 const {from,to}=period,invalid=periodError(period);
 const [data,setData]=useState<AttendanceWeek&AttendancePeriod>(),[error,setError]=useState(''),[rev,refresh]=useState(0);
 const [person,setPerson]=useState({id:initial.personId,label:''});
 const [filter,setFilter]=useState('All');
 const presets=attendancePresets(localClock(new Date()).day);
 const activePreset=Object.values(presets).find(p=>from===p.from&&to===p.to);
 const move=(direction:number)=>{
  const offset=direction*attendanceDays(period);
  setPeriod({from:addScheduleDays(from,offset),to:addScheduleDays(to,offset)});
 };
 useEffect(()=>{
  if(invalid)return;
  const url=new URL(window.location.href);
  for(const [key,value] of Object.entries({attendanceFrom:from,attendanceTo:to,shiftFrom:after,shiftTo:before,attendancePerson:person.id})){
   if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);
  }
  window.history.replaceState(window.history.state,'',url);
 },[from,to,after,before,person.id,invalid]);
 useEffect(()=>{
  const again=()=>{if(document.visibilityState==='visible')refresh(v=>v+1);};
  const timer=setInterval(again,60000);
  document.addEventListener('visibilitychange',again);
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',again);};
 },[]);
 useEffect(()=>{
  setError('');
  if(invalid)return;
  const ctl=new AbortController();
  void fetch('/api/time-clock/week?'+new URLSearchParams({from,to}),{cache:'no-store',signal:ctl.signal}).then(async r=>{
   const body=await r.json();
   if(!r.ok||body.from!==from||body.to!==to||!Array.isArray(body.rows))throw Error(body.error||'Attendance unavailable.');
   if(!ctl.signal.aborted)setData(body);
  }).catch(e=>{if(!ctl.signal.aborted){setData(undefined);setError(e.message||'Attendance unavailable.');}});
  return ()=>ctl.abort();
 },[from,to,invalid,rev]);
 const current=data?.from===from&&data.to===to?data:undefined;
 const staff=attendanceStaff(current?.rows??[]);
 const selected=staff.find(p=>p.id===person.id);
 const {shifts,lateCount,lateMinutes}=attendanceSummary(current?.rows??[],person.id,after,before);
 const matches=(r:typeof shifts[number],key:string)=>key==='Missing out'?r.outStatus==='Missing':key==='All'||r.status===key;
 const rows=shifts.filter(r=>matches(r,filter));
 return <section className={s.wrap}>
  <div className={s.line}><h2>Weekly Attendance</h2><button className="btn" onClick={()=>refresh(n=>n+1)}>Refresh</button></div>
  <div className={s.presets} role="group" aria-label="Date shortcuts">
   {Object.entries(presets).map(([label,p])=><button key={label} className="btn" aria-pressed={p===activePreset} onClick={()=>setPeriod(p)}>{label}</button>)}
  </div>
  <div className={s.controls}>
   <div className={s.dates}>
    <label>From<input type="date" value={from} onChange={e=>setPeriod({...period,from:e.target.value})}/></label>
    <label>To<input type="date" value={to} onChange={e=>setPeriod({...period,to:e.target.value})}/></label>
   </div>
   <div className={s.hours}>
    <label>Shift starts<input aria-label="Shift starts from" type="time" value={after} onChange={e=>setAfter(e.target.value)}/></label>
    <label>Through<input aria-label="Shift starts through" type="time" value={before} onChange={e=>setBefore(e.target.value)}/></label>
    {(after||before)&&<button className="btn" onClick={()=>{setAfter('');setBefore('');}}>All day</button>}
   </div>
  </div>
  {invalid?<p role="alert">{invalid}</p>:<>
   <div className={s.line}>
    <button className="btn" onClick={()=>move(-1)}>← Previous</button>
    <strong aria-live="polite">{day(from)}{to!==from?' – '+day(to):''}{after&&before&&after>before?' · Overnight':''}</strong>
    <button className="btn" onClick={()=>move(1)}>Next →</button>
   </div>
   {error?<p role="alert">{error}</p>:!current?<p role="status">Loading attendance…</p>:<>
    {!current.enabled&&<p>Time Clock has not been activated. Earlier shifts are excluded from missing punches.</p>}
    <div className={s.summary}>
     <label>Staff member
      <select value={person.id} onChange={e=>{
       setPerson(staff.find(p=>p.id===e.target.value)??{id:'',label:''});
       setFilter('All');
      }}>
       <option value="">All staff</option>
       {person.id&&!selected&&<option value={person.id}>{person.label||'Selected staff member'} · No shifts</option>}
       {staff.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
     </label>
     <dl aria-live="polite" aria-label="Period totals">
      <div><dt>Late arrivals</dt><dd>{lateCount}</dd></div>
      <div><dt>Total minutes late</dt><dd>{lateMinutes}</dd></div>
     </dl>
    </div>
    <div className={s.line}>{['All','On time','Late','Missing','Missing out'].map(k=><button key={k} className="btn" aria-pressed={filter===k} onClick={()=>setFilter(k)}>{k==='Missing'?'Missing in':k} · {shifts.filter(r=>matches(r,k)).length}</button>)}</div>
    <p>Mexico City · No grace period. A missing punch doesn’t confirm absence. “Auto” marks a scheduled end from the previous system.</p>
    <div className={s.scroll}><table><thead><tr><th>Shift date</th><th>Staff</th><th>Scheduled</th><th>Clock-in</th><th>Arrival</th><th>Clock-out</th></tr></thead><tbody>
     {rows.map((row,i)=><tr key={i}><td>{day(row.day)}</td><td><b>{row.name}</b></td><td>{row.start}–{row.end}{row.overnight?' (+1)':''}</td>
      <td>{row.arrival||'—'} {row.arrivalDay&&row.arrivalDay!==row.day?day(row.arrivalDay):''}</td>
      <td data-state={row.status}>{row.late?row.late+' min late':row.status}</td><td data-state={row.outStatus}>
       {row.departure?<>{row.departure} {row.departureDay&&row.departureDay!==row.day?day(row.departureDay):''}</>
        :row.autoOut?row.autoOut+' · Auto':row.outStatus==='Open'?'On shift':row.outStatus==='Missing'?'Missing out':'—'}
      </td></tr>)}
    </tbody></table></div>
    {!rows.length&&<p role="status">No matching shifts in this range.</p>}
   </>}
  </>}
 </section>;
}
