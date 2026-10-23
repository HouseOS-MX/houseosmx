'use client';
import React,{useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {EventDaySheet} from '@/components/EventDaySheet';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';
import {eventExecutionReadiness,eventReadinessRepairAllowed,occurrenceActionFromApproved,type EventActionAssessment} from '@/domain/event-action-readiness';
import {EventExecutionReadinessSummary} from '@/components/EventExecutionReadiness';
import {readEventCommandPlan} from '@/lib/event-command-readback';
import {sameEventResults} from '@/domain/event-results-draft';

export function EventCommandExecution({event,plan,revision,approvedActions,canExecuteAssignedActions=false,onSaved}:{event:CalendarEvent;plan:EventPlan;revision?:number;approvedActions:EventDepartmentWork[];canExecuteAssignedActions?:boolean;onSaved?:(plan:EventPlan,revision:number)=>void}){
 const {saveEventPlanConfirmed,refreshToolsConfirmed}=useToolsRuntime(),{profile}=useAccessSession();
 const [savedExecution,setSavedExecution]=useState<{plan:EventPlan;revision:number}|null>(null);
 // The occurrence read is authoritative; a broader Tools cache can be older.
 const canonical=savedExecution&&savedExecution.plan.eventId===event.id&&savedExecution.revision>=(revision??0)?savedExecution.plan:plan;
 const [busyId,setBusyId]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const inFlight=useRef(false);
 useEffect(()=>{setNotice('');setError('')},[canonical.id]);
 const canUpdate=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(canonical.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const canRepair=canUpdate&&eventReadinessRepairAllowed(event),readiness=eventExecutionReadiness(approvedActions,canonical.departmentWork||[]);
 const updateAction=async(id:string,patch:Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'>)=>{
  if(!canUpdate&&!canExecuteAssignedActions||inFlight.current)return;
  if(patch.status==='BLOCKED'&&!patch.blockedReason?.trim()){setNotice('');setError('Blocked actions require a reason.');return;}
  inFlight.current=true;setBusyId(id);setNotice('');setError('');
  let accepted=false;try{
   const current=(canonical.departmentWork||[]).find(row=>row.id===id);
   if(!current)throw new Error('The canonical action is unavailable. Refresh before saving.');
   const response=await fetch(`/api/events/${encodeURIComponent(event.id)}/execution`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({actionId:id,expectedAction:current,patch})});const body=await response.json();if(!response.ok||!body.ok||!body.plan)throw new Error(body.error||'Execution update was not saved.');
   if(body.plan.id!==plan.id||body.plan.eventId!==event.id||!Number.isSafeInteger(body.revision))throw Error('The execution receipt does not identify the selected occurrence and revision.');
   accepted=true;
   const confirmed=await readEventCommandPlan(event.id,plan.id,body.revision);
   const savedAction=body.plan.departmentWork?.find((row:EventDepartmentWork)=>row.id===id),confirmedAction=confirmed.plan.departmentWork?.find(row=>row.id===id);
   if(!savedAction||!sameEventResults(savedAction,confirmedAction))throw Error('This action changed before confirmation. Review the latest saved action before retrying.');
   setSavedExecution(confirmed);onSaved?.(confirmed.plan,confirmed.revision);
   let warning='';if(canUpdate){try{await refreshToolsConfirmed();}catch(reason){warning=` ${reason instanceof Error?reason.message:'Canonical Tools refresh is unavailable.'} Reload before editing planning or Results.`;}}
   setNotice(`Action update saved to the canonical Master Execution Plan${current.task?`: ${current.task}`:''}. Canonical readback confirmed.${warning}`);
  }catch(reason){setError(`${accepted?'Save accepted, but persistence confirmation is incomplete. Your entries remain in this tab. ':''}${reason instanceof Error?reason.message:'Action update was not saved.'}`);}
 finally{inFlight.current=false;setBusyId(null)}
 };
 const repairOwner=async(id:string,owner:string)=>{
  if(!canRepair||inFlight.current)return;inFlight.current=true;setBusyId(id);setNotice('');setError('');
  try{const next={...canonical,departmentWork:(canonical.departmentWork||[]).map(row=>row.id===id?{...row,owner:owner.trim()||undefined}:row)};await saveEventPlanConfirmed(next,canonical);const confirmed=await readEventCommandPlan(event.id,plan.id);if(confirmed.plan.departmentWork?.find(row=>row.id===id)?.owner!==(owner.trim()||undefined))throw Error('Action owner confirmation changed. Review the saved owner before retrying.');setSavedExecution(confirmed);onSaved?.(confirmed.plan,confirmed.revision);setNotice('Action owner saved through Event planning. Canonical readback confirmed.');}
  catch(reason){setError(reason instanceof Error?reason.message:'Action owner save could not be confirmed.');}finally{inFlight.current=false;setBusyId(null)}
 };
 const restoreAction=async(assessment:EventActionAssessment)=>{
  if(!canRepair||inFlight.current)return;inFlight.current=true;const source=assessment.source,setId=`restore:${source.id}`;setBusyId(setId);setNotice('');setError('');
  try{const restored=occurrenceActionFromApproved(event.id,source),next={...canonical,departmentWork:[...(canonical.departmentWork||[]),restored]};await saveEventPlanConfirmed(next,canonical);const confirmed=await readEventCommandPlan(event.id,plan.id);if(!confirmed.plan.departmentWork?.some(row=>row.id===restored.id))throw Error('Restored action confirmation is unavailable. Review before retrying.');setSavedExecution(confirmed);onSaved?.(confirmed.plan,confirmed.revision);setNotice(`Approved action restored to live execution: ${source.task}. Canonical readback confirmed.`)}catch(reason){setError(reason instanceof Error?reason.message:'The approved action could not be confirmed.')}finally{inFlight.current=false;setBusyId(null)}
 };
 return <>
  <div style={{gridColumn:'1 / -1'}}><EventExecutionReadinessSummary readiness={readiness} published={canonical.status==='PUBLISHED'} canRepair={canRepair} onRestore={item=>void restoreAction(item)}/>{!canRepair&&readiness.state==='NOT_READY'&&<p className="policy">Readiness inputs can be repaired by an authorized Event planner before execution starts. Historical, started and completed occurrences remain unchanged.</p>}<EventDaySheet event={event} plan={canonical} canUpdate={canUpdate||canExecuteAssignedActions} canAssignOwner={canRepair} onActionSave={(id,patch)=>void updateAction(id,patch)} onOwnerSave={(id,owner)=>void repairOwner(id,owner)} busyId={busyId}/>{!canUpdate&&!canExecuteAssignedActions&&<p className="policy">Execution requires this event’s explicit lead assignment and Event checklist permission, or existing Event planning authority.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>
 </>;
}
