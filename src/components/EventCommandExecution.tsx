'use client';
import React,{useEffect,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {EventDaySheet} from '@/components/EventDaySheet';
import {EventExecutionPlan} from '@/components/EventExecutionPlan';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';

export function EventCommandExecution({event,plan}:{event:CalendarEvent;plan:EventPlan}){
 const {state,saveEventPlanConfirmed}=useToolsRuntime(),{profile}=useAccessSession();
 const canonical=state.eventPlans.find(row=>row.eventId===plan.eventId)||plan;
 const [busyId,setBusyId]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 useEffect(()=>{setNotice('');setError('')},[canonical.id]);
 const canUpdate=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(canonical.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 const updateStatus=async(id:string,status:EventDepartmentWork['status'])=>{
  if(!canUpdate||busyId)return;
  setBusyId(id);setNotice('');setError('');
  try{
   const next={...canonical,departmentWork:(canonical.departmentWork||[]).map(row=>row.id===id?{...row,status}:row)};
   await saveEventPlanConfirmed(next,canonical);
   setNotice('Action status saved to the canonical Master Execution Plan.');
  }catch(reason){setError(reason instanceof Error?reason.message:'Action status was not saved.');}
  finally{setBusyId(null)}
 };
 return <>
  <div style={{gridColumn:'1 / -1'}}><EventDaySheet event={event} plan={canonical} canUpdate={canUpdate} onStatusChange={(id,status)=>void updateStatus(id,status)} busyId={busyId}/>{!canUpdate&&<p className="policy">Day Sheet status updates require Event edit authority{canonical.status==='PUBLISHED'?' and Event publish authority':''}.</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>
  <div style={{gridColumn:'1 / -1'}}><EventExecutionPlan plan={canonical}/></div>
 </>;
}
