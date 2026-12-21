'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {Daily} from './Daily';
import ui from '../operations-review.module.css';
import day from '../house-manager/day.module.css';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {opsUrl} from '@/lib/use-ops-tab';
import {managers,choices,nameOf,type Visit,type Personal,type Check,totalMinutes,duration} from '@/domain/ops-visits';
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
 const [preview,setPreview]=useState(false);
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [denied,setDenied]=useState(false);
 const [problem,setProblem]=useState(false);
 const [answers,setAnswers]=useState<Record<string,string>>({});
 const sequence=useRef(0);
 const current=view?.visits.find(v=>!v.end);
 const draft=useStaffDraft('ops-visit:'+current?.id);
 let visit=current;
 const raw=draft.fields.visit;
 const base=JSON.stringify(current&&[current.notes,current.corrected,current.checks.map(c=>[c.status,c.note,c.action,c.due,c.owner,c.fixed])]);
 const conflict=!!raw&&!!current&&draft.fields.base!==base;
 if(current&&raw){
  try{
   const local=JSON.parse(raw) as Visit;
   if(local.id===current.id&&local.start===current.start&&local.checks.length===current.checks.length)
    visit={...current,notes:local.notes,corrected:local.corrected,checks:local.checks.map((c,i)=>({...c,photo:current.checks[i].photo}))};
  }catch{/* Fall back to the last saved visit. */}
 }
 const manager=managers.find(m=>m.personId===view?.manager);
 async function send(kind='read',extra:Record<string,unknown>={},file?:File){
  const token=++sequence.current;
  setBusy(true);setProblem(false);setMessage(kind==='read'?'Reading visits…':'Saving…');
  try{
   const body={kind,revision:view?.revision,visit:visit?.id,notes:visit?.notes,corrected:visit?.corrected,checks:visit?.checks,...extra};
   const photo=file?'?visit='+visit?.id+'&index='+extra.index+'&revision='+view?.revision:'';
   const r=await fetch(opsUrl+(owner?'?access&summary':photo),{cache:'no-store',signal:AbortSignal.timeout(25000),...(kind!=='read'?{
    method:'POST',headers:{'Content-Type':file?'image/jpeg':'application/json','x-ops-user':userId},
    body:file?await compress(file):JSON.stringify(body)}:{})});
   const data=await r.json().catch(()=>null);
   if(token!==sequence.current)return;
   if(r.status===401||r.status===403){setPreview(false);setView(undefined);setDenied(true);setMessage('This page is reserved for the four linked ops accounts and the owner.');return}
   if(!r.ok||!data)throw Error(r.status===409?'Another save may have changed this visit. Refresh before continuing.':data?.error||'Could not confirm the save. Refresh to check before trying again.');
   if(owner){setPreview(data.preview===true);setMessage('');return}
   if(kind==='finish'||kind==='save')draft.clear();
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
  update({checks:visit!.checks.map((c,i)=>index===i?{...c,...change}:c)});
 }
 const completed=view?.visits.filter(v=>v.end)||[];
 const missing=visit?.checks.filter(c=>!c.status||c.status==='Needs attention'&&(!c.action.trim()||!c.fixed&&!c.due)).length||0;
 return <div className={ui.page+' '+day.page+' '+s.page}>
  {(preview||manager)&&!denied&&<Daily owner={owner} userId={userId} manager={manager?.personId} revision={view?.revision}>
   {manager&&<section className={s.arrival}>
    <div><strong>{manager.name} · {manager.role}</strong>
     <p>{visit?'Checked in · '+stamp(visit.start)+' · Save progress before leaving this page.':'Check in on arrival and check out when you leave. The owner sees your times and duration. No location tracking.'}</p>
    </div>
    {!visit?<button className="btn primary" disabled={busy} onClick={()=>void send('start')}>Check in</button>:<a className="btn" href="#visit-end">Go to checkout ↓</a>}
   </section>}
  </Daily>}
  <div id="walkthroughs" className={s.anchor}/>
  {message&&<p className={problem?s.error:s.notice} role={problem?'alert':'status'}>{message}</p>}
  {draft.error&&<p role="alert">{draft.error}</p>}
  {problem&&<button disabled={busy} onClick={()=>void send()}>Refresh visits</button>}
  {preview&&<section className={day.form}><h2>Walkthroughs</h2><p>Each manager records their own visit. Review visit times, notes and follow-ups in <a href="/operations/automation">Deeper House</a>.</p>
    {managers.map(m=><details key={m.personId} className={day.group}><summary><strong>{m.name} · {m.role}</strong></summary><ol>{m.items.map(item=><li key={item}>{item}</li>)}</ol></details>)}</section>}
  {manager&&view&&!denied&&<>
   <h2>{visit?'My visit · '+stamp(visit.start):'Check in above to start your walkthrough'}</h2>
   <small>The team sees shared checks and saved walkthrough counts. Only you and the owner see your visit times, notes and photos. The assigned manager sees the follow-up action and due date.</small>
   {conflict&&<div role="alert" className={s.box}>Another save changed this visit. Copy any unsaved notes below before loading the saved version. <button onClick={()=>draft.clear()}>Discard this draft and load saved visit</button></div>}
   {visit&&<fieldset className={s.box} disabled={busy||conflict}>
    <div className={s.row}><h2>{manager.role} walkthrough</h2><b>{visit.checks.length-missing} / {visit.checks.length} ready</b></div>
    <p>For issues, record what you fixed or assign a next step. Keep guest and payment details out of notes and photos.</p>
    {visit.checks.map((c,i)=><section key={i} className={s.line}>
     <div className={s.check}><b id={'item'+i}>{i+1}. {c.label}</b>
      <div role="group" aria-labelledby={'item'+i} className={s.choice}>{choices.map(status=><button key={status} aria-pressed={status===c.status} onClick={()=>item(i,{status})}>{status}</button>)}</div>
     </div>
     <details open={!!c.note||!!c.photo||c.status==='Needs attention'||undefined}>
      <summary>Note or photo{c.photo?' · attached':''}</summary>
      <label>Observation<textarea maxLength={1200} value={c.note} onChange={e=>item(i,{note:e.target.value})}/></label>
      {c.photo?<a href={photoUrl(visit!.id,i)} target="_blank" rel="noreferrer">View photo ↗</a>:<label>Add photo<input type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void send('photo',{index:i},f)}}/></label>}
     </details>
     {c.status==='Needs attention'&&<div className={s.action}>
      <label className={s.tick}><input type="checkbox" checked={c.fixed} onChange={e=>item(i,{fixed:e.target.checked})}/>Corrected on site</label>
      <label>{c.fixed?'What did you fix?':'Next action · shared with the assigned manager'}<textarea value={c.action} maxLength={1200} onChange={e=>item(i,{action:e.target.value})}/></label>
      {!c.fixed&&<div className={s.pair}><label>Responsible manager<select value={c.owner} onChange={e=>item(i,{owner:e.target.value})}>{managers.map(m=><option key={m.personId} value={m.personId}>{m.name}</option>)}</select></label>
       <label>Due date<input type="date" value={c.due} onChange={e=>item(i,{due:e.target.value})}/></label></div>}
     </div>}
    </section>)}
    <section className={s.line} id="visit-end"><h2>Field notes</h2>
     <div className={s.pair}>
      <label>What did you observe?<textarea rows={3} maxLength={3000} value={visit.notes} onChange={e=>update({notes:e.target.value})}/></label>
      <label>What did you correct?<textarea rows={3} maxLength={2000} value={visit.corrected} onChange={e=>update({corrected:e.target.value})}/></label>
     </div>
     <p>Open actions appear under the responsible manager’s follow-ups after checkout.</p>
    </section>
    <div className={s.footer}><small aria-live="polite">{busy?'Saving…':raw?'Unsaved changes · This tab only':message||'Up to date'}{missing?' · '+missing+' incomplete':''}</small>
     <button onClick={()=>void send('save')}>Save progress</button>
     <button className={s.primary} disabled={missing>0} onClick={()=>void send('finish')}>Check out</button>
    </div>
   </fieldset>}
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
