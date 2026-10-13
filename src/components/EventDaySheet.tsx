'use client';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';
import {buildEventDaySheet,type DaySheetRow} from '@/domain/event-day-sheet';

const phaseLabel={BEFORE:'Before opening',DURING:'During event',AFTER:'Close / reset'} as const;
const stateLabel={COMPLETED:'Completed',BLOCKED:'Blocked',OVERDUE:'Overdue · unresolved',NOW:'Now',UPCOMING:'Upcoming',UNSCHEDULED:'Unscheduled'} as const;
const timeLabel=(value?:string)=>value?value.slice(11).replace(/^0/,''):'Timing required';
type ActionUpdate=Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'|'owner'>;
function DaySheetAction({row,canUpdate,canAssignOwner,onActionSave,onOwnerSave,busy}:{row:DaySheetRow;canUpdate:boolean;canAssignOwner:boolean;onActionSave?:(id:string,patch:ActionUpdate)=>void;onOwnerSave?:(id:string,owner:string)=>void;busy?:boolean}){
 const action=row.action;
 const fingerprint=JSON.stringify([action.status,action.observation||'',action.blockedReason||'',action.owner||'']);
 const [draft,setDraft]=useState<ActionUpdate>({status:action.status,observation:action.observation||'',blockedReason:action.blockedReason||'',owner:action.owner||''});
 const [validation,setValidation]=useState('');
 const previousFingerprint=useRef(fingerprint),dirty=useRef(false);
 useEffect(()=>{if(previousFingerprint.current===fingerprint)return;previousFingerprint.current=fingerprint;const incoming={status:action.status,observation:action.observation||'',blockedReason:action.blockedReason||'',owner:action.owner||''};if(JSON.stringify([draft.status,draft.observation||'',draft.blockedReason||'',draft.owner||''])===fingerprint){dirty.current=false;return;}if(!dirty.current)setDraft(incoming)},[fingerprint]);
 return <article className={`event-day-row state-${row.presentationState.toLowerCase()}`} aria-label={`Day Sheet action ${action.task}`}>
  <div className="event-day-time"><b>{timeLabel(row.scheduledAt)}</b><span>{row.scheduledAt?.slice(0,10)||'Unscheduled'}</span></div>
  <div className="event-day-action"><strong>{action.task}</strong><span>{action.workstream||'Workstream not set'} · {action.phase?phaseLabel[action.phase]:'Phase not set'}</span>{action.note&&<small>{action.note}</small>}</div>
  <div className="event-day-owner"><span>{action.department}</span><b>{action.owner||'Unassigned'}</b><small>Workstream owner: {action.workstreamOwner||'Unassigned'}</small></div>
  <div className="event-day-dependency"><span>Depends on</span><b>{row.dependencies.length?row.dependencies.map(item=>item.task).join('; '):'No prerequisite'}</b>{row.unresolvedDependencies.length>0&&<small>Waiting: {row.unresolvedDependencies.map(item=>item?.task||'Missing action').join('; ')}</small>}</div>
  <div className="event-day-status"><span className={`event-day-badge state-${row.presentationState.toLowerCase()}`}>{stateLabel[row.presentationState]}</span>{canUpdate?<div className="event-day-update">{canAssignOwner&&<div><label>Action owner<input aria-label={`Action owner for ${action.task}`} value={draft.owner||''} disabled={busy} onChange={event=>{dirty.current=true;setDraft({...draft,owner:event.target.value})}} placeholder="Named accountable person"/></label><button className="btn" disabled={busy} onClick={()=>onOwnerSave?.(action.id,draft.owner||'')}>Save action owner</button></div>}<label>Status<select aria-label={`Update status for ${action.task}`} value={draft.status} disabled={busy} onChange={event=>{dirty.current=true;setValidation('');setDraft({...draft,status:event.target.value as EventDepartmentWork['status']})}}><option value="OPEN">Open</option><option value="BLOCKED">Blocked</option><option value="DONE">Done</option></select></label><label>Operational observation<textarea aria-label={`Operational observation for ${action.task}`} value={draft.observation||''} maxLength={280} disabled={busy} onChange={event=>{dirty.current=true;setDraft({...draft,observation:event.target.value})}} placeholder="What happened during execution?"/></label>{draft.status==='BLOCKED'&&<label>Blocked reason<textarea aria-label={`Blocked reason for ${action.task}`} value={draft.blockedReason||''} maxLength={280} required disabled={busy} onChange={event=>{dirty.current=true;setValidation('');setDraft({...draft,blockedReason:event.target.value})}} placeholder="Why is this blocked?"/></label>}{validation&&<small role="alert">{validation}</small>}<button className="btn" disabled={busy} onClick={()=>{if(draft.status==='BLOCKED'&&!draft.blockedReason?.trim()){setValidation('Blocked actions require a reason.');return;}setValidation('');const {owner,...execution}=draft;onActionSave?.(action.id,execution)}}>{busy?'Saving…':'Save action update'}</button></div>:<><b>{action.status}</b>{action.observation&&<small>Observation: {action.observation}{action.observedBy?` · ${action.observedBy}`:''}{action.observedAt?` · ${new Date(action.observedAt).toLocaleString()}`:''}</small>}{action.blockedReason&&<small>Blocked reason: {action.blockedReason}</small>}</>}<small>Evidence: {action.evidence||'Not recorded'}</small></div>
 </article>;
}
export function EventDaySheet({event,plan,canUpdate=false,canAssignOwner=false,onActionSave,onOwnerSave,busyId,now}:{event:CalendarEvent;plan:EventPlan;canUpdate?:boolean;canAssignOwner?:boolean;onActionSave?:(id:string,patch:ActionUpdate)=>void;onOwnerSave?:(id:string,owner:string)=>void;busyId?:string|null;now?:Date}){
 const [clock,setClock]=useState(now||new Date());
 useEffect(()=>{if(now)return;const timer=window.setInterval(()=>setClock(new Date()),60_000);return()=>window.clearInterval(timer)},[now]);
 const model=useMemo(()=>buildEventDaySheet(event,plan,clock),[event,plan,clock]);
 const focus=(title:string,rows:DaySheetRow[],empty:string)=><div className="event-day-focus"><span>{title}</span>{rows.length?rows.map(row=><div key={row.action.id}><b>{timeLabel(row.scheduledAt)} · {row.action.task}</b><small>{row.action.owner||'Unassigned'} · {row.action.department}{row.presentationState==='BLOCKED'?' · blocked':''}</small></div>):<p>{empty}</p>}</div>;
 return <section className="event-day-sheet" aria-label="Event Day Sheet">
  <div className="event-day-head"><div><span>LIVE EXECUTION · AMERICA/MEXICO_CITY</span><h3>Day Sheet</h3><p>Chronological projection of the canonical Master Execution Plan. Unfinished work is never inferred complete.</p></div><b>{model.nowLocal.replace('T',' ')} CDMX</b></div>
  <div className="event-day-focus-grid">{focus('NOW',model.now,'No action is currently due.')}{focus('NEXT',model.next,'No later scheduled action remains.')}</div>
  <div className="event-day-table-head"><span>Time</span><span>Action / outcome</span><span>Department / owner</span><span>Dependency</span><span>Status / evidence</span></div>
  <div className="event-day-rows">{model.rows.map(row=><DaySheetAction key={row.action.id} row={row} canUpdate={canUpdate} canAssignOwner={canAssignOwner} onActionSave={onActionSave} onOwnerSave={onOwnerSave} busy={busyId===row.action.id}/>)}</div>
  {!model.rows.length&&<p className="policy">No scheduled actions are recorded. No operating sequence is inferred.</p>}
  <div className="event-day-unscheduled"><h4>Unscheduled / timing required</h4>{model.unscheduled.length?model.unscheduled.map(row=><DaySheetAction key={row.action.id} row={row} canUpdate={canUpdate} canAssignOwner={canAssignOwner} onActionSave={onActionSave} onOwnerSave={onOwnerSave} busy={busyId===row.action.id}/>):<p>All recorded actions have an execution time.</p>}</div>
 </section>;
}
