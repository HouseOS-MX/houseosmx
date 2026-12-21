'use client';
import {useEffect,useRef,useState} from 'react';
import {type Group,type DailyView} from '@/domain/ops-day';
import {nameOf} from '@/domain/ops-visits';
import {opsUrl} from '@/lib/use-ops-tab';
import ui from '../operations-review.module.css';
import day from '../house-manager/day.module.css';
import s from './ops.module.css';

export function Daily({owner,userId,manager,children}:{children:React.ReactNode;owner:boolean;userId:string;manager:string}){
 const [date,setDate]=useState('');
 const [data,setData]=useState<DailyView>();
 const [remaining,setRemaining]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const [editing,setEditing]=useState<Group[]>();
 const seq=useRef(0);
 const writing=useRef(false);
 const reload=useRef<()=>void>(()=>{});
 async function load(selected:string,item?:string,groups?:Group[]){
  if(writing.current)return;
  const token=++seq.current;
  const write=!!(item||groups)&&!!data;
  if(write){writing.current=true;setSaving(true);setMessage('Saving…')}
  if(!write&&selected&&data?.date!==selected)setData(undefined);
  try{
   const r=await fetch(opsUrl+'?day='+encodeURIComponent(selected),{
    cache:'no-store',signal:AbortSignal.timeout(20000),...(write?{method:'POST',
    headers:{'content-type':'application/json','x-ops-user':userId},
    body:JSON.stringify(item?{date:selected,item,done:!data.marks[item]}:{kind:'edit',date:selected,groups,edition:data.edition})}:{})});
   const result=await r.json().catch(()=>null);
   if(token!==seq.current)return;
   if(!r.ok||!result?.groups||!result.marks){
    if(r.status===401||r.status===403)setData(undefined);
    throw Error(result?.error||(r.status===409?'Another save arrived. Refresh to see the latest checks.':'Could not confirm the shared checklist. Refresh before continuing.'));
   }
   setData(result);setError('');
   if(groups){setEditing(undefined);setRemaining(false)}
   setMessage(groups?'Checklist saved for today and future days.':item?(result.marks[item]?'Saved · '+nameOf(result.marks[item]):'Check reopened.'):'');
  }catch(e){if(token===seq.current){setError(e instanceof Error&&e.name==='Error'?e.message:'Refresh to confirm the latest checks.');setMessage('')}}
  finally{if(write){writing.current=false;setSaving(false)}}
 }
 reload.current=()=>{if(!document.hidden&&!editing)void load(date)};
 useEffect(()=>{void load(date)},[date]);
 useEffect(()=>{
  const refresh=()=>reload.current();
  const timer=setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{++seq.current;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[]);
 function edit(section:number,items:Group['items']){
  setEditing(current=>current?.map((g,index)=>index===section?{...g,items}:g));
 }
 const total=data?.groups.reduce((n,g)=>n+g.items.length,0)??0;
 const done=data?Object.keys(data.marks).length:0;
 const today=data&&data.date===data.today;
 const editable=!!manager&&today&&!saving&&!error;
 return <>
  <header className={day.header}><div><div className="eyebrow">Daily operations · Apapacho</div><h1>OPS</h1></div>
   <label>Operating date<input type="date" disabled={saving||!!editing} max={data?.today} value={date||data?.date||''}
    onChange={e=>{setMessage('');setError('');setDate(e.target.value===data?.today?'':e.target.value)}}/></label>
  </header>
  {children}
  {error&&!editing&&<p role="alert" className={s.error}>{error} <button className="btn" onClick={()=>void load(date)}>Refresh checklist</button></p>}
  {!data&&!error&&<p role="status">Reading shared checklist…</p>}
  {data&&<>
   <section className={day.progress} aria-label="Shared daily progress">
    <div><strong>{done} / {total} shared checks</strong><span>{total-done} remaining</span></div>
    <progress aria-label="Shared checks completed" value={done} max={total}/>
    <div><a href="#actions">My follow-ups ↓</a>{owner&&<a href="/operations/automation">Private summary →</a>}</div>
   </section>
   {editing?<section className={s.box} aria-label="Edit shared checklist">
    <h2>Edit checklist</h2>
    <p>Changes apply to everyone from today. Rewritten checks start unchecked. Previous completions stay in history.</p>
    <fieldset className={s.fields} disabled={saving}>
     {editing.map(({title,items},index)=><div key={title} className={s.line}>
      <strong>{title}</strong>
      {items.map((item,i)=>{
       function move(to:number){
        const copy=items.slice();
        copy.splice(to,0,...copy.splice(i,1));edit(index,copy);
       }
       return <div key={item.id} className={s.editRow}>
        <textarea rows={2} maxLength={240} placeholder="New check" aria-label={title+' check '+(i+1)} value={item.label} onChange={e=>edit(index,items.map((row,j)=>j===i?{...row,label:e.target.value}:row))}/>
        <button aria-label={'Move check '+(i+1)+' up in '+title} disabled={!i} onClick={()=>move(i-1)}>↑</button>
        <button aria-label={'Move check '+(i+1)+' down in '+title} disabled={i===items.length-1} onClick={()=>move(i+1)}>↓</button>
        <button onClick={()=>edit(index,items.filter((_,j)=>i!==j))}>Remove</button>
       </div>
      })}
      <button disabled={items.length>=30} onClick={()=>edit(index,[...items,{id:crypto.randomUUID(),label:''}])}>+ Add check</button>
     </div>)}
    </fieldset>
    <div className={s.editorBar}>
     <span role="status">{error||message}</span>
     <button disabled={saving} onClick={()=>{setEditing(undefined);setError('');void load(date)}}>Cancel</button>
     <button className={s.primary} disabled={saving} onClick={()=>void load(data.date,undefined,editing)}>Save checklist</button>
    </div>
   </section>:<>
   <div className={day.controls}>
    <div className={ui.toggle} role="group" aria-label="Shared checks">
     <button aria-pressed={!remaining} onClick={()=>setRemaining(false)}>All checks</button>
     <button aria-pressed={remaining} onClick={()=>setRemaining(true)}>Remaining ({total-done})</button>
    </div>
    <div className={day.save}><span role="status">{message||(today?'Checks save automatically':'History · View only')}</span>
    {today&&<button className="btn" disabled={!editable} onClick={()=>{++seq.current;setMessage('');setEditing(data.groups)}}>Edit checklist</button>}
    {date&&<button className="btn" disabled={saving} onClick={()=>setDate('')}>Today</button>}
    <button className="btn" disabled={saving} onClick={()=>void load(date)}>Refresh</button></div>
   </div>
   <div className={day.form}>
    {data.groups.map(g=>{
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
    {remaining&&done===total&&<p>All shared checks are complete.</p>}
   </div>
   {!!data.retired.length&&<details className={s.box}><summary>Earlier completions · {data.retired.length}</summary>{data.retired.map((r,i)=><p key={i}>{r.label} · {nameOf(r.by)}</p>)}</details>}
   <p className={ui.hint}>{data.edited&&<>Edited by {nameOf(data.edited.by)} · </>}You can reopen your own checks. The operating day starts at 7 am Mexico City time.</p>
   </>}
   {!today&&<p className={s.notice}>The selected date applies to the team checklist and progress. Check-in and checkout always use the current time.</p>}
  </>}
 </>;
}
