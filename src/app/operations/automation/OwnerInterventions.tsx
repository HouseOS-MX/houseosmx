'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {classifications,currentClass,dayInMexico,weekCounts,type LogView} from '@/domain/owner-interventions';
import s from './interventions.module.css';

const endpoint='/api/operations/owner-interventions';
const stamp=(at:string)=>new Date(at).toLocaleString('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'});
const options=classifications.map(c=><option key={c}>{c}</option>);
export default function OwnerInterventions(){
 const [log,setLog]=useState<LogView>();
 const [hidden,setHidden]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [search,setSearch]=useState('');
 const [status,setStatus]=useState('');
 const [date,setDate]=useState('');
 const [adding,setAdding]=useState(false);
 const [review,setReview]=useState('');
 const sequence=useRef(0);
 const history=useRef<HTMLDetailsElement>(null);
 async function load(command?:object){
  const token=++sequence.current;
  setBusy(true);
  setMessage(command?'Saving…':'');
  try{
   const response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(30000),...(command?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command)}:{})});
   if(token!==sequence.current)return;
   if([401,403].includes(response.status)){setLog(undefined);setHidden(true);return}
   if(!response.ok){
    setMessage(response.status===409?'The log changed. Refresh and check history before saving again.':
     response.status===400?'Check the date and required fields. Choose a different classification when reviewing.':
     command?'Save unconfirmed. Refresh and check history before retrying.':'The private log is unavailable. Try refreshing.');
    return;
   }
   const next:LogView=await response.json();
   if(token!==sequence.current)return;
   setLog(next);
   if(command){
    if(history.current)history.current.open=true;
    setMessage('Saved and verified in history.');
    setAdding(false);setReview('');setSearch('');setStatus('');setDate('');
   }
  }catch{if(token===sequence.current)setMessage(command?'Save unconfirmed. Refresh and check history before retrying.':'Couldn’t refresh the log. Try again.')}
  finally{if(token===sequence.current)setBusy(false)}
 }
 useEffect(()=>{void load();return ()=>{sequence.current++}},[]);
 useEffect(()=>{
  if(!log||busy||adding||review||(message&&!message.startsWith('Saved')))return;
  const timer=setInterval(()=>{if(!document.hidden&&dayInMexico(new Date())!==log.today)void load()},60000);
  return ()=>clearInterval(timer);
 },[log,busy,adding,review,message]);
 function save(event:FormEvent<HTMLFormElement>,entryId?:string){
  event.preventDefault();
  if(!log||busy)return;
  void load({...Object.fromEntries(new FormData(event.currentTarget)),kind:entryId?'review':'add',entryId,revision:log.revision});
 }
 if(hidden||(!log&&!message))return null;
 const counts=log&&weekCounts(log);
 const rows=log?.entries.filter(e=>(!status||currentClass(log,e)===status)&&(!date||e.date===date)&&
  [e.area,e.issue,e.action,e.evidence].join(' ').toLowerCase().includes(search.trim().toLowerCase())).reverse().sort((a,b)=>b.date.localeCompare(a.date))??[];
 return <section aria-label="Owner interventions" className={s.card}>
  <header><div><small>Management independence · Private</small><h2>Owner interventions</h2></div>
   <button type="button" disabled={busy} onClick={()=>void load()}>Refresh</button>
   {log&&<button type="button" className={s.primary} disabled={busy||adding||!!review} onClick={()=>setAdding(true)}>+ Add intervention</button>}
  </header>
  {message&&<p role="status">{message}</p>}
  {log&&counts&&<>
   <div className={s.figures}>
    <div>All time<b>{counts.total}</b></div><div>This week<b>{counts.thisWeek}</b></div>
    <div>Last week<b>{counts.previous}</b></div><div>Avoidable this week<b>{counts.avoidable}</b></div>
   </div>
   <p>Week of {counts.monday} · Mexico City · Goal of 0 avoidable · {counts.pending} pending review · {counts.required} owner required</p>
   {adding&&<form onSubmit={e=>save(e)}>
    <fieldset disabled={busy} className={s.fields}>
     <label>Date<input name="date" type="date" required max={log.today} defaultValue={log.today}/></label>
     <label>Area<input name="area" required maxLength={120} list="intervention-areas"/></label>
     <datalist id="intervention-areas">{Array.from(new Set(log.entries.map(e=>e.area))).sort().map(a=><option key={a}>{a}</option>)}</datalist>
     <label>Classification<select name="classification">{options}</select></label>
     <label>What happened?<textarea name="issue" required maxLength={2000}/></label>
     <label>What did you do?<textarea name="action" required maxLength={2000}/></label>
     <label>Evidence or follow-up (optional)<textarea name="evidence" maxLength={3000}/></label>
     <button className={s.primary}>Save intervention</button><button type="button" onClick={()=>setAdding(false)}>Cancel</button>
    </fieldset>
   </form>}
   <details ref={history}><summary>History ({log.entries.length})</summary>
    <fieldset className={s.fields} disabled={!!review}>
     <label>Search area or notes<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
     <label>Intervention date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
     <label>Classification<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All</option>{options}</select></label>
    </fieldset>
    {!rows.length&&<p>No matching entries.</p>}
    {rows.map(entry=>{
     const current=currentClass(log,entry);
     return <details key={entry.id}>
      <summary>{entry.date} · {entry.area} · {current}</summary>
      <p>{entry.issue}</p><p><strong>Owner action</strong> · {entry.action}</p>
      {entry.evidence&&<p><strong>Evidence or follow-up</strong> · {entry.evidence}</p>}
      <p>{entry.source} · {entry.source==='Workbook'?'Imported':'Added'} {stamp(entry.recordedAt)} · Originally {entry.classification}</p>
      {log.decisions.filter(d=>d.entryId===entry.id).map((d,i)=><p key={i}>{stamp(d.at)} · {d.classification} · {d.note}</p>)}
      {review===entry.id?<form onSubmit={e=>save(e,entry.id)}><fieldset className={s.fields} disabled={busy}>
       <label>New classification<select required defaultValue="" name="classification"><option value="" disabled>Choose…</option>{classifications.filter(c=>c!==current).map(c=><option key={c}>{c}</option>)}</select></label>
       <label>Reason<textarea name="note" maxLength={1000} required/></label>
       <button className={s.primary}>Save review</button><button type="button" onClick={()=>setReview('')}>Cancel</button>
      </fieldset></form>:<button type="button" disabled={busy||adding||!!review} onClick={()=>setReview(entry.id)}>Review classification</button>}
     </details>
    })}
   </details>
  </>}
 </section>;
}
