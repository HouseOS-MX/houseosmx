'use client';
import {useStaffDraft} from '@/lib/use-staff-draft';
import React,{useEffect,useMemo,useState} from 'react';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';
import {buildEventDaySheet,type DaySheetRow} from '@/domain/event-day-sheet';

const phaseLabel={BEFORE:'Before opening',DURING:'During event',AFTER:'Close / reset'} as const;
const stateLabel={COMPLETED:'Completed',BLOCKED:'Blocked',OVERDUE:'Overdue · unresolved',NOW:'Now',UPCOMING:'Upcoming',UNSCHEDULED:'Unscheduled'} as const;
const timeLabel=(value?:string)=>value?value.slice(11).replace(/^0/,''):'Timing required';
type ActionUpdate=Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'|'owner'>;
export type EventActionFeedback={message:string;error?:boolean};
function DaySheetAction({eventId,row,canUpdate,canAssignOwner,onActionSave,onOwnerSave,busy,feedback}:{eventId:string;row:DaySheetRow;canUpdate:boolean;canAssignOwner:boolean;onActionSave?:(id:string,patch:ActionUpdate)=>void;onOwnerSave?:(id:string,owner:string)=>void;busy?:boolean;feedback?:EventActionFeedback}){
 const action=row.action;
 const recovery=useStaffDraft('event-action:'+eventId+':'+action.id);
 const original={status:action.status,observation:action.observation||'',blockedReason:action.blockedReason||'',owner:action.owner||''};
 const names=['status','observation','blockedReason','owner'] as const;
 const [validation,setValidation]=useState('');
 const values=recovery.fields;
 const draft:ActionUpdate={...original,...Object.fromEntries(names.filter(name=>values[name]!==undefined).map(name=>[name,values[name]]))};
 const conflicted=names.filter(name=>values[name]!==undefined&&values[name]!==original[name]&&values['original:'+name]!==original[name]);
 function edit(name:typeof names[number],value:string){
  recovery.update({[name]:value,['original:'+name]:values['original:'+name]??original[name]});
  setValidation('');
 }
 const confirmed=names.filter(name=>values[name]!==undefined&&values[name]===original[name]).join(',');
 useEffect(()=>{
  if(confirmed)recovery.forget(confirmed.split(',').flatMap(name=>[name,'original:'+name]));
 },[confirmed]);
 return <article className={`event-day-row state-${row.presentationState.toLowerCase()}`} aria-label={`Day Sheet action ${action.task}`}>
  <div className="event-day-time"><b>{timeLabel(row.scheduledAt)}</b><span>{row.scheduledAt?.slice(0,10)||'Unscheduled'}</span></div>
  <div className="event-day-action"><strong>{action.task}</strong><span>{action.workstream||'Workstream not set'} · {action.phase?phaseLabel[action.phase]:'Phase not set'}</span>{action.note&&<small>{action.note}</small>}</div>
  <div className="event-day-owner"><span>{action.department}</span><b>{action.owner||'Unassigned'}</b><small>Workstream owner: {action.workstreamOwner||'Unassigned'}</small></div>
  <div className="event-day-dependency"><span>Depends on</span><b>{row.dependencies.length?row.dependencies.map(item=>item.task).join('; '):'No prerequisite'}</b>{row.unresolvedDependencies.length>0&&<small>Waiting: {row.unresolvedDependencies.map(item=>item?.task||'Missing action').join('; ')}</small>}</div>
  <div className="event-day-status"><span className={`event-day-badge state-${row.presentationState.toLowerCase()}`}>{stateLabel[row.presentationState]}</span>{canUpdate?<div className="event-day-update">{canAssignOwner&&<div><label>Action owner<input aria-label={`Action owner for ${action.task}`} value={draft.owner||''} disabled={busy} onChange={event=>{edit('owner',event.target.value)}} placeholder="Named accountable person"/></label><button className="btn" disabled={busy||conflicted.length>0||draft.owner===original.owner} onClick={()=>onOwnerSave?.(action.id,draft.owner||'')}>Save action owner</button></div>}<label>Status<select aria-label={`Update status for ${action.task}`} value={draft.status} disabled={busy} onChange={event=>{edit('status',event.target.value)}}><option value="OPEN">Open</option><option value="BLOCKED">Blocked</option><option value="DONE">Done</option></select></label><label>Operational observation<textarea aria-label={`Operational observation for ${action.task}`} value={draft.observation||''} maxLength={280} disabled={busy} onChange={event=>{edit('observation',event.target.value)}} placeholder="What happened during execution?"/></label>{draft.status==='BLOCKED'&&<label>Blocked reason<textarea aria-label={`Blocked reason for ${action.task}`} value={draft.blockedReason||''} maxLength={280} required disabled={busy} onChange={event=>{edit('blockedReason',event.target.value)}} placeholder="Why is this blocked?"/></label>}{recovery.error&&<small role="alert">{recovery.error}</small>}{conflicted.length>0&&<div role="alert">Another staff member saved changes. {conflicted.map(name=><p key={name}>{name} · saved value: {original[name]||'Empty'}</p>)}<button className="btn" onClick={()=>recovery.update(Object.fromEntries(conflicted.map(name=>['original:'+name,original[name]])))}>Keep my entries after review</button></div>}{validation&&<small role="alert">{validation}</small>}<button className="btn" disabled={busy||conflicted.length>0||(draft.status===original.status&&draft.observation===original.observation&&draft.blockedReason===original.blockedReason)} onClick={()=>{if(draft.status==='BLOCKED'&&!draft.blockedReason?.trim()){setValidation('Blocked actions require a reason.');return;}setValidation('');const {owner,...execution}=draft;onActionSave?.(action.id,execution)}}>{busy?'Saving…':'Save action update'}</button>{feedback&&<small role={feedback.error?'alert':'status'}>{feedback.message}</small>}</div>:<><b>{action.status}</b>{action.observation&&<small>Observation: {action.observation}{action.observedBy?` · ${action.observedBy}`:''}{action.observedAt?` · ${new Date(action.observedAt).toLocaleString()}`:''}</small>}{action.blockedReason&&<small>Blocked reason: {action.blockedReason}</small>}</>}<small>Evidence: {action.evidence||'Not recorded'}</small></div>
 </article>;
}
export function EventDaySheet({event,plan,canUpdate=false,canAssignOwner=false,onActionSave,onOwnerSave,busyId,busyActions=[],actionFeedback={},now}:{event:CalendarEvent;plan:EventPlan;canUpdate?:boolean;canAssignOwner?:boolean;onActionSave?:(id:string,patch:ActionUpdate)=>void;onOwnerSave?:(id:string,owner:string)=>void;busyId?:string|null;busyActions?:readonly string[];actionFeedback?:Record<string,EventActionFeedback>;now?:Date}){
 const [clock,setClock]=useState(now||new Date());
 useEffect(()=>{if(now)return;const timer=window.setInterval(()=>setClock(new Date()),60_000);return()=>window.clearInterval(timer)},[now]);
 const model=useMemo(()=>buildEventDaySheet(event,plan,clock),[event,plan,clock]);
 const focus=(title:string,rows:DaySheetRow[],empty:string)=><div className="event-day-focus"><span>{title}</span>{rows.length?rows.map(row=><div key={row.action.id}><b>{timeLabel(row.scheduledAt)} · {row.action.task}</b><small>{row.action.owner||'Unassigned'} · {row.action.department}{row.presentationState==='BLOCKED'?' · blocked':''}</small></div>):<p>{empty}</p>}</div>;
 return <section className="event-day-sheet" aria-label="Event Day Sheet">
  <div className="event-day-head"><div><span>LIVE EXECUTION · AMERICA/MEXICO_CITY</span><h3>Day Sheet</h3><p>Chronological projection of the canonical Master Execution Plan. Unfinished work is never inferred complete.</p></div><b>{model.nowLocal.replace('T',' ')} CDMX</b></div>
  <div className="event-day-focus-grid">{focus('NOW',model.now,'No action is currently due.')}{focus('NEXT',model.next,'No later scheduled action remains.')}</div>
  <div className="event-day-table-head"><span>Time</span><span>Action / outcome</span><span>Department / owner</span><span>Dependency</span><span>Status / evidence</span></div>
  <div className="event-day-rows">{model.rows.map(row=><DaySheetAction eventId={event.id} key={row.action.id} row={row} canUpdate={canUpdate} canAssignOwner={canAssignOwner} onActionSave={onActionSave} onOwnerSave={onOwnerSave} busy={busyId===row.action.id||busyActions.includes(row.action.id)} feedback={actionFeedback[row.action.id]}/>)}</div>
  {!model.rows.length&&<p className="policy">No scheduled actions are recorded. No operating sequence is inferred.</p>}
  <div className="event-day-unscheduled"><h4>Unscheduled / timing required</h4>{model.unscheduled.length?model.unscheduled.map(row=><DaySheetAction eventId={event.id} key={row.action.id} row={row} canUpdate={canUpdate} canAssignOwner={canAssignOwner} onActionSave={onActionSave} onOwnerSave={onOwnerSave} busy={busyId===row.action.id||busyActions.includes(row.action.id)} feedback={actionFeedback[row.action.id]}/>):<p>All recorded actions have an execution time.</p>}</div>
 </section>;
}
