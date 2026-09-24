'use client';
import React,{useEffect,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {EventDaySheet} from '@/components/EventDaySheet';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';
import {eventExecutionReadiness,eventReadinessRepairAllowed,occurrenceActionFromApproved,type EventActionAssessment} from '@/domain/event-action-readiness';
import {EventExecutionReadinessSummary} from '@/components/EventExecutionReadiness';

export function EventCommandExecution({event,plan,approvedActions}:{event:CalendarEvent;plan:EventPlan;approvedActions:EventDepartmentWork[]}){
 const {state,saveEventPlanConfirmed}=useToolsRuntime(),{profile,user}=useAccessSession();
 const canonical=state.eventPlans.find(row=>row.eventId===plan.eventId)||plan;
 const [busyId,setBusyId]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 useEffect(()=>{setNotice('');setError('')},[canonical.id]);
 const canUpdate=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(canonical.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const canRepair=canUpdate&&eventReadinessRepairAllowed(event),readiness=eventExecutionReadiness(approvedActions,canonical.departmentWork||[]);
 const updateAction=async(id:string,patch:Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'|'owner'>)=>{
  if(!canUpdate||busyId)return;
  if(patch.owner!==undefined&&!canRepair){setNotice('');setError('Action ownership can be repaired only before execution starts.');return;}
  if(patch.status==='BLOCKED'&&!patch.blockedReason?.trim()){setNotice('');setError('Blocked actions require a reason.');return;}
  setBusyId(id);setNotice('');setError('');
  try{
   const current=(canonical.departmentWork||[]).find(row=>row.id===id),observation=patch.observation?.trim()||undefined;
   const next={...canonical,departmentWork:(canonical.departmentWork||[]).map(row=>row.id===id?{...row,...patch,observation,blockedReason:patch.blockedReason?.trim()||undefined,...(observation!==row.observation?{observedAt:observation?new Date().toISOString():undefined,observedBy:observation?user.displayName:undefined}:{})}:row)};
   await saveEventPlanConfirmed(next,canonical);
   setNotice(`Action update saved to the canonical Master Execution Plan${current?.task?`: ${current.task}`:''}.`);
  }catch(reason){setError(reason instanceof Error?reason.message:'Action update was not saved.');}
 finally{setBusyId(null)}
 };
 const restoreAction=async(assessment:EventActionAssessment)=>{
  if(!canRepair||busyId)return;const source=assessment.source,setId=`restore:${source.id}`;setBusyId(setId);setNotice('');setError('');
  try{const next={...canonical,departmentWork:[...(canonical.departmentWork||[]),occurrenceActionFromApproved(event.id,source)]};await saveEventPlanConfirmed(next,canonical);setNotice(`Approved action restored to live execution: ${source.task}.`)}catch(reason){setError(reason instanceof Error?reason.message:'The approved action was not restored.')}finally{setBusyId(null)}
 };
 return <>
  <div style={{gridColumn:'1 / -1'}}><EventExecutionReadinessSummary readiness={readiness} canRepair={canRepair} onRestore={item=>void restoreAction(item)}/>{!canRepair&&readiness.state==='NOT_READY'&&<p className="policy">Readiness inputs can be repaired by an authorized Event planner before execution starts. Historical, started and completed occurrences remain unchanged.</p>}<EventDaySheet event={event} plan={canonical} canUpdate={canUpdate} canAssignOwner={canRepair} onActionSave={(id,patch)=>void updateAction(id,patch)} busyId={busyId}/>{!canUpdate&&<p className="policy">Day Sheet updates require Event edit authority{canonical.status==='PUBLISHED'?' and Event publish authority':''}.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>
 </>;
}
