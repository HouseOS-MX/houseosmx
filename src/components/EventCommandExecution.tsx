'use client';
import React,{useEffect,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {EventDaySheet} from '@/components/EventDaySheet';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';

export function EventCommandExecution({event,plan}:{event:CalendarEvent;plan:EventPlan}){
 const {state,saveEventPlanConfirmed}=useToolsRuntime(),{profile,user}=useAccessSession();
 const canonical=state.eventPlans.find(row=>row.eventId===plan.eventId)||plan;
 const [busyId,setBusyId]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 useEffect(()=>{setNotice('');setError('')},[canonical.id]);
 const canUpdate=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(canonical.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const updateAction=async(id:string,patch:Pick<EventDepartmentWork,'status'|'observation'|'blockedReason'>)=>{
  if(!canUpdate||busyId)return;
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
 return <>
  <div style={{gridColumn:'1 / -1'}}><EventDaySheet event={event} plan={canonical} canUpdate={canUpdate} onActionSave={(id,patch)=>void updateAction(id,patch)} busyId={busyId}/>{!canUpdate&&<p className="policy">Day Sheet updates require Event edit authority{canonical.status==='PUBLISHED'?' and Event publish authority':''}.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>
 </>;
}
