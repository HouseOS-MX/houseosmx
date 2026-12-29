'use client';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {partnerTimeline,partnerTeamChoices} from '@/domain/event-partner-timeline';
import {partnerPrintHtml} from '@/lib/event-partner-print';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
import styles from './PartnerTimeline.module.css';

export default function PartnerTimeline({event,plan,close}:{event:CalendarEvent;plan:EventPlan;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),frame=useRef<HTMLIFrameElement>(null);
 const original=useMemo(()=>partnerTimeline(event,plan),[event,plan]);
 const teams=useMemo(()=>partnerTeamChoices(plan),[plan]);
 const [title,setTitle]=useState(original.title),[location,setLocation]=useState(original.location||'');
 const [team,setTeam]=useState(''),[omit,setOmit]=useState(new Set<string>());
 const [edits,setEdits]=useState(new Map<string,string>());
 const [preview,setPreview]=useState(''),[ready,setReady]=useState(false),[error,setError]=useState('');
 const ids=new Set(teams.find(t=>t.team===team)?.ids);
 const rows=original.rows.filter(r=>!team||ids.has(r.id));
 const selected=rows.filter(r=>!omit.has(r.id)).map(({id,at,team,task})=>({at,team,task:(edits.get(id)??task).trim()}));
 const invalid=!title.trim()||selected.some(r=>!r.task);
 useEffect(()=>{
  const el=dialog.current!;
  el.showModal();
  return ()=>el.close();
 },[]);
 function review(){
  setError('');setReady(false);
  try{setPreview(partnerPrintHtml({title:title.trim(),date:original.date,location:location.trim(),rows:selected}));}
  catch{setError('Could not prepare this timeline. Check the selection and try again.');}
 }
 function print(){
  try{
   const child=frame.current?.contentWindow;
   if(!child||!ready)throw Error();
   child.focus();child.print();
  }catch{setError('Printing is unavailable. Try opening House OS in a browser with PDF printing.');}
 }
 return <dialog className={styles.dialog} ref={dialog} onCancel={close} aria-labelledby="partner-heading">
  <header><div><small>{original.date} · Mexico City time</small><h2 id="partner-heading">{preview?'PDF preview':'Partner timeline'}</h2></div>
   <button type="button" className="btn" onClick={close}>Close</button></header>
  {preview?<><p>Choose Save as PDF in the print dialog. Turn off browser headers and footers.</p>
   <iframe ref={frame} title="Partner timeline preview" sandbox="allow-same-origin allow-modals" srcDoc={preview}
    onLoad={()=>setReady(!!frame.current?.contentDocument?.body.innerText.trim())}/>
  </>:<>
   <p>Review the wording for private details. Changes here apply only to this copy. Staff assignments, notes and results are excluded.</p>
   <div className={styles.controls}>
    <label>Event title<input value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Location<input value={location} onChange={e=>setLocation(e.target.value)}/></label>
    <label>Team<select value={team} onChange={e=>setTeam(e.target.value)}><option value="">All teams</option>
     {teams.map(t=><option key={t.team}>{t.team}</option>)}</select></label>
   </div>
   <div className={styles.tools}><b>{selected.length} of {rows.length} tasks</b>
    <button className="btn" type="button" onClick={()=>setOmit(prev=>{const next=new Set(prev);for(const r of rows)if(selected.length===rows.length)next.add(r.id);else next.delete(r.id);return next;})}>
     {selected.length===rows.length?'Clear selection':'Select all'}</button>
   </div>
   <div className={styles.list}>
   {rows.map(({id,at,task,team},i)=><React.Fragment key={id}>
     {(!i||at?.slice(0,10)!==rows[i-1].at?.slice(0,10))&&<h3>{at?.slice(0,10)||'Time to confirm'}</h3>}
     <div className={styles.row}>
      <label><input type="checkbox" checked={!omit.has(id)} aria-label={'Include '+task}
       onChange={e=>{const next=new Set(omit);if(e.target.checked)next.delete(id);else next.add(id);setOmit(next);}}/>
       <span>{at?.slice(11)||'TBD'}<small>{team}</small></span></label>
      <textarea rows={2} value={edits.get(id)??task} disabled={omit.has(id)} aria-label={'Task '+(i+1)}
       onChange={e=>setEdits(new Map(edits).set(id,e.target.value))}/>
     </div>
    </React.Fragment>)}
    {!rows.length&&<p>No scheduled tasks in this brief.</p>}
   </div>
  </>}
  {error&&<p role="alert">{error}</p>}
  <footer>
   {preview?<><button className="btn" type="button" onClick={()=>{setPreview('');setError('');}}>Back to selection</button>
    <button className="btn primary" type="button" disabled={!ready} onClick={print}>Print / Save PDF</button></>:
    <><span>{invalid?'Fill in the title and selected tasks.':selected.length?'Only selected tasks will appear.':'Select a task to continue.'}</span>
    <button className="btn primary" type="button" disabled={invalid||!selected.length} onClick={review}>Preview PDF</button></>}
  </footer>
 </dialog>;
}
