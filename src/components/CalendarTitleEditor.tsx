"use client";
import {useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import {mexicoCityClock} from '@/domain/activity-recurrence';
import {titleTargets} from '@/domain/calendar-title';
import type {CalendarEvent} from '@/domain/tools';

export function CalendarTitleEditor({event,seriesId}:{event?:CalendarEvent;seriesId?:string}){
  const {profile}=useAccessSession();
  const {state,sync,readToolsConfirmed}=useToolsRuntime();
  const [edit,setEdit]=useState<{target:CalendarEvent;revision:number;ids:string[];value:string}|null>(null);
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const sending=useRef(false);
  if(!profile||!hasPermission(profile,'TOOLS_CALENDAR')||!hasPermission(profile,'EVENT_EDIT'))return null;
  if(event&&!(event.type==='ACTIVITY'&&event.recurrenceSeriesId&&event.status==='PUBLISHED')&&
    !(event.type==='EVENT'&&event.status==='DRAFT'))return null;
  const clock=mexicoCityClock();
  const selected=event??(seriesId?state.calendarEvents.find(row=>row.recurrenceSeriesId===seriesId&&titleTargets(state,row,clock)):undefined);
  const group=selected&&titleTargets(state,selected,clock);
  if(!selected||!group||(group.series&&!hasPermission(profile,'EVENT_PUBLISH')))return null;
  const label=group.series?'Rename series':'Rename draft';
  const synced=sync?.status==='SYNCED'&&!sync.pendingOffline;
  async function save(){
    if(!edit||!group||sending.current)return;
    const {target,revision,ids,value}=edit;
    if(!synced||revision!==sync.revision||target.id!==selected?.id){
      setError('The calendar changed. Cancel and reopen to review the saved title.');return;
    }
    const title=value.trim();
    sending.current=true;setBusy(true);setError('');
    try{
      const response=await fetch('/api/events/'+encodeURIComponent(target.id)+'/calendar-title',{
        method:'PATCH',headers:{'content-type':'application/json'},
        body:JSON.stringify({scope:group.scope,seriesId:group.series?.id,expectedRevision:revision,
          expectedTitle:target.title,title,count:ids.length})
      });
      const result=await response.json();
      if(!response.ok||!result.ok){setError(result.error||'Reload House Calendar to check the saved title.');return;}
      const saved=await readToolsConfirmed();
      if(saved.revision<result.revision||!ids.every(id=>saved.state.calendarEvents.some(row=>row.id===id&&row.title===title))||
        (group.series&&!saved.state.activityRecurrenceSeries?.some(row=>row.id===group.series?.id&&row.title===title)))throw Error();
      setEdit(null);setMessage(group.series?'Series renamed. '+ids.length+' upcoming dates updated.':'Draft renamed.');
    }catch{setError('Save could not be confirmed. Reload House Calendar before trying again.');}
    finally{sending.current=false;setBusy(false);}
  }
  if(!edit)return <div><button type="button" className="btn" disabled={!synced} onClick={()=>{
    setError('');setMessage('');setEdit({target:selected,revision:sync.revision,ids:group.events.map(e=>e.id),value:selected.title});
  }}>{label}</button>{message&&<p role="status">{message}</p>}</div>;
  return <form aria-label={label} onSubmit={e=>{e.preventDefault();void save();}}
    style={{width:'100%',maxWidth:440,minWidth:0,overflowWrap:'anywhere',marginBlock:10}}>
    <div className="field"><label>New title
      <input autoFocus required maxLength={160} style={{width:'100%',minWidth:0}} disabled={busy}
        value={edit.value} onChange={e=>setEdit({...edit,value:e.target.value})}/>
    </label></div>
    {group.series?<><p>Changes {edit.ids.length} upcoming dates and future dates in this series. Past results, individual overrides and the pinned Standard stay unchanged.</p>
      <details><summary>Review dates</summary>{group.events.map(row=><div key={row.id}>{row.date} · {row.title}</div>)}</details></>
      :<p>Only the title changes. This event stays in draft with the same date, time and details.</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="buttonrow" style={{marginTop:8}}>
      <button className="btn primary" disabled={busy||!edit.value.trim()||edit.value.trim()===edit.target.title}>{busy?'Saving…':'Save title'}</button>
      <button className="btn" type="button" disabled={busy} onClick={()=>setEdit(null)}>Cancel</button>
    </div>
  </form>;
}
