"use client";
import {getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
import {resolveEventRole,type EventRoleSchedule} from '@/domain/event-role-schedule';
import {toolsWriteBody} from '@/domain/tools-write';
import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import {useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import type {CalendarEvent,RosterPerson,ToolsState} from '@/domain/tools';

/** Reconcile an occurrence's lead explicitly; never derive authority from owner text. */
export function EventLeadIdentityAssignment({event,people,schedule,readToolsConfirmed}:{
 event:CalendarEvent;people:RosterPerson[];schedule?:EventRoleSchedule;
 readToolsConfirmed:()=>Promise<{state:ToolsState;revision:number}>;
}){
 const draft=useStaffDraft('event-lead:'+event.id),sending=useRef(false);
 const {profile}=useAccessSession(),[personId,setPersonId]=staffDraftField(draft,'personId',event.eventLeadPersonId||''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const eligible=people.filter(person=>person.authUserId&&explicitPersonForAuthUser(people,person.authUserId)?.id===person.id);
 const assigned=people.find(person=>person.id===event.eventLeadPersonId);
 const allowed=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(event.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 async function save(){
  if(sending.current)return;sending.current=true;
  setBusy(true);setNotice('');let sent=false,rejected=false;const authority=getClientSecuritySnapshot();
  try{
   const {state,revision}=await readToolsConfirmed();
   const current=state.calendarEvents.find(row=>row.id===event.id);
   if(current && (current.eventLeadPersonId||'')===personId){
    draft.clear();setNotice(personId?'Event Lead confirmed in the saved occurrence.':'This event follows the published schedule.');setConfirmed(false);return;
   }
   if(!current||(current.eventLeadPersonId||'')!==(draft.fields.originalLead??event.eventLeadPersonId??''))throw new Error('Event Lead changed. Refresh before assigning; nothing was overwritten.');
   const body=toolsWriteBody(state,{...state,calendarEvents:state.calendarEvents.map(row=>row.id===event.id?{...row,eventLeadPersonId:personId||undefined}:row)},revision);sent=true;
   const response=await fetch('/api/shared/tools',{method:'PUT',headers:{'content-type':'application/json'},body}),result=await response.json();
   if(!isClientSecurityCurrent(authority))throw new Error('Access changed. Reopen the current session.');
   if(!response.ok){rejected=response.status<500;throw new Error(result.error||'Event Lead save unavailable.');}
   const saved=(result.state as ToolsState)?.calendarEvents.find(row=>row.id===event.id);
   if(!saved||saved.eventLeadPersonId!==(personId||undefined))throw new Error('Assignment could not be confirmed. Refresh before retrying.');
   // Apply the shared roster and occurrence together. Keep the form mounted
   // so its receipt remains visible without resetting other unsaved work.
   const latest=await readToolsConfirmed();
   const confirmedEvent=latest.state.calendarEvents.find(row=>row.id===event.id);
   if(!isClientSecurityCurrent(authority)||!confirmedEvent||latest.revision<=revision||
     latest.revision<result.revision||confirmedEvent.eventLeadPersonId!==(personId||undefined)){
    throw Error('Lead changed before confirmation.');
   }
   draft.clear();setNotice(`Event Lead saved · ${latest.state.people.find(row=>row.id===personId)?.name||'Use published schedule'}.${result.auditWarning?' Audit recording failed; reconcile before retrying.':''}`);setConfirmed(false);
  }catch(error){setNotice(sent&&!rejected?'Event Lead save is unconfirmed. Refresh saved state before retrying; no automatic retry was made.':error instanceof Error?error.message:'Assignment was not saved.');}finally{sending.current=false;setBusy(false);}
 }
 return <section className="builder-section"><h4>Event Lead · this occurrence</h4><p className="policy">{assigned?'Assigned directly · '+assigned.name:event.eventLeadPersonId?'Assigned person unavailable':schedule?resolveEventRole(schedule,'Event Lead'):'See Event Command for published coverage'}. A named lead takes priority. Schedule changes update role labels without granting editing access.</p>
  {allowed?<><label><span className="eyebrow">Select Event Lead</span><select value={personId} disabled={busy} onChange={e=>{setNotice('');if(draft.read().originalLead===undefined)draft.change('originalLead',event.eventLeadPersonId||'');setPersonId(e.target.value);setConfirmed(false);}}><option value="">Use schedule · no named lead</option>{eligible.map(person=><option key={person.id} value={person.id}>{person.name} · User {person.userCode}</option>)}</select></label><label className="token"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I confirm this occurrence's Event Lead.</label><button className="btn" disabled={busy||!confirmed} onClick={()=>void save()}>{busy?'Saving…':'Save Event Lead'}</button></>:<p className="policy">An authorized event manager must reconcile this assignment.</p>}
  {draft.error&&<p role="alert">{draft.error}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
