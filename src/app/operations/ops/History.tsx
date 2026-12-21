'use client';
import {useEffect,useState} from 'react';
import {nameOf,duration,totalMinutes,weekStart,weekStats,type Visit,openIssue} from '@/domain/ops-visits';
import {shiftServiceDate} from '@/domain/reporting-period';
import {opsUrl,useOpsTab} from '@/lib/use-ops-tab';
import {useAccessSession} from '@/components/AccessGate';
import s from './ops.module.css';

export const stamp=(at:string)=>new Date(at).toLocaleString('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function photoUrl(id:string,index:number,owner=false){
 return opsUrl+'?photo='+encodeURIComponent(id)+'&index='+index+(owner?'&summary':'');
}
export function VisitRecord({v,owner=false}:{v:Visit;owner?:boolean}){
 return <details className={s.record}><summary>{nameOf(v.personId)} · {stamp(v.start)} → {v.end?stamp(v.end)+' · '+duration(totalMinutes(v)):'Checked in'}</summary>
  {v.notes&&<p><b>Observed</b> · {v.notes}</p>}{v.corrected&&<p><b>Corrected</b> · {v.corrected}</p>}
  {v.checks.map((c,i)=>c.label==='Visit follow-up'&&!c.action&&!c.photo?null:<div className={s.line} key={i}>
    <strong>{c.status||(c.photo?'Photo':'Not checked')}</strong> · {c.label}
    {c.note&&<p>{c.note}</p>}
    {c.action&&<p>{c.fixed?'Corrected on site':nameOf(c.owner)+' · '+(c.due||'Due date pending')} · {c.action}</p>}
    {c.resolution&&<p>Resolved by {nameOf(c.resolution.by)} · {stamp(c.resolution.at)} · {c.resolution.note}</p>}
    {c.photo&&<a href={photoUrl(v.id,i,owner)} target="_blank" rel="noreferrer">View photo ↗</a>}
  </div>)}
 </details>;
}
export function OpsSummary(){
 const {user,profile}=useAccessSession();
 const visible=useOpsTab(user,profile);
 const [open,setOpen]=useState(false);
 const [reload,setReload]=useState(0);
 const [data,setData]=useState<{today:string;visits:Visit[]}>();
 const [error,setError]=useState(false);
 const [offset,setOffset]=useState(0);
 useEffect(()=>{
  if(!open||!visible)return;
  let live=true;
  setData(undefined);setError(false);
  void fetch(opsUrl+'?summary',{cache:'no-store',signal:AbortSignal.timeout(20000)}).then(async r=>{
   if(!r.ok)throw Error();
   const result=await r.json();if(live)setData(result);
  }).catch(()=>{if(live)setError(true)});
  return ()=>{live=false};
 },[open,reload,visible]);
 if(!visible)return null;
 const monday=data?shiftServiceDate(weekStart(data.today),offset*7):'';
 return <details className={s.box} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>OPS · Visit summary · Private</summary>
  <div className={s.row}>
   <button onClick={()=>setOffset(n=>n-1)}>Previous week</button>
   <button disabled={!offset} onClick={()=>setOffset(n=>n+1)}>Next week</button>
   <button onClick={()=>setReload(n=>n+1)}>Refresh visits</button>
  </div>
  {!data?<p role="status">{error?'Summary unavailable. Refresh visits to retry.':'Reading visits…'}</p>:<>
   <p>{monday} – {shiftServiceDate(monday,6)} · Mexico City</p>
   <small>Visits count on the check-in date. Hours include checked-out visits only. Expand a name to review notes and actions.</small>
   {weekStats(data.visits,monday).map(m=>{
    const active=data.visits.find(v=>v.personId===m.personId&&!v.end);
    return <details key={m.personId} className={s.record}>
     <summary><b>{m.name}</b> {active&&!offset&&<span className={s.tag}>Checked in · {stamp(active.start)}</span>}
      <span className={s.stats}><span>{m.rows.length} visits</span><span>{duration(m.minutes)}</span><span>{m.issues} flagged</span><span>{m.resolved} resolved</span></span>
     </summary>
     {m.rows.length?m.rows.map(v=><VisitRecord key={v.id} v={v} owner/>):<p>No visits started this week.</p>}
    </details>;
   })}
   <h3>Open follow-ups · All dates</h3>
   {data.visits.some(v=>v.end&&v.checks.some(openIssue))?data.visits.filter(v=>v.end).map(v=>v.checks.map((c,i)=>openIssue(c)&&<p className={s.line} key={v.id+i}><b>{nameOf(c.owner)} · {c.due<data.today?'Overdue · ':''}{c.due}</b> · {c.action} <small>From {nameOf(v.personId)} · {stamp(v.start)}</small></p>)):<p>No open follow-ups.</p>}
  </>}
 </details>;
}
