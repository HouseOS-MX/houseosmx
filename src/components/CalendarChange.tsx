'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {partySteps,partyTitle,partyPromise} from '@/domain/emergency-party';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import type {CalendarEvent} from '@/domain/tools';
import './calendar-change.css';

export function CalendarChange({event,revision,canCreate,today,finish}:{
 event?:CalendarEvent;revision:number;canCreate:boolean;today:string;
 finish:(result?:{original?:CalendarEvent;replacement?:CalendarEvent})=>void;
}){
 const {state,sync,readToolsConfirmed}=useToolsRuntime();
 const [choice,choose]=useState(event?'cancel':'party'),[date,setDate]=useState(event?.date??today);
 const [lead,setLead]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const ref=useRef<HTMLDialogElement>(null),lock=useRef(false);
 useEffect(()=>{const dialog=ref.current!;dialog.showModal();return()=>dialog.close();},[]);
 const standards=state.standards.filter(s=>s.area==='Activities'&&s.status==='PUBLISHED'&&s.activityDefinition);
 const selected=standards.find(s=>'std-'+s.id===choice)?.activityDefinition;
 const eligible=state.people.filter(p=>p.authUserId&&explicitPersonForAuthUser(state.people,p.authUserId)?.id===p.id);
 const shifts=event&&state.scheduleAssignments.filter(row=>row.date===date&&row.function==='Activities'&&
  (row.activityId===event.id||!row.activityId&&row.position===event.title));
 const stale=sync?.status!=='SYNCED'||sync.revision!==revision;
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current||stale)return;
  lock.current=true;setBusy(true);setError('');
  const fd=new FormData(e.currentTarget),reason=String(fd.get('reason')||'').trim();
  const action=choice.startsWith('std-')?'standard':choice;
  try{
   const response=await fetch('/api/events/board',{method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({kind:'change',action,revision,date,id:event?.id,reason,confirmed:fd.has('confirm'),
     lead,standardId:action==='standard'?choice.slice(4):undefined,start:fd.get('start'),end:fd.get('end'),location:fd.get('location')})});
   const result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error||'Calendar save unconfirmed. Refresh and review this date.');
   const latest=await readToolsConfirmed();
   const original=event&&latest.state.calendarEvents.find(row=>row.id===event.id);
   const replacement=latest.state.calendarEvents.find(row=>row.id===result.replacementId);
   if(latest.revision<result.revision||event&&(!original||original.status!=='ARCHIVED'||original.cancellation?.reason!==reason||
     original.cancellation.replacementId!==result.replacementId)||action!=='cancel'&&(!replacement||replacement.status!=='PUBLISHED'||
      replacement.date!==date||replacement.eventLeadPersonId!==lead||replacement.replacesId!==event?.id||
      !latest.state.eventPlans.some(p=>p.eventId===replacement.id&&p.status==='PUBLISHED')))
    throw Error('Save accepted. Refresh House Calendar and review this date before retrying.');
   finish({original,replacement});
  }catch(err){setError((err instanceof Error?err.message:'Could not confirm the change.')+' Check the saved calendar before retrying.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <dialog ref={ref} className="calendar-change" aria-labelledby="change-heading" onCancel={e=>{e.preventDefault();if(!busy)finish();}}>
  <form onSubmit={save}><fieldset disabled={busy}>
   <h3 id="change-heading">{event?event.title+' · '+date:partyTitle}</h3>
   {event?<label>Change this date only<select value={choice} onChange={e=>choose(e.target.value)}>
    <option value="cancel">Cancel without replacement</option>
    {canCreate&&<><option value="party">Replace with {partyTitle}</option>
     {standards.map(s=><option key={s.id} value={'std-'+s.id}>Replace with {s.activityDefinition!.title} · v{s.version}</option>)}</>}
   </select></label>:<label>Date<input type="date" required min={today} value={date} onChange={e=>setDate(e.target.value)}/></label>}
   {event&&<p>The original stays in calendar history. Other dates and staff shifts stay unchanged.</p>}
   {!!shifts?.length&&<p><b>Review shift cover</b> · {shifts.map(s=>s.person+' '+s.start+'–'+s.end).join(', ')}</p>}
   {choice==='party'&&<>
    <p>{partyPromise} Bookings, performers and spending require separate confirmation.</p>
    <div className="change-time"><label>Start<input name="start" type="time" required defaultValue={event?.start}/></label>
     <label>End<input name="end" type="time" required defaultValue={event?.end}/></label></div>
    <label>Confirmed venue<input name="location" required maxLength={120} placeholder="Where will the party take place?"/></label>
    <details><summary>Preview the standby brief · {partySteps.length} checks</summary><ol>{partySteps.map(([department,task])=><li key={task}><b>{department==='Activities'?'Event Lead':department}</b> · {task}</li>)}</ol></details>
   </>}
   {selected&&<p><b>{selected.title}</b> · {selected.start}–{selected.end} · {selected.location}<br/>{selected.guestPromise}</p>}
   {choice!=='cancel'&&<>
    <label>Event Lead<select required value={lead} onChange={e=>setLead(e.target.value)}><option value="">Choose an active person</option>
     {eligible.map(p=><option key={p.id} value={p.id}>{p.name} · {p.primaryFunction}</option>)}</select></label>
    <p>New checklist and preflight. An earlier end time means the following day. Review staffing and any checks due immediately.</p>
   </>}
   <label>Reason for this change<input name="reason" maxLength={400} required pattern=".*\S.*"/></label>
   <label className="change-check" key={choice+date+lead}><input name="confirm" type="checkbox" required/>
    {event?'I confirm the original will not run on this date.':'I confirm this one-off party and its staffing plan.'}</label>
   {stale&&<p role="alert">Calendar changed. Close this window and review the current schedule.</p>}
   {error&&<p role="alert">{error}</p>}
   <div className="buttonrow"><button type="button" className="btn" onClick={()=>finish()}>Keep calendar unchanged</button>
    <button type="submit" className="btn primary" disabled={stale}>{busy?'Checking save…':choice==='cancel'?'Confirm cancellation':event?'Cancel and publish replacement':'Publish party'}</button>
   </div>
  </fieldset></form>
 </dialog>;
}
