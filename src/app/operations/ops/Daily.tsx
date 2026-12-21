'use client';
import {useEffect,useRef,useState} from 'react';
import {dailyGroups,dailyItems,type DailyView} from '@/domain/ops-day';
import {nameOf} from '@/domain/ops-visits';
import {opsUrl} from '@/lib/use-ops-tab';
import ui from '../operations-review.module.css';
import day from '../house-manager/day.module.css';
import s from './ops.module.css';

export function Daily({owner,userId,manager,revision,children}:{children:React.ReactNode;owner:boolean;userId:string;manager?:string;revision?:number}){
 const [date,setDate]=useState('');
 const [data,setData]=useState<DailyView>();
 const [remaining,setRemaining]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const seq=useRef(0);
 const writing=useRef(false);
 const reload=useRef<()=>void>(()=>{});
 async function load(selected:string,item?:string){
  if(writing.current)return;
  const token=++seq.current;
  const write=!!item&&!!data;
  if(write){writing.current=true;setSaving(true);setMessage('Saving check…')}
  if(!write&&selected&&data?.date!==selected)setData(undefined);
  try{
   const r=await fetch(opsUrl+'?day='+encodeURIComponent(selected)+(owner?'&summary':''),{
    cache:'no-store',signal:AbortSignal.timeout(20000),...(write?{method:'POST',
    headers:{'content-type':'application/json','x-ops-user':userId},
    body:JSON.stringify({date:selected,item,done:!data.marks[item]})}:{})});
   const result=await r.json().catch(()=>null);
   if(token!==seq.current)return;
   if(!r.ok||!result?.team||!result.marks){
    if(r.status===401||r.status===403)setData(undefined);
    throw Error(result?.error||(r.status===409?'Another save arrived. Refresh to see the latest checks.':'Could not confirm the shared checklist. Refresh before continuing.'));
   }
   setData(result);setError('');
   setMessage(write?(result.marks[item]?'Saved · '+nameOf(result.marks[item]):'Check reopened.'):'');
  }catch(e){if(token===seq.current){setError(e instanceof Error&&e.name==='Error'?e.message:'Refresh to confirm the latest checks.');setMessage('')}}
  finally{if(write){writing.current=false;setSaving(false)}}
 }
 reload.current=()=>{if(!document.hidden)void load(date)};
 useEffect(()=>{void load(date)},[date,revision]);
 useEffect(()=>{
  const refresh=()=>reload.current();
  const timer=setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{++seq.current;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[]);
 const done=data?Object.keys(data.marks).length:0;
 const today=data&&data.date===data.today;
 const editable=!!manager&&today&&!owner&&!saving&&!error;
 return <>
  <header className={day.header}><div><div className="eyebrow">Daily operations · Apapacho</div><h1>ops</h1></div>
   <label>Operating date<input type="date" disabled={saving} max={data?.today} value={date||data?.date||''}
    onChange={e=>{setMessage('');setError('');setDate(e.target.value===data?.today?'':e.target.value)}}/></label>
  </header>
  {children}
  {error&&<p role="alert" className={s.error}>{error} <button className="btn" onClick={()=>void load(date)}>Refresh checklist</button></p>}
  {!data&&!error&&<p role="status">Reading shared checklist…</p>}
  {data&&<>
   <section className={day.progress} aria-label="Shared daily progress">
    <div><strong>{done} / {dailyItems.length} shared checks</strong><span>{dailyItems.length-done} remaining</span></div>
    <progress aria-label="Shared checks completed" value={done} max={dailyItems.length}/>
    <div><a href="#walkthroughs">{owner?'Manager walkthroughs':'My visit'} ↓</a>
    {owner?<a href="/operations/automation">Private summary →</a>:<a href="#actions">My follow-ups ↓</a>}</div>
   </section>
   <h2>Walkthrough progress</h2>
   <section aria-label="Saved walkthrough progress" className={s.people}>{data.team.map(p=><div key={p.id}><strong>{nameOf(p.id)}</strong>
    <span>{p.count} / {p.total} saved</span><progress aria-label={nameOf(p.id)+' walkthrough'} value={p.count} max={p.total}/></div>)}</section>
   <div className={day.controls}>
    <div className={ui.toggle} role="group" aria-label="Shared checks">
     <button aria-pressed={!remaining} onClick={()=>setRemaining(false)}>All checks</button>
     <button aria-pressed={remaining} onClick={()=>setRemaining(true)}>Remaining ({dailyItems.length-done})</button>
    </div>
    <div className={day.save}><span role="status">{message||(today?owner?'View only':'Checks save automatically':'History · View only')}</span>
    {date&&<button className="btn" disabled={saving} onClick={()=>setDate('')}>Today</button>}
    <button className="btn" disabled={saving} onClick={()=>void load(date)}>Refresh</button></div>
   </div>
   <div className={day.form}>
    {dailyGroups.map(g=>{
     const shown=g.items.filter(i=>!remaining||!data.marks[i.id]);
     const count=g.items.filter(i=>data.marks[i.id]).length;
     return shown.length?<details className={day.group} key={g.title+remaining+data.date} open>
      <summary><strong>{g.title}</strong><span data-complete={count===g.items.length}>{count} / {g.items.length}</span></summary>
      {shown.map(i=>{
       const by=data.marks[i.id];
       return <label className={day.check} key={i.id}>
        <input type="checkbox" checked={!!by} disabled={!editable||!!by&&by!==manager} onChange={()=>void load(data.date,i.id)}/>
        <span>{i.label}</span>{by&&<b className={s.by}>{nameOf(by)}</b>}
       </label>;
      })}
     </details>:null;
    })}
    {remaining&&done===dailyItems.length&&<p>All shared checks are complete.</p>}
   </div>
   <p className={ui.hint}>Managers can reopen their own checks. The operating day starts at 7 am Mexico City time.</p>
   {!today&&<p className={s.notice}>The selected date applies to the team checklist and progress. Check-in and checkout always use the current time.</p>}
  </>}
 </>;
}
