'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {Daily} from './Daily';
import ui from '../operations-review.module.css';
import day from '../house-manager/day.module.css';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {opsUrl} from '@/lib/use-ops-tab';
import {opsPeople,nameOf,type Visit,type Personal,type Check,totalMinutes,duration} from '@/domain/ops-visits';
import {VisitRecord,stamp,photoUrl} from './History';
import s from './ops.module.css';

export default function Ops(){
 const {user,verification}=useAccessSession();
 if(verification!=='AUTHENTICATED')return <p>Checking your account…</p>;
 return <Workspace key={user.id} owner={user.role==='Owner'} userId={user.id}/>;
}

async function compress(file:File){
 const image=await createImageBitmap(file);
 const scale=Math.min(1,1400/Math.max(image.width,image.height));
 const canvas=document.createElement('canvas');
 canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
 canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);image.close();
 return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(),'image/jpeg',.84));
}

function Workspace({owner,userId}:{owner:boolean;userId:string}){
 const [view,setView]=useState<Personal>();
 const [clock,setClock]=useState(Date.now);
 useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),15000);return ()=>clearInterval(timer)},[]);
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [denied,setDenied]=useState(false);
 const [problem,setProblem]=useState(false);
 const [answers,setAnswers]=useState<Record<string,string>>({});
 const sequence=useRef(0);
 const current=view?.visits.find(v=>!v.end);
 const manager=opsPeople.find(m=>m.personId===view?.manager);
 const draft=useStaffDraft('ops-visit:'+(current?.id||'planned'));
 const base=JSON.stringify(current?[current.notes,current.corrected,current.checks.map(c=>[c.status,c.note,c.action,c.due,c.owner,c.fixed])]:[]);
 const raw=draft.fields.visit;
 const conflict=!!raw&&draft.fields.base!==base;
 let visit:Visit=current??{id:'',userId,personId:view?.manager||'',start:'',notes:'',corrected:'',
  checks:[{label:'Visit follow-up',note:'',action:'',due:'',owner:view?.manager||'',fixed:false,status:''}]};
 if(raw){
  try{
   const local=JSON.parse(raw) as Visit;
   if(local.id===visit.id&&local.start===visit.start&&local.checks.length===visit.checks.length)
    visit={...visit,notes:local.notes,corrected:local.corrected,checks:local.checks.map((c,i)=>({...c,photo:visit.checks[i].photo}))};
  }catch{/* Fall back to the last saved visit. */}
 }
 async function send(kind='read',extra:Record<string,unknown>={},file?:File){
  const token=++sequence.current;
  setBusy(true);setProblem(false);setMessage(kind==='read'?'Reading visits…':'Saving…');
  try{
   const body={kind,revision:view?.revision,visit:visit?.id,notes:visit?.notes,corrected:visit?.corrected,checks:visit?.checks,...extra};
   const photo=file?'?visit='+visit?.id+'&index='+extra.index+'&revision='+view?.revision:'';
   const r=await fetch(opsUrl+photo,{cache:'no-store',signal:AbortSignal.timeout(25000),...(kind!=='read'?{
    method:'POST',headers:{'Content-Type':file?'image/jpeg':'application/json','x-ops-user':userId},
    body:file?await compress(file):JSON.stringify(body)}:{})});
   const data=await r.json().catch(()=>null);
   if(token!==sequence.current)return;
   if(r.status===401||r.status===403){setView(undefined);setDenied(true);setMessage('This page is reserved for the four linked OPS accounts and the owner.');return}
   if(!r.ok||!data)throw Error(r.status===409?'Another save may have changed this visit. Refresh before continuing.':data?.error||'Could not confirm the save. Refresh to check before trying again.');
   if(kind==='start'||kind==='finish'||kind==='save')draft.clear();
   setView(data);
   if(kind==='finish')window.scrollTo(0,0);
   const completed:Visit|undefined=kind==='finish'?data.visits.find((v:Visit)=>v.id===visit?.id):undefined;
   setMessage(completed?'Checked out · '+duration(totalMinutes(completed))+' · Saved in Visit history.':
    kind==='start'?'Checked in at Apapacho.':kind==='save'?'Progress saved.':kind==='photo'?'Photo saved.':kind==='resolve'?'Follow-up resolved.':'');
  }catch(e){if(token===sequence.current){setProblem(true);setMessage(e instanceof Error&&e.name==='Error'?e.message:'Could not confirm this action. Refresh to check.')}}
  finally{if(token===sequence.current)setBusy(false)}
 }
 useEffect(()=>{void send();return ()=>{sequence.current++}},[]);
 function update(change:Partial<Visit>){
  draft.update({visit:JSON.stringify({...visit,...change}),base});setMessage('');setProblem(false);
 }
 function item(index:number,change:Partial<Check>){
  update({checks:visit.checks.map((c,i)=>index===i?{...c,...change}:c)});
 }
 const completed=view?.visits.filter(v=>v.end)||[];
 const elapsed=current?duration(Math.max(0,Math.floor((clock-Date.parse(current.start))/60000))):'';
 return <div className={ui.page+' '+day.page+' '+s.page}>
  {(!manager||denied)&&<><p role="status">{message}</p>{problem&&<button onClick={()=>void send()}>Retry</button>}</>}
  {manager&&view&&!denied&&<>
   <Daily owner={owner} userId={userId} manager={manager.personId}>
    <section className={s.box} aria-label="My visit">
     <div className={s.row}>
      <div><h2>{manager.name} · {current?'Checked in':'Checked out'}</h2>
       <small>{current?stamp(current.start)+' · '+elapsed:completed[0]?.end?'Last checkout · '+stamp(completed[0].end):'Check in on arrival and out when you leave.'}</small>
      </div>
      <div className={s.buttons}>
       <button className={!current?s.primary:''} disabled={busy||!!current||conflict} onClick={()=>void send('start')}>Check in</button>
       <button className={current?s.primary:''} disabled={busy||!current||conflict} onClick={()=>void send('finish')}>Check out</button>
      </div>
     </div>
     {message&&<p className={problem?s.error:s.notice} role={problem?'alert':'status'}>{message}</p>}
     {draft.error&&<p role="alert">{draft.error}</p>}
     {problem&&<button disabled={busy} onClick={()=>void send()}>Refresh visits</button>}
     {conflict&&<div role="alert">This visit changed. Copy unsaved notes before reloading. <button onClick={()=>draft.clear()}>Discard draft and load saved visit</button></div>}
     <fieldset disabled={busy||conflict} className={s.fields}>
      <div className={s.pair}>
       <label>Observations<textarea rows={2} maxLength={3000} placeholder="What did you observe?" value={visit.notes} onChange={e=>update({notes:e.target.value})}/></label>
       <label>Corrections<textarea rows={2} maxLength={2000} placeholder="What did you fix on site?" value={visit.corrected} onChange={e=>update({corrected:e.target.value})}/></label>
      </div>
      {visit.checks.map((c,i)=><div key={i}>
       {c.label!=='Visit follow-up'&&<p>{c.label} · {c.status} {c.note}</p>}
       <div className={s.follow}>
        <label>{c.fixed?'Corrected on site':'Follow-up'}<input value={c.action} placeholder="Next action" maxLength={1200} onChange={e=>item(i,{action:e.target.value,status:e.target.value?'Needs attention':''})}/></label>
        {!c.fixed&&<>
         <label>Responsible person<select value={c.owner} onChange={e=>item(i,{owner:e.target.value})}>{opsPeople.map(m=><option key={m.personId} value={m.personId}>{m.name}</option>)}</select></label>
         <label>Due date<input type="date" value={c.due} onChange={e=>item(i,{due:e.target.value})}/></label>
        </>}
       </div>
       {c.photo?<a href={photoUrl(visit.id,i)} target="_blank" rel="noreferrer">View photo ↗</a>:<label className={s.file}>Add photo{!current?' after check-in':''}<input disabled={!current} type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void send('photo',{index:i},f)}}/></label>}
      </div>)}
      <div className={s.row}>
       <small>{current?raw?'Unsaved changes · This tab only':'Checkout saves notes and sends assigned follow-ups.':'Check in to save your notes.'}</small>
       <button disabled={!current} onClick={()=>void send('save')}>Save notes</button>
      </div>
     </fieldset>
     <small>Only you and Mario see your visit times, notes and photos. The assigned person sees the follow-up after checkout. No location tracking.</small>
    </section>
   </Daily>
    <section id="actions" className={s.box}><div className={s.row}><h2>My follow-ups · {view.tasks.length}</h2><button disabled={busy} onClick={()=>void send()}>Refresh follow-ups</button></div>
    {!view.tasks.length&&<p>No open actions assigned to you.</p>}
    {view.tasks.map(t=>{const key=t.visit+':'+t.index;return <div className={s.line} key={key}>
     <small>{t.due<view.today?'Overdue':'Due'} {t.due} · From {nameOf(t.from)}</small><p><strong>{t.action}</strong></p>
     <label>Resolution<textarea value={answers[key]||''} maxLength={1200} onChange={e=>setAnswers({...answers,[key]:e.target.value})}/></label>
     <button disabled={busy||!answers[key]?.trim()} onClick={()=>void send('resolve',{from:t.from,visit:t.visit,index:t.index,note:answers[key]})}>Mark resolved</button>
    </div>})}
   </section>
   <section className={s.box}><h2>Visit history · {completed.length}</h2>
    {completed.length?completed.map(v=><VisitRecord key={v.id} v={v}/>):<p>Checked-out visits will appear here.</p>}
   </section>
  </>}
 </div>;
}
