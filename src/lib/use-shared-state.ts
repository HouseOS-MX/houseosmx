"use client";
import {Dispatch,SetStateAction,useCallback,useEffect,useRef,useState} from "react";
import {SessionCommandQueue} from "@/domain/session-command-queue";
import {useAccessSession} from "@/components/AccessGate";
import {isServerOwnedSharedScope,sharedCacheKey,sharedFailureStatus} from "@/domain/shared-client-boundary";

export type SharedSyncState={status:"LOADING"|"SYNCED"|"SAVING"|"CONFLICT"|"OFFLINE"|"ERROR";revision:number;updatedBy?:string;updatedAt?:string;message?:string;pendingOffline?:boolean};
type Envelope<T>={scope:string;revision:number;state:T|null;updatedAt:string|null;updatedBy:string|null};
type Options<T>={normalize:(value:unknown)=>T;prepareRemote?:(value:T)=>unknown;mergeRemote?:(remote:unknown,current:T)=>T;readOnly?:boolean;};
type SharedStateResult<T>={state:T;setState:Dispatch<SetStateAction<T>>;sync:SharedSyncState;commit:(updater:(current:T)=>T)=>Promise<T>;};
class SharedHttpError extends Error{constructor(readonly status:number,message:string){super(message);}}

/** Server snapshots are read models. setState changes the local view only.
 * Only an explicit commit writes; failed/rejected full snapshots are never queued
 * for silent replay. Canonical command scopes cannot be mutated by this hook.
 */
export function useSharedState<T>(scope:string,seed:T,storageKey:string,options:Options<T>):SharedStateResult<T>{
 const {user}=useAccessSession();
 const [state,setState]=useState<T>(seed),[sync,setSync]=useState<SharedSyncState>({status:"LOADING",revision:0});
 const stateRef=useRef(state),revision=useRef(0),ready=useRef(false),saving=useRef(false),generation=useRef(0);
 const commandQueue=useRef(new SessionCommandQueue()),commandFailure=useRef<Partial<SharedSyncState>|null>(null);
 const optionsRef=useRef(options);optionsRef.current=options;
 const seedRef=useRef(seed);seedRef.current=seed;
 const key=sharedCacheKey(storageKey,user.id,scope),readOnly=Boolean(options.readOnly||isServerOwnedSharedScope(scope));
 useEffect(()=>{stateRef.current=state;},[state]);
 const prepare=useCallback((value:T)=>optionsRef.current.prepareRemote?optionsRef.current.prepareRemote(value):value,[]);
 const accept=useCallback((envelope:Envelope<T>)=>{
  const normalized=envelope.state===null?seedRef.current:optionsRef.current.normalize(envelope.state);
  // Local presentation-only fields (e.g. role lens) may merge for editable House
  // state. Canonical server-owned work never uses local timestamps as authority.
  const next=!readOnly&&envelope.state!==null&&optionsRef.current.mergeRemote?optionsRef.current.mergeRemote(envelope.state,stateRef.current):normalized;
  revision.current=envelope.revision;stateRef.current=next;setState(next);
  setSync({status:"SYNCED",revision:envelope.revision,updatedAt:envelope.updatedAt||undefined,updatedBy:envelope.updatedBy||undefined,pendingOffline:false,...(commandFailure.current||{})});
  return next;
 },[readOnly]);
 const read=useCallback(async()=>{
  const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
  if(!response.ok){const body=await response.json().catch(()=>null);throw new SharedHttpError(response.status,body?.error||`Shared state unavailable (${response.status}).`);}
  return response.json() as Promise<Envelope<T>>;
 },[scope]);
 const failure=useCallback((error:unknown)=>{
  const status=error instanceof SharedHttpError?sharedFailureStatus(error.status):"OFFLINE";
  if(error instanceof SharedHttpError&&(error.status===401||error.status===403)){stateRef.current=seedRef.current;setState(seedRef.current);}
  setSync({status,revision:revision.current,message:error instanceof Error?error.message:"Shared state unavailable; no change was saved.",pendingOffline:false});
 },[]);
 useEffect(()=>{
  const current=++generation.current;commandQueue.current.cancel();commandFailure.current=null;ready.current=false;saving.current=false;revision.current=0;
  stateRef.current=seedRef.current;setState(seedRef.current);setSync({status:"LOADING",revision:0});
  // Discard legacy unscoped snapshots/pending writes. They must never cross users
  // or be replayed under a newly authenticated identity.
  try{localStorage.removeItem(storageKey);localStorage.removeItem(`${storageKey}:pending:${scope}`);localStorage.removeItem(key);localStorage.removeItem(`${key}:pending`);}catch{}
  void(async()=>{
   try{
    let envelope=await read();if(generation.current!==current)return;
    if(envelope.state===null&&!readOnly){
     const response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepare(seedRef.current),expectedRevision:0})});
     if(response.status===409)envelope=await read();
     else if(!response.ok){const body=await response.json().catch(()=>null);throw new SharedHttpError(response.status,body?.error||"Shared configuration is not initialized for this user.");}
     else envelope=await response.json();
    }
    if(generation.current===current){accept(envelope);ready.current=true;}
   }catch(error){if(generation.current===current){commandFailure.current={status:error instanceof SharedHttpError?sharedFailureStatus(error.status):"OFFLINE",message:error instanceof Error?error.message:"Save failed."};failure(error);ready.current=true;}}
  })();
  return()=>{generation.current++;commandQueue.current.cancel();};
 },[scope,key,storageKey,readOnly,read,prepare,accept,failure]);
 const commit=useCallback((updater:(value:T)=>T)=>commandQueue.current.run(async()=>{
  if(readOnly){const error=new SharedHttpError(409,"Server-owned work requires its canonical action API.");failure(error);throw error;}
  if(!ready.current)throw new Error("Wait for the current account data to load before saving.");
  commandFailure.current=null;
  saving.current=true;const current=generation.current,previous=stateRef.current;
  setSync(value=>({...value,status:"SAVING",message:undefined,pendingOffline:false}));
  try{
   // Capture intention once; rebase only after an explicit revision conflict.
   let base=stateRef.current,expectedRevision=revision.current;
   for(let attempt=0;attempt<2;attempt++){
    const next=updater(base);
    const response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepare(next),expectedRevision})});
    const body=await response.json().catch(()=>null);
    if(generation.current!==current)throw new Error("Account changed before save confirmation. Reload to check the action.");
    if(response.ok)return accept(body as Envelope<T>);
    if(response.status===409&&body?.current?.state!==null&&body?.current?.state!==undefined&&attempt===0){base=optionsRef.current.normalize(body.current.state);expectedRevision=body.current.revision;continue;}
    throw new SharedHttpError(response.status,body?.error||`Save failed (${response.status}).`);
   }
   return previous;
  }catch(error){if(generation.current===current){commandFailure.current={status:error instanceof SharedHttpError?sharedFailureStatus(error.status):"OFFLINE",message:error instanceof Error?error.message:"Save failed."};failure(error);try{const latest=await read();if(generation.current===current){const normalized=latest.state===null?seedRef.current:optionsRef.current.normalize(latest.state);revision.current=latest.revision;stateRef.current=normalized;setState(normalized);}}catch{}}throw error;}
  finally{if(generation.current===current)saving.current=false;}
 }),[scope,readOnly,prepare,read,accept,failure]);
 useEffect(()=>{
  let running=false;
  const refresh=async()=>{if(running||saving.current||!ready.current||document.visibilityState!=="visible")return;running=true;const current=generation.current;
   try{const latest=await read();if(generation.current===current&&!saving.current&&latest.revision>=revision.current)accept(latest);}
   catch(error){if(generation.current===current)failure(error);}finally{running=false;}
  };
  const onVisible=()=>{void refresh();};const timer=window.setInterval(onVisible,10000);
  window.addEventListener("focus",onVisible);document.addEventListener("visibilitychange",onVisible);
  return()=>{window.clearInterval(timer);window.removeEventListener("focus",onVisible);document.removeEventListener("visibilitychange",onVisible);};
 },[read,accept,failure]);
 return{state,setState,sync,commit};
}
