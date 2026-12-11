"use client";
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useCallback,useEffect,useRef,useState} from 'react';
import {toolsWriteBody} from '@/domain/tools-write';
import {getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
import {ProviderPollGate} from '@/lib/provider-polling';
import type {ToolsState} from '@/domain/tools';
import type {SharedCommitOptions,SharedSyncState} from '@/lib/use-shared-state';

/** No full-document cache, seed initialization, optimistic success or offline replay. */
export function useScopedTools(identity:string,empty:ToolsState){
 const waiting=useDeferInitialDashboardRead();
 const [state,setState]=useState(empty),[sync,setSync]=useState<SharedSyncState>({status:'LOADING',revision:0});
 const saved=useRef(empty),revision=useRef(0),busy=useRef(false),active=useRef(true);
 const readerScope=useRef<string|undefined>(undefined),readerBlocked=useRef(false);
 const accept=useCallback((envelope:{scope:string;state:ToolsState|null;revision:number;updatedAt:string|null;updatedBy:string|null;auditWarning?:string;readScope?:string})=>{
  if(readerBlocked.current)throw new Error('Access changed. Reload under the current authenticated profile.');
  if(envelope.readScope&&readerScope.current&&envelope.readScope!==readerScope.current){
   readerBlocked.current=true;saved.current=empty;revision.current=0;
   if(active.current){setState(empty);setSync({status:'RESTRICTED',revision:0,message:'Access changed. Reload under the current authenticated profile.'});}
   throw new Error('Access changed. Reload under the current authenticated profile.');
  }
  if(!envelope.state)throw new Error('Canonical Tools source is unavailable.');
  if(envelope.scope!=='tools'||!Number.isSafeInteger(envelope.revision)||envelope.revision<revision.current)throw new Error('Canonical Tools response is invalid or older than the confirmed state.');
  if(envelope.readScope)readerScope.current=envelope.readScope;
  const next={...empty,...envelope.state};saved.current=next;revision.current=envelope.revision;
  if(active.current){setState(next);setSync({status:'SYNCED',revision:envelope.revision,updatedAt:envelope.updatedAt||undefined,updatedBy:envelope.updatedBy||undefined,...(envelope.auditWarning?{message:'Saved, but audit recording needs review. Do not repeat the save.'}:{})});}
  return next;
 },[empty]);
 useEffect(()=>{
  if(waiting)return;
  active.current=true;let cancelled=false;const controller=new AbortController();
  const gate=new ProviderPollGate();
  const refresh=async()=>{
   if(busy.current||readerBlocked.current||cancelled||!gate.tryStart())return;
   const authority=getClientSecuritySnapshot();
   const current=()=>!cancelled&&isClientSecurityCurrent(authority)&&!busy.current;
   let denied=false;
   const read=async(path:string)=>{
    const response=await fetch(path,{cache:'no-store',signal:controller.signal});
    denied=response.status===401||response.status===403;
    const body=await response.json();
    if(!response.ok)throw new Error(body.error||'Scoped work source unavailable.');
    if(body.scope!=='tools'||!Number.isSafeInteger(body.revision)||body.revision<1)throw new Error('Canonical Tools source is unavailable.');
    return body;
   };
   try{
    // Old servers cannot attest a projection identity: retain their authorized
    // full-read behavior rather than trusting revision metadata alone.
    if(revision.current&&readerScope.current){
     const metadata=await read('/api/shared/tools?metadata=1');
     if(!current())return;
     if(!metadata.readScope)throw new Error('Scoped work access could not be confirmed. Reload before editing.');
     if(metadata.readScope!==readerScope.current){
      denied=true;readerBlocked.current=true;
      throw new Error('Access changed. Reload under the current authenticated profile.');
     }
     if(metadata.revision<revision.current){gate.succeeded();return;}
     if(metadata.revision===revision.current){
      setSync(previous=>({status:'SYNCED',revision:revision.current,updatedAt:metadata.updatedAt||previous.updatedAt,updatedBy:metadata.updatedBy||previous.updatedBy}));
      gate.succeeded();return;
     }
    }
    const body=await read('/api/shared/tools');
    if(current()){
     if(readerScope.current&&!body.readScope)throw new Error('Scoped work access could not be confirmed. Reload before editing.');
     if(readerScope.current&&body.readScope!==readerScope.current){
      denied=true;readerBlocked.current=true;
      throw new Error('Access changed. Reload under the current authenticated profile.');
     }
     if(body.revision>=revision.current)accept(body);
    }
    gate.succeeded();
   }catch(error){
    if(!current())return;
    if(denied||readerBlocked.current){
     saved.current=empty;revision.current=0;setState(empty);
     setSync({status:'RESTRICTED',revision:0,message:readerBlocked.current?'Access changed. Reload under the current authenticated profile.':'Access denied. Retained scoped work was cleared.'});
    }else{
     gate.providerFailed();
     setSync(s=>({...s,status:'OFFLINE',message:error instanceof Error?error.message:'Scoped work source unavailable.'}));
    }
   }finally{gate.finished();}
  };
  saved.current=empty;revision.current=0;readerScope.current=undefined;readerBlocked.current=false;setState(empty);setSync({status:'LOADING',revision:0});void refresh();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void refresh();},10000);
  return()=>{cancelled=true;active.current=false;controller.abort();clearInterval(timer);};
 },[identity,empty,accept,waiting]);
 const commit=useCallback(async(updater:(state:ToolsState)=>ToolsState,options?:SharedCommitOptions)=>{
  if(options?.recurrence)throw new Error('Recurring Activity management is outside this scoped Tools session.');
  if(readerBlocked.current)throw new Error('Access changed. Reload under the current authenticated profile.');
  if(busy.current)throw new Error('An update is already saving.');
  if(!revision.current)throw new Error('Canonical work is unavailable. Reload before editing.');
  const before=saved.current,next=updater(before),delta=Object.fromEntries(Object.entries(next).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(before[key as keyof ToolsState])));
  if(!Object.keys(delta).length)return before;
  busy.current=true;setSync(s=>({...s,status:'SAVING',message:undefined}));
  const authority=getClientSecuritySnapshot();
  try{const response=await fetch('/api/shared/tools',{method:'PUT',headers:{'content-type':'application/json'},body:toolsWriteBody(before,next,revision.current)});const body=await response.json();if(!isClientSecurityCurrent(authority))throw new Error('Access changed; reopen saved work.');if(!response.ok)throw new Error(response.status>=500?'Tools save is unconfirmed. Refresh before retrying.':body.error||'Tools save rejected.');if(!Number.isSafeInteger(body.revision)||body.revision<revision.current)throw new Error('Tools save is unconfirmed: invalid revision.');return accept(body);}
  catch(error){if(active.current)setSync(s=>({...s,status:'CONFLICT',message:`Tools save is unconfirmed or rejected: ${error instanceof Error?error.message:'Save unavailable'}. Refresh saved state before retrying; no automatic retry was made.`}));throw error;}
  finally{busy.current=false;}
 },[accept]);
 return {state,sync,commit,acceptCanonical:accept};
}
