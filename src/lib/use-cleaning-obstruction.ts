'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getClientSecuritySnapshot,getServerSecuritySnapshot,subscribeClientSecurity,isClientSecurityCurrent,rejectCurrentAuthorization} from './client-security-context';
import {useHouseRuntime} from '@/components/HouseRuntime';
import type {ObstructionCommand} from '@/server/cleaning-obstruction';
export function useCleaningObstructionMutation(){
 const {acceptCleaningObstructionReceipt}=useHouseRuntime();
 const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const locked=useRef(false),operation=useRef({request:'',id:''});
 useEffect(()=>{setError('');setNotice('');setBusy(false);locked.current=false;operation.current={request:'',id:''};},[security.generation]);
 const perform=async(input:Omit<ObstructionCommand,'operationId'>)=>{
  if(locked.current)return null;const authority=getClientSecuritySnapshot();if(authority.phase!=='VERIFIED'){setError('Access must be verified before acting.');return null;}
  const request=JSON.stringify(input);if(operation.current.request!==request)operation.current={request,id:crypto.randomUUID()};
  locked.current=true;setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/api/housekeeping/obstruction',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...input,operationId:operation.current.id})});
   const body=await response.json().catch(()=>null);if(!isClientSecurityCurrent(authority))return null;
   if(response.status===401||response.status===403)rejectCurrentAuthorization(authority);
   if(!response.ok||!body?.ok)throw Error((body?.committed?'Some state was saved; the physical hold has not been confirmed cleared. Review saved state before retrying. ':'')+(body?.error||'Outcome is unknown. Find saved state before an explicit retry.'));
   try{acceptCleaningObstructionReceipt(body,authority);}catch(error){throw Error('Action saved; its display receipt could not be confirmed. Keep your draft and review saved state before retrying. '+(error instanceof Error?error.message:''));}
   setNotice(body.duplicate?'Existing saved issue found; no duplicate or note overwrite.':input.action==='REPORT'?'Cannot clean saved · Front Desk investigation requested.':'Physical obstruction cleared · Cleaning must restart and complete normal independent verification.');
   return body;
  }catch(e){if(isClientSecurityCurrent(authority))setError(e instanceof Error?e.message:'Outcome is unknown. Review saved state before an explicit retry.');return null;}
  finally{if(isClientSecurityCurrent(authority)){locked.current=false;setBusy(false);}}
 };
 return{perform,busy,error,notice,security};
}

