'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {closesGuestCase,confirmsResolution,deskCaseActions,deskCaseNoteMinimum,frontDeskResolution,guestCaseProperty,type DeskAction,type ResolutionIntent} from '@/domain/front-desk-guest-resolution';
import type {GuestCase} from '@/domain/types';
import {clientSecurityIdentity,getClientSecuritySnapshot,isClientSecurityCurrent} from './client-security-context';

type Pending={intent:ResolutionIntent;rejected:boolean;failure?:string};
type Feedback={id:string;action:DeskAction['type'];phase:'saving'|'checking'|'unconfirmed'|'error'|'confirmed';message:string};
export function useFrontDeskGuestResolution(date:string){
 const {user,profile,verification}=useAccessSession();
 const scope=JSON.stringify([clientSecurityIdentity(user,profile),date]),active=useRef(scope);
 active.current=scope;
 const epoch=useRef(0),locks=useRef(new Set<string>()),pending=useRef(new Map<string,Pending>());
 const [feedback,setFeedback]=useState<Record<string,Feedback>>({});
 const [savedCases,setSavedCases]=useState<Record<string,GuestCase>>({});
 useEffect(()=>{active.current=scope;setFeedback({});setSavedCases({});pending.current.clear();locks.current.clear();return()=>{active.current='';epoch.current++;};},[scope]);
 const report=(intent:ResolutionIntent,phase:Feedback['phase'],message:string)=>setFeedback(rows=>{
  const next=Object.fromEntries(Object.entries(rows).filter(([,entry])=>entry.phase!=='confirmed'));
  return {...next,[intent.id]:{id:intent.id,action:intent.action,phase,message}};
 });
 const authorized=()=>verification==='AUTHENTICATED'&&getClientSecuritySnapshot().phase==='VERIFIED'&&getClientSecuritySnapshot().identity===clientSecurityIdentity(user,profile);
 const check=async(attempt:Pending,current:()=>boolean)=>{
  const {intent}=attempt;
  const warning=intent.action==='RECORD_VERBAL_WARNING';
  report(intent,'checking',warning?'Checking the saved warning…':'Checking the saved case…');
  try{
   const response=await fetch('/api/guest-care?caseId='+encodeURIComponent(intent.id),{cache:'no-store',signal:warning?AbortSignal.timeout(10_000):undefined});
   const body=await response.json();if(!current())return false;
   const row:GuestCase|undefined=body.caseRecord;
   if(!response.ok||!body.ok||body.propertyId!==guestCaseProperty||row?.id!==intent.id)throw Error('The saved case could not be checked.');
   if(!confirmsResolution(row,intent)){
    if(attempt.rejected||(row.lifecycleVersion??0)>intent.expectedVersion){
     setSavedCases(rows=>({...rows,[row.id]:row}));
     pending.current.delete(intent.id);report(intent,'error',attempt.failure||'Case changed. Review the current case.');return false;
    }
    throw Error('Case update is unconfirmed. Check the saved case again.');
   }
   setSavedCases(rows=>({...rows,[row.id]:row}));pending.current.delete(intent.id);
   if(warning){
    report(intent,'confirmed',attempt.failure?'Verbal warning recorded. Additional processing is unconfirmed.':'Verbal warning recorded.');
    return true;
   }
   if(attempt.failure){report(intent,'error','The exact action is saved. Additional processing was unconfirmed.');return false;}
   report(intent,'confirmed',closesGuestCase(intent)?'Resolution confirmed':'Case update confirmed');return true;
  }catch(error){if(current())report(intent,'unconfirmed',error instanceof Error?error.message:'Resolution is unconfirmed.');return false;}
 };
 const apply=async(row:GuestCase,request:DeskAction)=>{
  if(locks.current.has(row.id)||pending.current.has(row.id)||!authorized())return false;
  const minimum=deskCaseNoteMinimum(request.type);
  if(!deskCaseActions(row,profile).includes(request.type)||('note' in request&&request.note.trim().length<minimum)||('reason' in request&&request.reason.trim().length<minimum))return false;
  const captured=getClientSecuritySnapshot(),generation=epoch.current,mounted=()=>active.current===scope&&epoch.current===generation,current=()=>mounted()&&isClientSecurityCurrent(captured);
  const intent:ResolutionIntent={id:row.id,action:request.type,request,expectedVersion:row.lifecycleVersion??0,operationId:crypto.randomUUID(),actorId:user.id};
  const attempt:Pending={intent,rejected:false};pending.current.set(row.id,attempt);locks.current.add(row.id);
  const warning=request.type==='RECORD_VERBAL_WARNING';
  report(intent,'saving',warning?'Saving verbal warning…':'Saving case action…');
  try{
   const {type,...fields}=request;
   const body={id:intent.id,action:type,...fields,expectedVersion:intent.expectedVersion,operationId:intent.operationId};
   try{
    const response=await fetch('/api/guest-care',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:warning?AbortSignal.timeout(15_000):undefined});
    const result=await response.json();if(!current())return false;
    if(response.status===401||response.status===403){pending.current.delete(row.id);report(intent,'error','Access to this case was denied.');return false;}
    if(!response.ok||!result.ok){attempt.failure=result.error||'The resolution request failed.';attempt.rejected=response.status>=400&&response.status<500;}
    else if(!confirmsResolution(result.caseRecord,intent))attempt.failure='The save receipt could not be matched to this action.';
   }catch{if(!current())return false;attempt.failure='The save response was interrupted.';}
   return await check(attempt,current);
  }finally{if(mounted()){locks.current.delete(row.id);if(!current()&&pending.current.get(row.id)===attempt)report(intent,'unconfirmed','Session verification changed. Check the saved case after access returns.');}}
 };
 const resolve=(row:GuestCase,note:string)=>{
  const {action}=frontDeskResolution(row,profile);
  if(!action)return Promise.resolve(false);
  return apply(row,action==='RESOLVE_CONDUCT'?{type:action,note:note.trim()}:{type:action,outcome:'RECOVERED',note:note.trim()});
 };
 const checkSaved=async(id:string)=>{
  const attempt=pending.current.get(id);if(!attempt||locks.current.has(id)||!authorized())return;
  locks.current.add(id);const captured=getClientSecuritySnapshot(),generation=epoch.current,mounted=()=>active.current===scope&&epoch.current===generation,current=()=>mounted()&&isClientSecurityCurrent(captured);
  try{return await check(attempt,current);}finally{if(mounted()){locks.current.delete(id);if(!current())report(attempt.intent,'unconfirmed','Check the saved case after access returns.');}}
 };
 const locked=(id:string)=>['saving','checking','unconfirmed'].includes(feedback[id]?.phase);
 return {resolve,apply,checkSaved,savedCases,feedback:Object.values(feedback),profile,scope,paused:verification!=='AUTHENTICATED',locked};
}
