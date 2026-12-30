'use client';
import {eventWorkAnchor} from '@/domain/handover-event-link';
import {eventOwnerRole,eventRoleLabels,resolveEventRole,type EventRoleSchedule} from '@/domain/event-role-schedule';
import {hasPendingExtraChecks} from '@/domain/event-extra-checks';
import {partnerWorkstream,actionTeam,eventTeamLabel,actionForTeam,openingBlockers,eventEnded,eventStage,stages,type Stage} from '@/domain/event-board';
import {EventOpening,useOpening} from './EventOpening';
import './event-board.css';
import {useStaffDraft} from '@/lib/use-staff-draft';
import React,{useEffect,useMemo,useState} from 'react';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';
import {buildEventDaySheet,type DaySheetRow} from '@/domain/event-day-sheet';

const stateLabel={COMPLETED:'Completed',BLOCKED:'Blocked',OVERDUE:'Overdue · unresolved',NOW:'Now',UPCOMING:'Upcoming',UNSCHEDULED:'Unscheduled'} as const;
const timeLabel=(value?:string)=>value?value.slice(11).replace(/^0/,''):'Timing required';
type ActionUpdate=Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'|'owner'>;
export type EventActionFeedback={message:string;error?:boolean};
function DaySheetAction({eventId,row,after,schedule,canUpdate,canAssignOwner,onActionSave,onOwnerSave,busy,feedback}:{eventId:string;row:DaySheetRow;after:boolean;schedule?:EventRoleSchedule;canUpdate:boolean;canAssignOwner:boolean;onActionSave?:(id:string,patch:ActionUpdate)=>void;onOwnerSave?:(id:string,owner:string)=>void;busy?:boolean;feedback?:EventActionFeedback}){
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
 return <article id={eventWorkAnchor('action',action.id)} tabIndex={-1} className={`event-day-row state-${row.presentationState.toLowerCase()}`} aria-label={`Day Sheet action ${action.task}`}>
  {canUpdate&&<input type="checkbox" aria-label={'Complete '+action.task} checked={action.status==='DONE'} disabled={busy||!!conflicted.length||draft.status!==original.status||draft.observation!==original.observation||draft.blockedReason!==original.blockedReason} onChange={()=>onActionSave?.(action.id,{status:action.status==='DONE'?'OPEN':'DONE',blockedReason:''})}/>}
  <div className="event-day-time"><b>{timeLabel(row.scheduledAt)}</b><span>{row.scheduledAt?.slice(0,10)||'Unscheduled'}</span></div>
  <div className="event-day-action"><strong>{action.task}</strong>{action.workstream&&<small>{action.workstream}</small>}{!after&&action.phase==='AFTER'&&<small>Close / reset</small>}{action.note&&<small>{action.note}</small>}</div>
  <div className="event-day-owner"><span>{actionTeam(action)}</span>
   <b>{resolveEventRole(schedule,action.owner,action.id)}</b>
   {action.owner&&eventOwnerRole(action.owner)&&action.owner.toLowerCase()!==eventOwnerRole(action.owner)?.toLowerCase()&&<small>Saved role · {action.owner}</small>}
   {action.workstreamOwner&&<small>Workstream · {resolveEventRole(schedule,action.workstreamOwner,action.id)}</small>}</div>
  {!!row.dependencies.length&&<div className="event-day-dependency"><span>Depends on</span><b>{row.dependencies.length?row.dependencies.map(item=>item.task).join('; '):'No prerequisite'}</b>{row.unresolvedDependencies.length>0&&<small>Waiting: {row.unresolvedDependencies.map(item=>item?.task||'Missing action').join('; ')}</small>}</div>}
  <div className="event-day-status"><span className={`event-day-badge state-${row.presentationState.toLowerCase()}`}>{stateLabel[row.presentationState]}</span>{action.blockedReason&&action.status==='BLOCKED'&&<small>{action.blockedReason}</small>}{canUpdate?<details className="edit-action"><summary>Details / edit</summary><div className="event-day-update">{canAssignOwner&&<div><label>Action owner<input aria-label={`Action owner for ${action.task}`} value={draft.owner||''} disabled={busy} onChange={event=>{edit('owner',event.target.value)}} list="sheet-owner-roles" placeholder="Name or scheduled role"/></label><button className="btn" disabled={busy||conflicted.length>0||draft.owner===original.owner} onClick={()=>onOwnerSave?.(action.id,draft.owner||'')}>Save action owner</button></div>}<label>Status<select aria-label={`Update status for ${action.task}`} value={draft.status} disabled={busy} onChange={event=>{edit('status',event.target.value)}}><option value="OPEN">Open</option><option value="BLOCKED">Blocked</option><option value="DONE">Done</option></select></label><label>Operational observation<textarea aria-label={`Operational observation for ${action.task}`} value={draft.observation||''} maxLength={280} disabled={busy} onChange={event=>{edit('observation',event.target.value)}} placeholder="What happened during execution?"/></label>{draft.status==='BLOCKED'&&<label>Blocked reason<textarea aria-label={`Blocked reason for ${action.task}`} value={draft.blockedReason||''} maxLength={280} required disabled={busy} onChange={event=>{edit('blockedReason',event.target.value)}} placeholder="Why is this blocked?"/></label>}{recovery.error&&<small role="alert">{recovery.error}</small>}{conflicted.length>0&&<div role="alert">Another staff member saved changes. {conflicted.map(name=><p key={name}>{name} · saved value: {original[name]||'Empty'}</p>)}<button className="btn" onClick={()=>recovery.update(Object.fromEntries(conflicted.map(name=>['original:'+name,original[name]])))}>Keep my entries after review</button></div>}{validation&&<small role="alert">{validation}</small>}<button className="btn" disabled={busy||conflicted.length>0||(draft.status===original.status&&draft.observation===original.observation&&draft.blockedReason===original.blockedReason)} onClick={()=>{if(draft.status==='BLOCKED'&&!draft.blockedReason?.trim()){setValidation('Blocked actions require a reason.');return;}setValidation('');const {owner,...execution}=draft;onActionSave?.(action.id,execution)}}>{busy?'Saving…':'Save action update'}</button></div></details>:<><b>{action.status}</b>{action.observation&&<small>Observation: {action.observation}{action.observedBy?` · ${action.observedBy}`:''}{action.observedAt?` · ${new Date(action.observedAt).toLocaleString()}`:''}</small>}{action.blockedReason&&<small>Blocked reason: {action.blockedReason}</small>}</>}{action.evidence&&<small>Evidence · {action.evidence}</small>}</div>
  {feedback&&<small className="sheet-feedback" role={feedback.error?'alert':'status'}>{feedback.message}</small>}
 </article>;
}
export function EventDaySheet({event,plan,board=false,missing=false,canUpdate=false,canAssignOwner=false,onActionSave,onOwnerSave,busyId,busyActions=[],actionFeedback={},now}:{event:CalendarEvent;plan:EventPlan;board?:boolean;missing?:boolean;canUpdate?:boolean;canAssignOwner?:boolean;onActionSave?:(id:string,patch:ActionUpdate)=>void;onOwnerSave?:(id:string,owner:string)=>void;busyId?:string|null;busyActions?:readonly string[];actionFeedback?:Record<string,EventActionFeedback>;now?:Date}){
 const [clock,setClock]=useState(now||new Date());
 useEffect(()=>{if(now)return;const timer=window.setInterval(()=>setClock(new Date()),60_000);return()=>window.clearInterval(timer)},[now]);
 const model=useMemo(()=>buildEventDaySheet(event,plan,clock),[event,plan,clock]);
 const [stage,setStage]=useState<Stage|'all'>('all'),[department,setDepartment]=useState('All'),[openOnly,setOpenOnly]=useState(false);
 const opening=useOpening(event,board,plan);
 // Targets arrive asynchronously with the dated brief or its opening receipts.
 // Follow the link once. A polling refresh must never interrupt later edits.
 const landed=React.useRef('');
 const [target,setTarget]=useState('');
 useEffect(()=>{
  if(!board||typeof window==='undefined'||typeof window.addEventListener!=='function')return;
  const focus=(event:Event)=>{
   const anchor=(event as CustomEvent<string>).detail;
   if(!anchor?.startsWith('event-work-'))return;
   landed.current='';
   setStage('all');setDepartment('All');setOpenOnly(false);
   setTarget(anchor);
  };
  window.addEventListener('event-work-focus',focus);
  return ()=>window.removeEventListener('event-work-focus',focus);
 },[board]);
 useEffect(()=>{
  if(!board||typeof document==='undefined'||typeof window==='undefined')return;
  const anchor=target||window.location?.hash?.slice(1);
  if(!anchor?.startsWith('event-work-')||landed.current===anchor)return;
  const node=document.getElementById(anchor);
  if(!node)return;
  landed.current=anchor;
  if(target){window.history.replaceState(window.history.state,'','#'+anchor);setTarget('');}
  for(let parent=node.closest('details');parent;parent=parent.parentElement?.closest('details')??null)parent.open=true;
  node.scrollIntoView({block:'center'});
  node.focus({preventScroll:true});
 },[board,opening.value,plan,target]);
 const schedule=opening.value?.schedule;
 const rows=[...model.rows,...model.unscheduled];
 const choices=Array.from(new Set(rows.flatMap(r=>{const partner=partnerWorkstream(r.action);return [actionTeam(r.action),...(partner?[partner]:[]),...(r.action.supportingDepartments||[]).map(eventTeamLabel)]}))).filter(d=>d!=='All');
 const match=(row:DaySheetRow)=>department==='All'||actionForTeam(row.action,department);
 const visible=(row:DaySheetRow)=>match(row)&&(!openOnly||row.action.status!=='DONE')&&(stage==='all'||eventStage(event,row.action)===stage);
 const action=(row:DaySheetRow)=><DaySheetAction eventId={event.id} key={row.action.id} row={row} after={eventStage(event,row.action)==='after'} schedule={schedule} canUpdate={canUpdate} canAssignOwner={canAssignOwner} onActionSave={onActionSave} onOwnerSave={onOwnerSave} busy={busyId===row.action.id||busyActions.includes(row.action.id)} feedback={actionFeedback[row.action.id]}/>;
 const focus=(label:string,items:DaySheetRow[])=> <div><small>{label}</small>{items.length?items.map(r=><p key={r.action.id}><b>{timeLabel(r.scheduledAt)} · {r.action.task}</b> · {r.action.owner?resolveEventRole(schedule,r.action.owner,r.action.id):actionTeam(r.action)}</p>):<p>—</p>}</div>;
 const recorded=opening.value?.record.decision;
 const decision=recorded?.value==='GO'&&(!opening.value?.checks.readiness||hasPendingExtraChecks(opening.value?.record)||missing||opening.value.hold||openingBlockers(event,plan).length)?undefined:recorded;
 const historical=eventEnded(event,model.nowLocal);
 const extraChecks=opening.value?.record.extraChecks??[];
 const flightChecks=opening.value?[...Object.values(opening.value.checks),...extraChecks.map(c=>!!c.done)]:[];
 const countChecks=!historical||flightChecks.some(Boolean)||!!recorded||extraChecks.length>0;
 const groups=Object.keys(stages) as Stage[];
 const attention=rows.filter(r=>r.action.status!=='DONE'&&['OVERDUE','BLOCKED'].includes(r.presentationState));
 return <section className="event-day-sheet event-board" aria-label="Event Day Sheet">
  <div className="sheet-top">
   <div className="sheet-heading"><h3>Day Sheet</h3><span>{schedule?resolveEventRole(schedule,'Event Lead'):event.owner||'Unassigned'} · {model.nowLocal.slice(11)} CDMX</span></div>
   {schedule&&event.owner&&eventOwnerRole(event.owner)!=='Event Lead'&&<small>Owner · {resolveEventRole(schedule,event.owner)}</small>}
   <div className="sheet-rings">{groups.map(key=>{
    const tasks=rows.filter(r=>eventStage(event,r.action)===key);
    const flight=key==='flight'&&board;
    const checks=flight&&countChecks?flightChecks:[];
    const total=tasks.length+checks.length,done=tasks.filter(r=>r.action.status==='DONE').length+checks.filter(Boolean).length;
    const risk=tasks.some(r=>attention.includes(r))||flight&&(missing||decision?.value==='NO GO'||opening.value?.hold||recorded&&!decision);
    const tone=risk?'risk':!total||flight&&!opening.value?'muted':done===total?'good':tasks.some(r=>r.presentationState==='NOW')||done?'watch':'muted';
    return <button key={key} type="button" aria-pressed={stage===key} onClick={()=>{setStage(stage===key?'all':key);setDepartment('All');setOpenOnly(false)}}>
     <span className={'stage-ring '+tone} style={{'--progress':(total?done/total*100:0)+'%'} as React.CSSProperties}><b>{total?done+'/'+total:'—'}</b></span>
     <span>{stages[key]}<small>{risk?'Needs attention':flight&&!opening.value?'Unconfirmed':flight&&decision?decision.value:!total?'No checks':done===total?'Complete':key==='after'?'Follow-up':key==='live'?(historical?'Recorded tasks':model.nowLocal>=event.date+'T'+event.start?'In progress':'Starts '+event.start):key==='prep'?(event.type==='ACTIVITY'?'Activity setup':'Before event day'):'Before opening'}</small></span>
    </button>;
   })}</div>
   <div className="board-focus">{focus('Now',model.now)}{focus('Next',model.next)}</div>
  </div>
  {canAssignOwner&&<datalist id="sheet-owner-roles">{eventRoleLabels.map(role=><option value={role} key={role}/>)}</datalist>}
  <div className="sheet-controls">
   <button className="btn" aria-pressed={stage==='all'} onClick={()=>{setStage('all');setDepartment('All');setOpenOnly(false)}}>All tasks</button>
   {choices.map(d=><button key={d} className="btn" aria-pressed={department===d} onClick={()=>setDepartment(department===d?'All':d)}>{d}</button>)}
   <button className="btn" aria-pressed={openOnly} onClick={()=>setOpenOnly(!openOnly)}>Open only</button>
  </div>
  {!!attention.length&&<p className="board-alert">{attention.length} overdue or blocked · {attention.slice(0,3).map(r=>r.action.task).join(' · ')}</p>}
  {board&&<details id="event-team-briefings" className="sheet-opening" open={stage==='flight'}><summary>Team briefings &amp; Go / No-Go <b>{opening.error?'Unconfirmed':decision?.value||'Review'}</b></summary>
   <EventOpening opening={opening} sheet={model} event={event} plan={plan} today={model.nowLocal.slice(0,10)} missing={missing}/>
  </details>}
  {board&&stage==='after'&&<a className="btn" href="#event-results">Results &amp; debrief</a>}
  {groups.filter(key=>stage==='all'||stage===key).map(key=>{
   const items=rows.filter(r=>visible(r)&&eventStage(event,r.action)===key);
   if(!items.length&&stage==='all')return null;
   const timed=items.filter(r=>r.scheduledAt),untimed=items.filter(r=>!r.scheduledAt);
   return <div key={key} className="sheet-stage">
    <h4>{stages[key]} · {items.length} {items.length===1?'task':'tasks'}{key==='flight'&&board&&countChecks&&flightChecks.length?' + 4 standard checks + Go decision'+(extraChecks.length?' + '+extraChecks.length+' event-specific':'')+' above':''}</h4>
    {timed.map(action)}
    {!!untimed.length&&<><h5>Unscheduled / timing required</h5>{untimed.map(action)}</>}
   </div>;
  })}
  {!rows.some(visible)&&<p>{rows.length?'No tasks match these filters.':'No checklist recorded for this event.'}</p>}
 </section>;
}
