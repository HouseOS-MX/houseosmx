"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import type {ToolsState} from '@/domain/tools';
import type {SharedCommitOptions,SharedSyncState} from '@/lib/use-shared-state';

/** No full-document cache, seed initialization, optimistic success or offline replay. */
export function useScopedTools(identity:string,empty:ToolsState){
 const [state,setState]=useState(empty),[sync,setSync]=useState<SharedSyncState>({status:'LOADING',revision:0});
 const saved=useRef(empty),revision=useRef(0),busy=useRef(false),active=useRef(true);
 const accept=useCallback((envelope:{scope:string;state:ToolsState|null;revision:number;updatedAt:string|null;updatedBy:string|null})=>{
  if(!envelope.state)throw new Error('Canonical Tools source is unavailable.');
  const next={...empty,...envelope.state};saved.current=next;revision.current=envelope.revision;
  if(active.current){setState(next);setSync({status:'SYNCED',revision:envelope.revision,updatedAt:envelope.updatedAt||undefined,updatedBy:envelope.updatedBy||undefined});}
  return next;
 },[empty]);
 useEffect(()=>{
  active.current=true;let cancelled=false;const controller=new AbortController();
  const refresh=async()=>{if(busy.current||cancelled)return;try{const response=await fetch('/api/shared/tools',{cache:'no-store',signal:controller.signal});const body=await response.json();if(!response.ok)throw new Error(body.error||'Scoped work source unavailable.');if(!cancelled)accept(body);}catch(error){if(!cancelled)setSync({status:'OFFLINE',revision:revision.current,message:error instanceof Error?error.message:'Scoped work source unavailable.'});}};
  saved.current=empty;revision.current=0;setState(empty);setSync({status:'LOADING',revision:0});void refresh();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void refresh();},10000);
  return()=>{cancelled=true;active.current=false;controller.abort();clearInterval(timer);};
 },[identity,empty,accept]);
 const commit=useCallback(async(updater:(state:ToolsState)=>ToolsState,options?:SharedCommitOptions)=>{
  if(options?.recurrence)throw new Error('Recurring Activity management is outside this scoped Tools session.');
  if(busy.current)throw new Error('An update is already saving.');
  if(!revision.current)throw new Error('Canonical work is unavailable. Reload before editing.');
  const before=saved.current,next=updater(before),delta=Object.fromEntries(Object.entries(next).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(before[key as keyof ToolsState])));
  if(!Object.keys(delta).length)return before;
  busy.current=true;setSync(s=>({...s,status:'SAVING',message:undefined}));
  try{const response=await fetch('/api/shared/tools',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:revision.current,state:delta})});const body=await response.json();if(!response.ok)throw new Error(body.error||'Changes were not saved.');return accept(body);}
  catch(error){if(active.current)setSync(s=>({...s,status:'CONFLICT',message:`Changes were not saved: ${error instanceof Error?error.message:'Save unavailable'}. Refresh and retry explicitly.`}));throw error;}
  finally{busy.current=false;}
 },[accept]);
 return {state,sync,commit,acceptCanonical:accept};
}
