"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {staffSubmissionId,useStaffDraft} from '@/lib/use-staff-draft';
import {getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
import type {IncidentTime,SafetyEvent} from '@/domain/ops-safety';
import type {GuestCase} from '@/domain/types';
import ui from './incident-timeline.module.css';

const actions=['Staff response','Manager notified','Emergency call','Help arrived','Handover','First contact','Incident time'];
const cdmx=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const known=(value?:string)=>value&&Number.isFinite(Date.parse(value))?value:undefined;
const stamp=(value?:string)=>value&&known(value)?cdmx.format(new Date(value)):'Time unknown';
const recorded=(at?:string):IncidentTime=>known(at)?{precision:'exact',at}:{precision:'unknown'};
const instant=(when?:IncidentTime)=>when?.precision==='unknown'?undefined:known(when?.at);
const order=(time:IncidentTime)=>{const at=instant(time);return at?Date.parse(at):Infinity;};

function delay(when:IncidentTime|undefined,filed:string){
 const first=instant(when);
 if(!first||!known(filed))return 'Time from first contact to filing is unknown.';
 const difference=Date.parse(filed)-Date.parse(first);
 if(difference<0)return 'Check the times. First contact was recorded after filing.';
 const minutes=Math.floor(difference/60000);
 const elapsed=minutes===0?'Under 1 min':[minutes>=1440?Math.floor(minutes/1440)+' d':'',minutes%1440>=60?Math.floor(minutes%1440/60)+' h':'',minutes%60?minutes%60+' min':''].filter(Boolean).join(' ');
 return (when?.precision==='estimated'?'About ':'')+elapsed+' from first contact to filing';
}

type Entry={id:string;when:IncidentTime;title:string;note?:string;credit?:string};
function Chronology({row,events}:{row:GuestCase;events:SafetyEvent[]}){
 const intake=row.intake;
 const received=intake?.received??recorded();
 const happened=intake?.happened??recorded(row.conduct?.occurredAt);
 const actor=row.filedBy||row.humanAttribution?.created?.actorName||'Staff member unrecorded';
 const additions=events.filter(event=>event.action==='First contact'&&instant(event.when));
 const first=instant(received)?received:additions.length===1?additions[0].when:undefined;
 // A later statement supplements the original report without overwriting it.
 const moreIncidentDetails=events.some(event=>event.action==='Incident time');
 const entries:Entry[]=[
  {id:'incident',when:happened,title:moreIncidentDetails?'Incident time at filing':'Incident time'},
  {id:'first',when:received,title:additions.length?'First contact as originally filed':'First contact with staff',
   note:['From '+(intake?.reportedBy||'unknown reporter'),'via '+(intake?.channel||'unknown channel'),'received by '+(intake?.receivedBy||'unknown staff member')].join(' · ')},
  {id:'file',when:recorded(row.time),title:'Case filed',credit:actor,
   note:intake?.firstAction?'Initial action reported · '+intake.firstAction:undefined},
  ...events.map(event=>({id:event.id,title:event.action,when:event.when??recorded(event.at),note:event.note,
   credit:event.when?'Logged '+stamp(event.at)+' by '+event.by:event.by})),
  ...(row.lifecycleHistory??[]).map(item=>({id:'care:'+item.operationId,title:'Case update · '+item.action.toLowerCase().replaceAll('_',' '),
   when:recorded(item.at),credit:item.actorName,note:item.reason}))
 ];
 entries.sort((a,b)=>order(a.when)-order(b.when));
 return <>
  <div className={ui.gap}>
   <strong>{delay(first,row.time)}</strong>
   <span>Mexico City time{intake?' · Immediate risk or containment at filing · '+intake.risk:''}</span>
  </div>
  <ol className={ui.entries}>
   {entries.map(item=><li key={item.id} data-unknown={!instant(item.when)||undefined}>
    <time dateTime={instant(item.when)}>{stamp(instant(item.when))}{item.when.precision==='estimated'&&' · estimated'}</time>
    <div><strong>{item.title}</strong>{item.credit&&<span>{item.credit}</span>}{item.note&&<div>{item.note}</div>}</div>
   </li>)}
  </ol>
 </>;
}

type History={canLog:boolean;events:SafetyEvent[]};
async function read(response:Response):Promise<History>{
 const body=await response.json().catch(()=>null);
 if(!response.ok||body?.ok!==true||!Array.isArray(body.events)||typeof body.canLog!=='boolean')throw Error(body?.error||'Could not confirm the response history. Check your connection and retry.');
 return body;
}

export default function IncidentTimeline({row,paused,showTimeline}:{row:GuestCase;paused:boolean;showTimeline:boolean}){
 const draft=useStaffDraft('incident-response:'+row.id);
 const [open,setOpen]=useState(showTimeline||Boolean(row.intake));
 const [editing,setEditing]=useState(false);
 const [history,setHistory]=useState<History|null>(null);
 const [readError,setReadError]=useState(''),[writeError,setWriteError]=useState(''),[receipt,setReceipt]=useState('');
 const [saving,setSaving]=useState(false);
 const version=useRef(0),submitting=useRef(false);
 const refresh=useCallback(async()=>{
  if(paused||!open||submitting.current)return;
  const current=++version.current;
  const security=getClientSecuritySnapshot();
  const valid=()=>current===version.current&&isClientSecurityCurrent(security);
  try{
   const response=await fetch('/api/ops-safety?'+new URLSearchParams({caseId:row.id}),{cache:'no-store'});
   if(valid()&&[401,403,404].includes(response.status))setHistory(null);
   const next=await read(response);
   if(valid()){setHistory(next);setReadError('');}
  }catch(error){if(valid())setReadError(error instanceof Error?error.message:'Response history unavailable.');}
 },[open,paused,row.id]);
 // The parent renews the authorized single-case record every 30 seconds.
 useEffect(()=>{
  if(!open||paused)return;
  void refresh();
  window.addEventListener('ops-safety-refresh',refresh);
  return ()=>{++version.current;window.removeEventListener('ops-safety-refresh',refresh);};
 },[open,paused,refresh,row]);

 const {event='Staff response',precision='exact',at='',note=''}=draft.fields;
 const save=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();
  if(!history?.canLog||paused||submitting.current||readError)return;
  const security=getClientSecuritySnapshot();
  setWriteError('');setReceipt('');
  if(security.phase!=='VERIFIED'){setWriteError('Verify your session before saving.');return;}
  if(note.trim().length<3||note.trim().length>1000){setWriteError('Enter a note of 3 to 1,000 characters.');return;}
  // The desk records local CDMX time even if a manager is traveling.
  const date=new Date(at+'-06:00');
  if(precision!=='unknown'&&(!Number.isFinite(date.getTime())||date.getTime()>Date.now())){
   setWriteError('Enter a past or current time in Mexico City, or choose Unknown.');return;
  }
  const when=precision==='unknown'?{precision}:{precision,at:date.toISOString()};
  const entry={action:'log',caseId:row.id,event,note:note.trim(),when};
  submitting.current=true;++version.current;setSaving(true);
  try{
   const requestId=staffSubmissionId(draft,JSON.stringify(entry));
   const response=await fetch('/api/ops-safety',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...entry,requestId})});
   if(isClientSecurityCurrent(security)&&[401,403,404].includes(response.status))setHistory(null);
   const next=await read(response);
   if(!isClientSecurityCurrent(security))throw Error('Access changed during the save.');
   setHistory(next);setReceipt(event+' saved to the incident timeline.');setEditing(false);setOpen(true);draft.clear();
  }catch(error){
   setOpen(true);setWriteError((error instanceof Error?error.message:'Save unconfirmed.')+' Check the timeline before retrying the same entry.');
  }finally{submitting.current=false;setSaving(false);void refresh();}
 };

 return <section className={ui.timeline} aria-label="Incident timeline">
  <button type="button" aria-expanded={open} className={ui.heading} onClick={()=>setOpen(!open)}>Incident timeline</button>
  {open&&<>
   <Chronology row={row} events={history?.events??[]}/>
   {readError?<div role="alert">Response history may be incomplete. {readError} <button type="button" onClick={()=>void refresh()} disabled={paused||saving}>Retry history</button></div>
    :!history&&<div role="status">{paused?'Waiting for verification…':'Loading response history…'}</div>}
   {receipt&&<div role="status" className={ui.receipt}>{receipt}</div>}
   {history?.canLog&&!editing&&<button type="button" disabled={paused||saving||Boolean(readError)} onClick={()=>{setEditing(true);setReceipt('');}}>Add response or handover</button>}
   {history?.canLog&&editing&&<form onSubmit={save}>
    <fieldset disabled={saving||paused||Boolean(readError)}>
     <label>Action<select aria-label="Action" value={event} onChange={e=>draft.change('event',e.target.value)}>{actions.map(action=><option key={action}>{action}</option>)}</select></label>
     <label>Time accuracy<select value={precision} onChange={e=>draft.change('precision',e.target.value)}>
      <option value="exact">Exact</option><option value="estimated">Estimated</option><option value="unknown">Unknown</option>
     </select></label>
     {precision!=='unknown'&&<label className={ui.wide}>Action time (Mexico City)<input required type="datetime-local" value={at} onChange={e=>draft.change('at',e.target.value)}/></label>}
     <label className={ui.wide}>Response or handover note<textarea rows={3} minLength={3} maxLength={1000} value={note} required onChange={e=>draft.change('note',e.target.value)}
      placeholder={event==='First contact'?'Who told which staff member, how and when?':event==='Handover'?'Who took over and what still needs doing?':'What happened and who was involved?'}/></label>
     <span className={ui.wide}>Record actions already taken. This entry does not call or notify anyone.</span>
     {draft.error&&<span className={ui.wide} role="alert">{draft.error}</span>}
     <button type="submit">{saving?'Saving…':'Save entry'}</button>
     <button type="button" onClick={()=>setEditing(false)}>Keep draft</button>
    </fieldset>
   </form>}
   {writeError&&<div role="alert">{writeError}</div>}
  </>}
 </section>;
}
