'use client';
import React,{useEffect,useRef,useState} from 'react';
import {briefTeams,type Team} from '@/domain/event-board';
import {documentType,fileLimit,type BriefFile,type DocumentList} from '@/domain/event-documents';
import styles from './event-documents.module.css';

type Props={eventId?:string;date?:string;team?:Team};
type Kind='file'|'template';

export default function Documents({eventId,date,team}:Props){
 const [list,setList]=useState<DocumentList>();
 const [filter,setFilter]=useState<Team>(team??'Security');
 const [kind,setKind]=useState<Kind>(eventId?'file':'template');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [prepared,setPrepared]=useState<File>();
 const field=useRef<HTMLInputElement>(null);
 const sequence=useRef(0);
 const self=useRef({});
 const folder=!!eventId&&!team;
 const url=(extra:Record<string,string>)=>'/api/events/documents?'+new URLSearchParams({...eventId&&date?{id:eventId,date}:{},...extra});
 async function listing(){
  const response=await fetch(url({}),{cache:'no-store'});
  const data=await response.json();
  if(!response.ok||!data.ok||!Array.isArray(data.files)||!Array.isArray(data.templates))
   throw Error(data.error||'File list unavailable.');
  return data as DocumentList;
 }
 function reset(){setError('');setNotice('');setPrepared(undefined)}
 async function refresh(){
  const n=++sequence.current;
  reset();setBusy(true);
  try{
   const next=await listing();
   if(n===sequence.current)setList(next);
  }catch(e){if(n===sequence.current){setList(undefined);setError(e instanceof Error?e.message:'Refresh documents to try again.')}}
  finally{if(n===sequence.current)setBusy(false)}
 }
 useEffect(()=>{
  void refresh();
  const changed=(e:Event)=>{if((e as CustomEvent).detail!==self.current)void refresh()};
  window.addEventListener('brief-files-changed',changed);
  return ()=>{++sequence.current;window.removeEventListener('brief-files-changed',changed)};
 },[]);
 async function save(template?:BriefFile){
  const upload=template?undefined:field.current?.files?.[0];
  reset();
  if(!template&&(!upload||!upload.size||upload.size>fileLimit)){setError('Choose a nonempty PDF or DOCX up to 2 MB.');return}
  setBusy(true);
  const target=template?'file':kind;
  try{
   const response=await fetch(url({team:template?.team??filter,kind:target,op:template?'attach':'upload',file:template?.id??''}),{
    method:'POST',headers:{'x-brief-action':'save','x-brief-name':encodeURIComponent(upload?.name??''),'content-type':'application/octet-stream'},body:upload
   });
   const result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error||'Save unconfirmed. Refresh documents.');
   const latest=await listing();
   if(!(target==='template'?latest.templates:latest.files).some(row=>row.id===result.file?.id))throw Error('Refresh to confirm this file.');
   if(field.current&&upload)field.current.value='';
   window.dispatchEvent(new CustomEvent('brief-files-changed',{detail:self.current}));
   setList(latest);
   setNotice((target==='template'?'Saved in Provider templates':'Saved to this event')+' · '+result.file.name);
  }catch(e){setError(e instanceof Error?e.message:'Upload unconfirmed. Refresh before retrying.')}
  finally{setBusy(false)}
 }
 function download(file:File){
  const href=URL.createObjectURL(file),link=document.createElement('a');
  link.href=href;link.download=file.name;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(href),30000);
  setNotice('Download requested · '+file.name);
 }
 async function get(row:BriefFile,source:Kind,share:boolean){
  reset();setBusy(true);
  try{
   const response=await fetch(url({op:share?'share':'download',team:row.team,kind:source,file:row.id}),{cache:'no-store'});
   if(!response.ok)throw Error((await response.json()).error||'File unavailable.');
   const bytes=await response.blob();
   if(bytes.size!==row.size||bytes.type!==documentType(row.name))throw Error('File unavailable. Refresh documents.');
   const file=new File([bytes],row.name,{type:bytes.type});
   if(share)setPrepared(file);
   else download(file);
  }catch(e){setError(e instanceof Error?e.message:'File unavailable. Refresh documents.')}
  finally{setBusy(false)}
 }
 async function share(file:File){
  try{
   await navigator.share({files:[file]});
   setPrepared(undefined);setNotice('File passed to the share menu. Check delivery in the receiving app.');
  }catch(e){setError(e instanceof Error&&e.name==='AbortError'?'Sharing cancelled.':'Sharing unavailable. Download the file and attach it manually.')}
 }
 function renderRows(rows:BriefFile[],source:Kind){
  return rows.length?rows.map(row=><div key={row.id} className={styles.row}>
   <div><b>{row.name}</b><small>{row.team} · {row.fromTemplate?'Template attached by ':''}{row.by} · {new Date(row.at).toLocaleDateString('en-GB',{timeZone:'America/Mexico_City'})}</small></div>
   <div className={styles.buttons}>
    {source==='template'&&list?.canAttach&&(list.files.some(f=>f.id===row.id)?<small>Attached</small>:
     <button className="btn" type="button" disabled={busy} onClick={()=>void save(row)}>Attach to event</button>)}
    <button className="btn" type="button" disabled={busy} onClick={()=>void get(row,source,false)}>Download</button>
    <button className="btn" type="button" disabled={busy} onClick={()=>void get(row,source,true)}>Share</button>
   </div>
  </div>):<p>{source==='template'?'No templates for this team.':'No documents attached.'}</p>;
 }
 return <section className={styles.panel} aria-label={team?team+' documents':folder?'All event documents':'Provider template library'}>
  <div className={styles.buttons}>
   {!team&&!folder&&<label>Team <select value={filter} disabled={busy} onChange={e=>{reset();setFilter(e.target.value as Team);if(field.current)field.current.value=''}}>
    {Object.keys(briefTeams).map(t=><option key={t}>{t}</option>)}
   </select></label>}
   <button type="button" className="btn" disabled={busy} onClick={()=>void refresh()}>Refresh documents</button>
  </div>
  {list&&!folder&&(team?list.canAttach:list.canPublish)&&<div className={styles.upload}>
   {team&&list.canAttach&&list.canPublish&&<label>Save to <select value={kind} disabled={busy} onChange={e=>{reset();setKind(e.target.value as Kind);if(field.current)field.current.value=''}}>
    <option value="file">This event only</option><option value="template">Provider templates</option>
   </select></label>}
   {(!team||list.canAttach)&&<>
    {kind==='template'&&<small>Blank templates only. Planners and assigned leads across events can access these files.</small>}
    <div className={styles.buttons}>
     <input ref={field} type="file" accept=".pdf,.docx" aria-label={filter+' document'} disabled={busy}/>
     <button type="button" className="btn primary" disabled={busy} onClick={()=>void save()}>{kind==='file'?'Upload file':'Upload template'}</button>
    </div>
    <small>PDF or DOCX · 2 MB max</small>
   </>}
  </div>}
  {busy&&<p role="status">Checking documents…</p>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {prepared&&<div className={styles.confirm}>
   <b>{prepared.name}</b>
   <p>{navigator.canShare?.({files:[prepared]})?'Choose the intended recipient in the share menu.':'Download this file and attach it in your messaging app.'}</p>
   <div className={styles.buttons}>
    {navigator.canShare?.({files:[prepared]})&&<button type="button" className="btn primary" onClick={()=>void share(prepared)}>Open share menu</button>}
    <button type="button" className="btn" onClick={()=>download(prepared)}>Download a copy</button>
    <button type="button" className="btn" onClick={reset}>Cancel</button>
   </div>
  </div>}
  {list&&eventId&&<><b>Event files</b>{renderRows(list.files.filter(f=>!team||f.team===team||(f.team==='External partners'&&f.fromTemplate)),'file')}</>}
  {list&&!folder&&<><b>Provider templates</b>{renderRows(list.templates.filter(f=>f.team===filter),'template')}</>}
  {list&&!folder&&filter!=='External partners'&&list.templates.some(row=>row.team==='External partners')&&
    <details><summary>Shared provider templates</summary>
     {renderRows(list.templates.filter(row=>row.team==='External partners'),'template')}
    </details>}
 </section>;
}
