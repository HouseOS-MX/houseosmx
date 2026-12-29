'use client';
import React,{useEffect,useRef,useState} from 'react';
import {briefTeams,checkLabels,openingBlockers,type Team,type BriefView,type Stamp} from '@/domain/event-board';
import type {CalendarEvent,EventPlan} from '@/domain/tools';

const endpoint='/api/events/board';
export function useOpening(event:CalendarEvent,enabled:boolean){
 const [saved,setSaved]=useState<BriefView>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const lock=useRef(false),seq=useRef(0);
 const value=saved?.eventId===event.id&&saved.date===event.date?saved:undefined;
 async function read(minimum=0){
  const n=++seq.current;
  const r=await fetch(endpoint+'?'+new URLSearchParams({id:event.id,date:event.date}),{cache:'no-store'});
  const data=await r.json();
  if(n!==seq.current)return;
  if(data.moved)window.dispatchEvent(new CustomEvent('event-date-changed',{detail:event.id}));
  if(!r.ok||!data.ok||data.eventId!==event.id||data.date!==event.date||data.revision<minimum)throw Error(data.error||'Briefing could not be confirmed.');
  setSaved(data);setError('');return data as BriefView;
 }
 useEffect(()=>{
  if(!enabled||typeof document==='undefined'||typeof window.addEventListener!=='function')return;
  const refresh=()=>{if(document.visibilityState!=='hidden'&&!lock.current)void read().catch(e=>{setError(e.message);setSaved(undefined)})};
  refresh();window.addEventListener('focus',refresh);
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')refresh()},45000);
  return()=>{seq.current++;window.removeEventListener('focus',refresh);window.clearInterval(timer)};
 },[enabled,event.id,event.date]);
 async function submit(action:Record<string,unknown>){
  if(!value?.canWrite||lock.current)return false;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const r=await fetch(endpoint,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:event.id,date:event.date,revision:value.revision,...action})});
   const data=await r.json();
   if(!r.ok||!data.ok)throw Error(data.error||'Briefing save unconfirmed.');
   const latest=await read(data.revision);
   if(!latest||latest.revision!==data.revision)throw Error('Checks changed during confirmation. Review the saved state.');
   setNotice('Saved · '+(action.team||action.value||checkLabels[action.key as keyof typeof checkLabels]));
   return true;
  }catch(e){setError(e instanceof Error?e.message:'Save unconfirmed. Refresh to check.');return false;}
  finally{lock.current=false;setBusy(false);}
 }
 return {value,submit,busy,error,notice,reload:()=>void read().catch(e=>setError(e.message))};
}
function stamp(s:Stamp){
 return s.by+' · '+new Date(s.at).toLocaleString('en-GB',{timeZone:'America/Mexico_City',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
}
export function EventOpening({opening,event,plan,today,missing}:{opening:ReturnType<typeof useOpening>;event:CalendarEvent;plan:EventPlan;today:string;missing:boolean}){
 const {value,submit,busy,notice,error}=opening;
 const [notes,setNotes]=useState<Record<string,string>>({});
 const decision=value?.record.decision,checks=value?.checks||{};
 const blocked=openingBlockers(event,plan);
 const reason=value?.hold|| (missing?'Review plan gaps':blocked.length?blocked.length+' opening tasks or blockers to resolve':!checks.details||!checks.brief||!checks.owner||!checks['guest-impact']?'Complete the four opening checks':today!==event.date?'Go is confirmed on the event day':'');
 const disabled=!value?.canWrite||busy;
 function note(key:string,placeholder:string){
  return <input aria-label={key+' briefing note'} placeholder={placeholder} maxLength={400} value={notes[key]||''} onChange={e=>setNotes({...notes,[key]:e.target.value})}/>;
 }
 return <div className="opening-panel">
  <h4>Team briefings</h4>
  <p>{event.start} · {event.location} · Lead {event.owner||'Unassigned'} · {plan.guestPromise||event.promise}</p>
  <p>Cover the timing, what changed, who owns each handoff and who to contact if something goes wrong.</p>
  {!!plan.contingencies?.length&&<p><b>Backup plan</b> · {plan.contingencies.join(' · ')}</p>}
  {value&&(Object.keys(briefTeams) as Team[]).map(team=>{
   const saved=value.record.teams?.[team],done=team==='Front Desk'?checks.brief:!!saved;
   const tasks=plan.departmentWork?.filter(a=>a.executionRequired!==false&&(a.department===team||a.supportingDepartments?.some(d=>d===team)));
   return <details key={team}>
    <summary>{team} <small>{done?'✓ Briefed'+(saved?' · '+stamp(saved):''):team==='Front Desk'||tasks?.length?'Pending':'If applicable'}</small></summary>
    <p>{briefTeams[team]}</p>
    {!!tasks?.length&&<p>{tasks.map(a=>[a.scheduledAt?.slice(11),a.task,a.owner].filter(Boolean).join(' · ')).join(' / ')}</p>}
    {saved?.note&&<p>{saved.note}</p>}
    {value.canWrite&&<div className="brief-buttons">{!done&&note(team,'Who was briefed and special instructions')}
     <button className="btn" disabled={busy} onClick={()=>void submit({kind:'team',team,done:!done,note:notes[team]})}>{done?'Reopen':'Confirm '+team+' briefing'}</button>
    </div>}
   </details>;
  })}
  <h4>Go / No-Go</h4>
  {value?(<>
   {(['details','owner','brief','guest-impact'] as const).map(key=><label key={key}>
    <input type="checkbox" checked={checks[key]} disabled={disabled||key==='brief'} onChange={()=>void submit({kind:'check',key,done:!checks[key]})}/>{checkLabels[key]}{key==='brief'&&!checks.brief?' · confirm above':''}
   </label>)}
   <p><b>{decision?(decision.value==='GO'&&(!checks.readiness||blocked.length||missing)?'Review prior Go':decision.value)+' · '+stamp(decision):checks.readiness?'Readiness checked · no lead decision recorded':'No decision recorded'}</b> {decision?.note}</p>
   {value.canWrite&&<>
    {reason&&<p>{reason}</p>}
    <div className="brief-buttons">{note('Decision','Reason required for No-Go')}
     <button className="btn" disabled={busy||!!reason} onClick={()=>void submit({kind:'decision',value:'GO',note:notes.Decision})}>Go</button>
     <button className="btn" disabled={busy||!notes.Decision?.trim()} onClick={()=>void submit({kind:'decision',value:'NO GO',note:notes.Decision})}>No-Go</button>
    </div>
   </>}
  </>):!error&&<p>Loading saved checks…</p>}
  {error&&<p role="alert">{error} <button className="btn" onClick={opening.reload}>Refresh checks</button></p>}
  <span role="status">{busy?'Confirming…':notice}</span>
 </div>;
}
