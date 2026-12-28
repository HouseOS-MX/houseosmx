'use client';
import {useEffect,useState} from 'react';
import {localClock,type AttendanceWeek} from '@/domain/time-clock';
import {addScheduleDays,weekStartForDate} from '@/domain/schedule-roster';
import s from './WeeklyAttendance.module.css';
const day=(date:string)=>new Date(date+'T12:00Z').toLocaleDateString('en-US',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
export function WeeklyAttendance(){
 const [week,setWeek]=useState(()=>localClock(new Date()).week);
 const [data,setData]=useState<AttendanceWeek>(),[error,setError]=useState(''),[rev,refresh]=useState(0);
 const [filter,setFilter]=useState('All');
 useEffect(()=>{
  if(typeof document==='undefined')return;
  const again=()=>{if(document.visibilityState==='visible')refresh(v=>v+1);};
  const timer=setInterval(again,60000);
  document.addEventListener('visibilitychange',again);
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',again);};
 },[]);
 useEffect(()=>{
  let live=true;
  const ctl=new AbortController();
  setData(previous=>previous?.week===week?previous:undefined);setError('');
  void fetch('/api/time-clock/week?week='+week,{cache:'no-store',signal:ctl.signal}).then(async r=>{
   const body=await r.json();
   if(!r.ok||body.week!==week||!Array.isArray(body.rows))throw Error(body.error||'Weekly attendance unavailable.');
   if(live)setData(body);
  }).catch(e=>{if(live){setData(undefined);setError(e.message||'Weekly attendance unavailable.');}});
  return ()=>{live=false;ctl.abort();};
 },[week,rev]);
 const rows=data?.rows.filter(r=>filter==='All'||r.status===filter);
 return <section className={s.wrap}>
  <div className={s.line}><h2>Weekly Attendance</h2><button className="btn" onClick={()=>refresh(n=>n+1)}>Refresh</button></div>
  <div className={s.line}>
   <button className="btn" onClick={()=>setWeek(addScheduleDays(week,-7))}>← Previous</button>
   <strong>{day(week)} – {day(addScheduleDays(week,6))}</strong>
   <button className="btn" onClick={()=>setWeek(addScheduleDays(week,7))}>Next →</button>
   <input type="date" aria-label="Choose week" value={week} onChange={e=>e.target.value&&setWeek(weekStartForDate(e.target.value))}/>
   <button className="btn" onClick={()=>setWeek(localClock(new Date()).week)}>This week</button>
  </div>
  {error?<p role="alert">{error}</p>:!data?<p role="status">Loading attendance…</p>:<>
   {!data.enabled&&<p>Time Clock has not been activated. Earlier shifts are excluded from missing punches.</p>}
   <div className={s.line}>{['All','On time','Late','Missing'].map(k=><button key={k} className="btn" aria-pressed={filter===k} onClick={()=>setFilter(k)}>{k} · {data.rows.filter(r=>k==='All'||r.status===k).length}</button>)}</div>
   <p>Published shifts · Mexico City · No grace period. Automatic clock-outs use the scheduled end. A missing punch does not confirm absence.</p>
   <div className={s.scroll}><table><thead><tr><th>Shift date</th><th>Staff</th><th>Scheduled</th><th>Clock-in</th><th>Arrival</th><th>Auto out</th></tr></thead><tbody>
    {rows?.map((row,i)=><tr key={i}><td>{day(row.day)}</td><td><b>{row.name}</b></td><td>{row.start}–{row.end}{row.overnight?' (+1)':''}</td>
     <td>{row.arrival||'—'} {row.arrivalDay&&row.arrivalDay!==row.day?day(row.arrivalDay):''}</td>
     <td data-state={row.status}>{row.late?row.late+' min late':row.status}</td><td>{row.autoOut||'—'}</td></tr>)}
   </tbody></table></div>
   {!rows?.length&&<p>No matching shifts this week.</p>}
  </>}
 </section>;
}
