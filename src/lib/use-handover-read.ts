'use client';
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {contextualHandoverAccess,type HandoverContext} from '@/domain/handover-context';
import {clientSecurityIdentity} from './client-security-context';

/** One scoped read; the workspace may request its existing 30-second refresh separately. */
export function useHandoverRead<T>(context:HandoverContext,summary:boolean,validate:(value:unknown)=>value is T){
 const {user,profile,verification}=useAccessSession(),allowed=verification==='AUTHENTICATED'&&contextualHandoverAccess(profile,context);
 const [refresh,setRefresh]=useState(0),[result,setResult]=useState<{key:string;generation:number;data:T|null;error:string}|null>(null);
 const waiting=useDeferInitialDashboardRead();
 const key=JSON.stringify([clientSecurityIdentity(user,profile),verification,context,summary,refresh]);
 const boundary=useRef({key,generation:0});
 if(boundary.current.key!==key)boundary.current={key,generation:boundary.current.generation+1};
 useEffect(()=>{
  if(!allowed||waiting)return;
  const captured=++boundary.current.generation,abort=new AbortController();
  const current=()=>!abort.signal.aborted&&boundary.current.key===key&&boundary.current.generation===captured;
  void(async()=>{let failure='Handover coverage could not be established. Retry the saved view.';try{
   const response=await fetch(`/api/handover?context=${context}${summary?'&summary=1':''}`,{cache:'no-store',signal:abort.signal,headers:summary?{'X-Handover-View':'connected'}:{}}),body:unknown=await response.json();
   if(!current())return;
   const envelope=body as {context?:unknown;summary?:{context?:unknown}}|null;
   if(!response.ok||!validate(body)||(envelope?.context??envelope?.summary?.context)!==context){failure=response.status===409?'Personal coverage is unavailable until this account is explicitly linked to an active Person.':response.status===401||response.status===403?'Handover access is unavailable under this account.':failure;throw Error('Unavailable');}
   setResult({key,generation:captured,data:body,error:''});
  }catch{if(current())setResult({key,generation:captured,data:null,error:failure});}})();
  return()=>{abort.abort();boundary.current.generation++;};
 },[key,context,summary,allowed,validate,waiting]);
 const refreshRead=useCallback(()=>setRefresh(v=>v+1),[]);
 const visible=allowed&&result?.key===key&&result.generation===boundary.current.generation;
 return{allowed,data:visible?result.data:null,error:visible?result.error:'',refresh:refreshRead};
}
