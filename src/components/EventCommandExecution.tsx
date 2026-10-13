'use client';
import React,{useEffect,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {EventDaySheet} from '@/components/EventDaySheet';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';
import {eventExecutionReadiness,eventReadinessRepairAllowed,occurrenceActionFromApproved,type EventActionAssessment} from '@/domain/event-action-readiness';
import {EventExecutionReadinessSummary} from '@/components/EventExecutionReadiness';

export function EventCommandExecution({event,plan,approvedActions,canExecuteAssignedActions=false,onSaved}:{event:CalendarEvent;plan:EventPlan;approvedActions:EventDepartmentWork[];canExecuteAssignedActions?:boolean;onSaved?:(plan:EventPlan)=>void}){
 const {state,saveEventPlanConfirmed,refreshToolsConfirmed}=useToolsRuntime(),{profile}=useAccessSession();
 const [savedExecution,setSavedExecution]=useState<EventPlan|null>(null);
 const canonical=savedExecution||state.eventPlans.find(row=>row.eventId===plan.eventId)||plan;
 const [busyId,setBusyId]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 useEffect(()=>{setNotice('');setError('')},[canonical.id]);
 const canUpdate=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(canonical.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const canRepair=canUpdate&&eventReadinessRepairAllowed(event),readiness=eventExecutionReadiness(approvedActions,canonical.departmentWork||[]);
 const updateAction=async(id:string,patch:Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'>)=>{
  if(!canUpdate&&!canExecuteAssignedActions||busyId)return;
  if(patch.status==='BLOCKED'&&!patch.blockedReason?.trim()){setNotice('');setError('Blocked actions require a reason.');return;}
  setBusyId(id);setNotice('');setError('');
  try{
   const current=(canonical.departmentWork||[]).find(row=>row.id===id);
   if(!current)throw new Error('The canonical action is unavailable. Refresh before saving.');
   const response=await fetch(`/api/events/${encodeURIComponent(event.id)}/execution`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({actionId:id,expectedAction:current,patch})});const body=await response.json();if(!response.ok||!body.ok||!body.plan)throw new Error(body.error||'Execution update was not saved.');
   setSavedExecution(body.plan);onSaved?.(body.plan);
   let warning='';if(canUpdate){try{await refreshToolsConfirmed();setSavedExecution(null);}catch(reason){warning=` ${reason instanceof Error?reason.message:'Canonical Tools refresh is unavailable.'} Reload before editing planning or Results.`;}}
   setNotice(`Action update saved to the canonical Master Execution Plan${current.task?`: ${current.task}`:''}.${warning}`);
  }catch(reason){setError(reason instanceof Error?reason.message:'Action update was not saved.');}
 finally{setBusyId(null)}
 };
 const repairOwner=async(id:string,owner:string)=>{
  if(!canRepair||busyId)return;setBusyId(id);setNotice('');setError('');
  try{const next={...canonical,departmentWork:(canonical.departmentWork||[]).map(row=>row.id===id?{...row,owner:owner.trim()||undefined}:row)};await saveEventPlanConfirmed(next,canonical);setSavedExecution(null);setNotice('Action owner saved through Event planning.');}
  catch(reason){setError(reason instanceof Error?reason.message:'Action owner was not saved.');}finally{setBusyId(null)}
 };
 const restoreAction=async(assessment:EventActionAssessment)=>{
  if(!canRepair||busyId)return;const source=assessment.source,setId=`restore:${source.id}`;setBusyId(setId);setNotice('');setError('');
  try{const next={...canonical,departmentWork:[...(canonical.departmentWork||[]),occurrenceActionFromApproved(event.id,source)]};await saveEventPlanConfirmed(next,canonical);setSavedExecution(null);setNotice(`Approved action restored to live execution: ${source.task}.`)}catch(reason){setError(reason instanceof Error?reason.message:'The approved action was not restored.')}finally{setBusyId(null)}
 };
 return <>
  <div style={{gridColumn:'1 / -1'}}><EventExecutionReadinessSummary readiness={readiness} canRepair={canRepair} onRestore={item=>void restoreAction(item)}/>{!canRepair&&readiness.state==='NOT_READY'&&<p className="policy">Readiness inputs can be repaired by an authorized Event planner before execution starts. Historical, started and completed occurrences remain unchanged.</p>}<EventDaySheet event={event} plan={canonical} canUpdate={canUpdate||canExecuteAssignedActions} canAssignOwner={canRepair} onActionSave={(id,patch)=>void updateAction(id,patch)} onOwnerSave={(id,owner)=>void repairOwner(id,owner)} busyId={busyId}/>{!canUpdate&&!canExecuteAssignedActions&&<p className="policy">Execution requires this event’s explicit lead assignment and Event checklist permission, or existing Event planning authority.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>
 </>;
}
