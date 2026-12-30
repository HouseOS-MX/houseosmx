'use client';
import React,{useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {EventDaySheet} from '@/components/EventDaySheet';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';
import {eventActionKey,eventExecutionReadiness,eventReadinessRepairAllowed,occurrenceActionFromApproved,pinnedActivityStandard,type EventActionAssessment} from '@/domain/event-action-readiness';
import {EventExecutionReadinessSummary} from '@/components/EventExecutionReadiness';
import {readEventCommandPlan} from '@/lib/event-command-readback';
import {sameEventResults} from '@/domain/event-results-draft';

export function EventCommandExecution({board=false,event,plan,revision,approvedActions,canExecuteAssignedActions=false,onSaved}:{board?:boolean;event:CalendarEvent;plan:EventPlan;revision?:number;approvedActions:EventDepartmentWork[];canExecuteAssignedActions?:boolean;onSaved?:(plan:EventPlan,revision:number)=>void}){
 const {saveEventPlanConfirmed,refreshToolsConfirmed,readToolsConfirmed}=useToolsRuntime(),{profile}=useAccessSession();
 const [savedExecution,setSavedExecution]=useState<{plan:EventPlan;revision:number}|null>(null);
 // The occurrence read is authoritative; a broader Tools cache can be older.
 const canonical=savedExecution&&savedExecution.plan.eventId===event.id&&savedExecution.revision>=(revision??0)?savedExecution.plan:plan;
 const [busyId,setBusyId]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [actionFeedback,setActionFeedback]=useState<Record<string,{message:string;error?:boolean}>>({});
 const [busyActions,setBusyActions]=useState<string[]>([]),actionSaves=useRef(new Set<string>());
 const inFlight=useRef(false);
 useEffect(()=>{setNotice('');setError('')},[canonical.id]);
 const canUpdate=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(canonical.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const canRepair=canUpdate&&eventReadinessRepairAllowed(event),readiness=eventExecutionReadiness(approvedActions,canonical.departmentWork||[]);
 const updateAction=async(id:string,patch:Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'>)=>{
  if(!canUpdate&&!canExecuteAssignedActions||inFlight.current||actionSaves.current.has(id))return;
  const feedback=(message:string,error=false)=>setActionFeedback(current=>({...current,[id]:{message,error}}));
  if(patch.status==='BLOCKED'&&!patch.blockedReason?.trim()){feedback('Blocked actions require a reason.',true);return;}
  // Independent actions already have separate server-side CAS checks. Bound the
  // overlap without silently dropping clicks or blocking the next item's inputs.
  if(actionSaves.current.size>=2){feedback('Two action updates are still being confirmed. This entry was not sent; retry after one finishes. Your entries remain.',true);return;}
  actionSaves.current.add(id);setBusyActions([...actionSaves.current]);feedback('Saving… Canonical confirmation pending.');
  let accepted=false,rejected=false;try{
   const current=(canonical.departmentWork||[]).find(row=>row.id===id);
   if(!current)throw new Error('The canonical action is unavailable. Refresh before saving.');
   const response=await fetch(`/api/events/${encodeURIComponent(event.id)}/execution`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({actionId:id,expectedAction:current,patch})});rejected=[400,401,403,404,409].includes(response.status);const body=await response.json();if(!response.ok||!body.ok||!body.plan)throw new Error(body.error||'Execution update was not saved.');
   if(body.plan.id!==plan.id||body.plan.eventId!==event.id||!Number.isSafeInteger(body.revision))throw Error('The execution receipt does not identify the selected occurrence and revision.');
   accepted=true;
   const confirmed=await readEventCommandPlan(event.id,plan.id,body.revision);
   const savedAction=body.plan.departmentWork?.find((row:EventDepartmentWork)=>row.id===id),confirmedAction=confirmed.plan.departmentWork?.find(row=>row.id===id);
   if(!savedAction||!sameEventResults(savedAction,confirmedAction))throw Error('This action changed before confirmation. Review the latest saved action before retrying.');
   setSavedExecution(current=>!current||confirmed.revision>=current.revision?confirmed:current);onSaved?.(confirmed.plan,confirmed.revision);
   if(typeof window!=='undefined'&&typeof window.dispatchEvent==='function')window.dispatchEvent(new Event('event-work-saved'));
   // The occurrence readback confirms this save. A full Tools refresh adds a
   // separate request and cannot strengthen that already-authoritative receipt.
   feedback(`Action update saved to the canonical Master Execution Plan${current.task?`: ${current.task}`:''}. Canonical readback confirmed.`);
  }catch(reason){feedback(`${accepted?'Save accepted, but persistence confirmation is incomplete. Your entries remain in this tab. ':rejected?'Not saved. Your entries remain in this tab. ':'Save outcome unconfirmed. Your entries remain in this tab. '}${reason instanceof Error?reason.message:'Action update was not saved.'}`,true);}
 finally{actionSaves.current.delete(id);setBusyActions([...actionSaves.current])}
 };
 const repairOwner=async(id:string,owner:string)=>{
  if(!canRepair||inFlight.current||actionSaves.current.size)return;inFlight.current=true;setBusyId(id);setNotice('');setError('');
  // Only planning mutations need the broader cache; execution confirms its own occurrence.
  try{await refreshToolsConfirmed()}catch(reason){setError(reason instanceof Error?reason.message:'Canonical Tools refresh is unavailable.');inFlight.current=false;setBusyId(null);return;}
  try{const next={...canonical,departmentWork:(canonical.departmentWork||[]).map(row=>row.id===id?{...row,owner:owner.trim()||undefined}:row)};await saveEventPlanConfirmed(next,canonical);const confirmed=await readEventCommandPlan(event.id,plan.id);if(confirmed.plan.departmentWork?.find(row=>row.id===id)?.owner!==(owner.trim()||undefined))throw Error('Action owner confirmation changed. Review the saved owner before retrying.');setSavedExecution(confirmed);onSaved?.(confirmed.plan,confirmed.revision);setNotice('Action owner saved through Event planning. Canonical readback confirmed.');}
  catch(reason){setError(reason instanceof Error?reason.message:'Action owner save could not be confirmed.');}finally{inFlight.current=false;setBusyId(null)}
 };
 const restoreAction=async(assessment:EventActionAssessment)=>{
  if(!canRepair||inFlight.current||actionSaves.current.size)return;inFlight.current=true;const source=assessment.source,setId=`restore:${source.id}`;setBusyId(setId);setNotice('');setError('');
  try{
   const restored=occurrenceActionFromApproved(event.id,source);
   if(event.type==='ACTIVITY'&&event.recurrenceSeriesId){
    const [{state},{appliedActivityPlan}]=await Promise.all([readToolsConfirmed(),import('@/domain/activity-recurrence')]);
    const standard=pinnedActivityStandard(state,canonical),current=state.calendarEvents.find(row=>row.id===event.id);
    if(!standard||!sameEventResults(current,event)||!standard.activityDefinition?.departmentWork.some(row=>sameEventResults(row,source)))
     throw Error('The dated activity or its approved checklist changed. Refresh before restoring this action.');
    // Derive only the missing deadline and its occurrence dependency IDs.
    // Preserve the raw planning baseline and all other rows for the save.
    const matches=appliedActivityPlan(state,event,standard,canonical).departmentWork?.filter(row=>eventActionKey(row)===eventActionKey(source));
    if(matches?.length!==1)throw Error('The dated action could not be uniquely identified.');
    if(matches[0].scheduledAt)restored.scheduledAt=matches[0].scheduledAt;
    if(matches[0].dependencyIds)restored.dependencyIds=matches[0].dependencyIds;
   }else await refreshToolsConfirmed();
   const next={...canonical,departmentWork:[...(canonical.departmentWork||[]),restored]};
   await saveEventPlanConfirmed(next,canonical,false,undefined,event.date);
   const confirmed=await readEventCommandPlan(event.id,plan.id);
   if(!confirmed.plan.departmentWork?.some(row=>row.id===restored.id&&row.scheduledAt===restored.scheduledAt))throw Error('Restored action confirmation is unavailable. Review before retrying.');
   setSavedExecution(confirmed);onSaved?.(confirmed.plan,confirmed.revision);setNotice(`Approved action restored to live execution: ${source.task}. Canonical readback confirmed.`);
  }catch(reason){setError(reason instanceof Error?reason.message:'The approved action could not be confirmed.')}finally{inFlight.current=false;setBusyId(null)}
 };
 return <>
  <div style={{gridColumn:'1 / -1'}}><EventDaySheet board={board} missing={!!(readiness.missing.length||readiness.unassigned.length||readiness.incompleteReasons.length)} event={event} plan={canonical} canUpdate={canUpdate||canExecuteAssignedActions} canAssignOwner={canRepair} onActionSave={(id,patch)=>void updateAction(id,patch)} onOwnerSave={(id,owner)=>void repairOwner(id,owner)} busyId={busyId} busyActions={busyActions} actionFeedback={actionFeedback}/><details className="event-details"><summary>Plan checks · {readiness.missing.length} missing · {readiness.unassigned.length} unassigned · {readiness.blocked.length} blocked</summary><EventExecutionReadinessSummary readiness={readiness} canRepair={canRepair} onRestore={item=>void restoreAction(item)}/>{!canRepair&&readiness.state==='NOT_READY'&&<p className="policy">Readiness inputs can be repaired by an authorized Event planner before execution starts. Historical, started and completed occurrences remain unchanged.</p>}</details>{!canUpdate&&!canExecuteAssignedActions&&<p className="policy">Execution requires this event’s explicit lead assignment and Event checklist permission, or existing Event planning authority.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>
 </>;
}
