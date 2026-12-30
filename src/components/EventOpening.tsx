'use client';
import {eventWorkAnchor} from '@/domain/handover-event-link';
import React,{useEffect,useRef,useState} from 'react';
import {EventDocuments} from './EventDocumentsButton';
import {EventExtraChecks} from './EventExtraChecks';
import {hasPendingExtraChecks} from '@/domain/event-extra-checks';
import {buildEventDaySheet,type DaySheetRow,type DaySheetModel} from '@/domain/event-day-sheet';
import {resolveEventRole} from '@/domain/event-role-schedule';
import {eventEnded,briefingLimit,briefTeams,captureTeam,actionForTeam,checkLabels,openingBlockers,type Team,type BriefView,type Stamp} from '@/domain/event-board';
import type {CalendarEvent,EventPlan} from '@/domain/tools';

const endpoint='/api/events/board';
export function useOpening(event:CalendarEvent,enabled:boolean,plan?:EventPlan){
 const owners=JSON.stringify(plan?.departmentWork?.map(a=>[a.id,a.owner,a.scheduledAt,a.workstreamOwner,a.executionRequired,a.daysBefore]));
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
 },[enabled,event.id,event.date,event.start,event.end,event.owner,event.eventLeadPersonId,owners]);
 async function submit(action:Record<string,unknown>){
  if(!value?.canWrite||lock.current)return false;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const r=await fetch(endpoint,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:event.id,date:event.date,revision:value.revision,...action})});
   const data=await r.json();
   if(!r.ok||!data.ok)throw Error(data.error||'Briefing save unconfirmed.');
   const latest=await read(data.revision);
   if(!latest||latest.revision!==data.revision)throw Error('Checks changed during confirmation. Review the saved state.');
   if(typeof window!=='undefined'&&typeof window.dispatchEvent==='function')window.dispatchEvent(new Event('event-work-saved'));
   setNotice('Saved · '+(action.kind==='extra'?'Event-specific check':action.team||action.value||checkLabels[action.key as keyof typeof checkLabels]));
   return true;
  }catch(e){setError(e instanceof Error?e.message:'Save unconfirmed. Refresh to check.');return false;}
  finally{lock.current=false;setBusy(false);}
 }
 return {value,submit,busy,error,notice,reload:()=>void read().catch(e=>setError(e.message))};
}
function stamp(s:Stamp){
 return s.by+' · '+new Date(s.at).toLocaleString('en-GB',{timeZone:'America/Mexico_City',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
}
function briefingTime(at:string|undefined,date:string){
 if(!at)return 'Timing required';
 const day=at.slice(0,10),time=at.slice(11);
 if(day===date)return time;
 // Both values are already Mexico City wall time. Format the calendar day
 // separately so an operator's device time zone cannot shift the date.
 const label=new Date(day+'T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
 return label+' · '+time;
}
function TeamBriefing({team,opening,plan,rows,date,ended}:{team:Team;ended:boolean;opening:ReturnType<typeof useOpening>;plan:EventPlan;rows:DaySheetRow[];date:string}){
 const {value,busy,submit}=opening;
 const [draft,setDraft]=useState<{text:string;base:string}>();
 const saved=value?.record.teams?.[team],instructions=value?.record.instructions?.[team];
 const done=team==='Front Desk'?value?.checks.brief:!!saved;
 const tasks=rows.filter(row=>actionForTeam(row.action,team));
 const shots=team===captureTeam?plan.contentCapture??[]:[];
 const base=JSON.stringify([saved,instructions,done]);
 const conflict=draft&&draft.base!==base;
 const text=draft?.text??instructions?.note??'';
 const security=team==='Security'?plan.securityPlan?.trim():undefined;
 const required=team==='Front Desk'||security||tasks.length||shots.length||!!instructions;
 async function save(confirm:boolean){
  if(await submit(confirm?{kind:'team',team,done:!done,note:text}:{kind:'instructions',team,note:text}))setDraft(undefined);
 }
 return <details>
  <summary>{team} <small>{!value?'Unconfirmed':done?'✓ Briefed'+(saved?' · '+stamp(saved):''):ended&&required?'No confirmation recorded':instructions?'Brief saved · pending':required?'Pending':'If applicable'}</small></summary>
  <p id={eventWorkAnchor('team',team)} tabIndex={-1}>{briefTeams[team]}</p>
  {value&&!done&&required&&<p>{value.canWrite?'Speak to the team, then confirm the briefing. Notes are optional.':ended?'This event has ended. Briefings are read-only.':'Read only. Ask the authorized event lead or planner to confirm the briefing.'}</p>}
  {value?.canAccessFiles&&<EventDocuments eventId={value.eventId} date={date} team={team}/>}
  {security&&<div className="capture-list"><b>Security plan</b><p className="team-note">{security}</p></div>}
  {team==='Event Lead'&&value&&<p><b>{resolveEventRole(value.schedule,'Event Lead')}</b></p>}
  {!!shots.length&&<div className="capture-list"><b>Content capture</b>
   <ul>{shots.map((shot,i)=><li key={i}>{shot}</li>)}</ul>
  </div>}
  {!!tasks.length&&<ul className="team-tasks">{tasks.map(({action:a,scheduledAt})=><li key={a.id}>
   <small>{briefingTime(scheduledAt,date)} · </small>{a.task}
   {a.owner&&<span> · {resolveEventRole(value?.schedule,a.owner,a.id)}</span>}
  </li>)}</ul>}
  {saved?.note&&<p className="team-note">{saved.note}</p>}
  {instructions&&<><small>Brief saved · {stamp(instructions)}</small>
   {(!value?.canWrite||done||conflict)&&<p className="team-note">{instructions.note}</p>}</>}
  {value?.canWrite&&<>
   {(!done||conflict)&&<textarea aria-label={team+' briefing note'} placeholder="Instructions, contacts and handoffs" maxLength={briefingLimit}
    value={text} disabled={busy} onChange={e=>setDraft({text:e.target.value,base:draft?.base??base})}/>}
   {conflict?<div role="alert">This briefing changed. Review the saved version before continuing.
    <button className="btn" type="button" onClick={()=>setDraft(undefined)}>Use saved version</button>
    {!done&&<button className="btn" type="button" onClick={()=>setDraft({text,base})}>Keep my edits</button>}
   </div>:<div className="brief-buttons">
    {!done&&<button type="button" className="btn" disabled={busy||text.trim()===(instructions?.note??'')} onClick={()=>void save(false)}>Save brief</button>}
    <button type="button" className="btn" disabled={busy} onClick={()=>void save(true)}>{done?'Reopen':'Confirm '+team+' briefing'}</button>
   </div>}
  </>}
 </details>;
}
export function EventOpening({opening,event,plan,today,missing,sheet=buildEventDaySheet(event,plan)}:{opening:ReturnType<typeof useOpening>;event:CalendarEvent;plan:EventPlan;today:string;missing:boolean;sheet?:DaySheetModel}){
 // Brief every department from the complete Day Sheet, independent of its active filters.
 const rows=[...sheet.rows,...sheet.unscheduled];
 const ended=eventEnded(event,sheet.nowLocal);
 const {value,submit,busy,notice,error}=opening;
 const [notes,setNotes]=useState<Record<string,string>>({});
 const decision=value?.record.decision,checks=value?.checks||{};
 const blocked=openingBlockers(event,plan);
 const pending=hasPendingExtraChecks(value?.record);
 const reason=value?.hold|| (pending?'Complete the event-specific checks before Go':missing?'Review plan gaps':blocked.length?blocked.length+' opening tasks or blockers to resolve':!checks.details||!checks.brief||!checks.owner||!checks['guest-impact']?'Complete the four opening checks':today!==event.date?'Go is confirmed on the event day':'');
 const disabled=!value?.canWrite||busy;
 function note(key:string,placeholder:string){
  return <input aria-label={key+' briefing note'} placeholder={placeholder} maxLength={400} disabled={busy} value={notes[key]||''} onChange={e=>setNotes({...notes,[key]:e.target.value})}/>;
 }
 return <div className="opening-panel">
  <h4>Team briefings</h4>
  <p>{event.start} · {event.location} · {resolveEventRole(value?.schedule,'Event Lead')} · {plan.guestPromise||event.promise}</p>
  {value?.canWrite&&<p>Save brief keeps instructions for later. The briefing stays pending until you confirm it.</p>}
  {!!plan.contingencies?.length&&<p><b>Backup plan</b> · {plan.contingencies.join(' · ')}</p>}
  {value?.canAccessFiles&&<EventDocuments eventId={event.id} date={event.date}/>}
  <div className="briefing-teams">
   {(Object.keys(briefTeams) as Team[]).map(team=><TeamBriefing key={event.id+team} team={team} ended={ended} opening={opening} plan={plan} rows={rows} date={event.date}/>)}
  </div>
  <h4>Go / No-Go</h4>
  <p>These four checks are required for every event.</p>
  {value?(<>
   {(['details','owner','brief','guest-impact'] as const).map(key=><label key={key} id={key==='brief'?undefined:eventWorkAnchor('check',key)} tabIndex={-1}>
    <input type="checkbox" checked={checks[key]} disabled={disabled||key==='brief'} onChange={()=>void submit({kind:'check',key,done:!checks[key]})}/>{checkLabels[key]}{key==='brief'&&!checks.brief?' · confirm above':''}
   </label>)}
   <EventExtraChecks key={event.id} opening={opening}/>
   <p id={eventWorkAnchor('check','readiness')} tabIndex={-1}><b>{decision?(decision.value==='GO'&&(!checks.readiness||pending||blocked.length||missing)?'Review prior Go':decision.value)+' · '+stamp(decision):checks.readiness?'Readiness checked · no lead decision recorded':'No decision recorded'}</b> {decision?.note}</p>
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
