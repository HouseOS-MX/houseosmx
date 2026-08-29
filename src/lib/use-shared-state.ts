"use client";
import {Dispatch,SetStateAction,useCallback,useEffect,useRef,useState} from "react";

export type SharedSyncState={status:"LOADING"|"SYNCED"|"SAVING"|"CONFLICT"|"OFFLINE";revision:number;updatedBy?:string;updatedAt?:string;message?:string};
type Envelope<T>={scope:string;revision:number;state:T|null;updatedAt:string|null;updatedBy:string|null};
type Options<T>={
  normalize:(value:unknown)=>T;
  prepareRemote?:(value:T)=>unknown;
  mergeRemote?:(remote:unknown,current:T)=>T;
};

type SharedStateResult<T>={
  state:T;
  setState:Dispatch<SetStateAction<T>>;
  sync:SharedSyncState;
  commit:(updater:(current:T)=>T)=>Promise<T>;
};

export function useSharedState<T>(scope:string,seed:T,storageKey:string,options:Options<T>):SharedStateResult<T>{
  const [state,setState]=useState<T>(seed);
  const [sync,setSync]=useState<SharedSyncState>({status:"LOADING",revision:0});
  const stateRef=useRef(state);const revisionRef=useRef(0);const hydratedRef=useRef(false);const dirtyRef=useRef(false);const lastRemoteRef=useRef("");const saveTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const prepare=(value:T)=>options.prepareRemote?options.prepareRemote(value):value;
  useEffect(()=>{stateRef.current=state},[state]);

  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      let local=seed;
      try{const raw=window.localStorage.getItem(storageKey);if(raw)local=options.normalize(JSON.parse(raw));}catch{}
      try{
        const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
        if(!response.ok)throw new Error(`Shared state unavailable (${response.status})`);
        const envelope=await response.json() as Envelope<T>;
        if(envelope.state!==null){
          const remote=options.mergeRemote?options.mergeRemote(envelope.state,local):options.normalize(envelope.state);
          if(cancelled)return;stateRef.current=remote;setState(remote);revisionRef.current=envelope.revision;lastRemoteRef.current=JSON.stringify(prepare(remote));
          setSync({status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined});
        }else{
          const prepared=prepare(local);
          const init=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision:0})});
          if(!init.ok)throw new Error(`Could not initialize shared state (${init.status})`);
          const created=await init.json() as Envelope<T>;if(cancelled)return;
          stateRef.current=local;setState(local);revisionRef.current=created.revision;lastRemoteRef.current=JSON.stringify(prepared);setSync({status:"SYNCED",revision:created.revision,updatedBy:created.updatedBy||undefined,updatedAt:created.updatedAt||undefined});
        }
      }catch(error){if(cancelled)return;stateRef.current=local;setState(local);setSync({status:"OFFLINE",revision:0,message:error instanceof Error?error.message:"Shared state unavailable"});}
      hydratedRef.current=true;
    })();
    return()=>{cancelled=true};
  // options are deliberately configured once by each provider.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,storageKey]);

  const commit=useCallback(async(updater:(current:T)=>T)=>{
    if(!hydratedRef.current)throw new Error("Shared state is still loading. Try again in a moment.");
    if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}
    dirtyRef.current=true;setSync(s=>({...s,status:"SAVING",message:undefined}));

    const save=async(base:T,expectedRevision:number)=>{
      const next=updater(base);const prepared=prepare(next);const json=JSON.stringify(prepared);
      const response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision})});
      return{response,next,json};
    };

    try{
      let result=await save(stateRef.current,revisionRef.current);
      if(result.response.status===409){
        const conflict=await result.response.json() as {current?:Envelope<T>};
        if(!conflict.current||conflict.current.state===null||conflict.current.state===undefined)throw new Error("Shared state changed on another device. Reload and try again.");
        const base=options.mergeRemote?options.mergeRemote(conflict.current.state,stateRef.current):options.normalize(conflict.current.state);
        result=await save(base,conflict.current.revision);
      }
      if(!result.response.ok){const body=await result.response.json().catch(()=>null) as {error?:string}|null;throw new Error(body?.error||`Save failed (${result.response.status})`)}
      const saved=await result.response.json() as Envelope<T>;
      revisionRef.current=saved.revision;lastRemoteRef.current=result.json;dirtyRef.current=false;stateRef.current=result.next;setState(result.next);
      try{window.localStorage.setItem(storageKey,JSON.stringify(result.next));}catch{}
      setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined});
      return result.next;
    }catch(error){
      dirtyRef.current=false;setSync(s=>({...s,status:"OFFLINE",message:error instanceof Error?error.message:"Shared save failed"}));throw error;
    }
  // provider options are stable configuration for a given mounted scope.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,storageKey]);

  useEffect(()=>{
    if(!hydratedRef.current)return;
    try{window.localStorage.setItem(storageKey,JSON.stringify(state));}catch{}
    const prepared=prepare(state);const json=JSON.stringify(prepared);
    if(json===lastRemoteRef.current)return;
    dirtyRef.current=true;setSync(s=>({...s,status:s.status==="OFFLINE"?"OFFLINE":"SAVING"}));
    if(saveTimer.current)clearTimeout(saveTimer.current);
    saveTimer.current=setTimeout(async()=>{
      try{
        let response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision:revisionRef.current})});
        if(response.status===409){
          const body=await response.json() as {current?:Envelope<T>};
          if(options.mergeRemote&&body.current?.state!==null&&body.current?.state!==undefined){
            const merged=options.mergeRemote(body.current.state,stateRef.current);const mergedPrepared=prepare(merged);const mergedJson=JSON.stringify(mergedPrepared);
            response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:mergedPrepared,expectedRevision:body.current.revision})});
            if(response.ok){
              const saved=await response.json() as Envelope<T>;revisionRef.current=saved.revision;lastRemoteRef.current=mergedJson;dirtyRef.current=false;stateRef.current=merged;setState(merged);setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined});return;
            }
          }
          setSync({status:"CONFLICT",revision:body.current?.revision??revisionRef.current,updatedBy:body.current?.updatedBy||undefined,updatedAt:body.current?.updatedAt||undefined,message:"Another device changed this state before this device saved. Reload to reconcile."});return;
        }
        if(!response.ok)throw new Error(`Save failed (${response.status})`);
        const saved=await response.json() as Envelope<T>;revisionRef.current=saved.revision;lastRemoteRef.current=json;dirtyRef.current=false;setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined});
      }catch(error){setSync(s=>({...s,status:"OFFLINE",message:error instanceof Error?error.message:"Shared save failed"}));}
    },300);
    return()=>{if(saveTimer.current)clearTimeout(saveTimer.current)};
  // prepare is provider configuration; state changes are the synchronization trigger.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[state,scope,storageKey]);

  useEffect(()=>{
    const timer=window.setInterval(async()=>{
      if(!hydratedRef.current||dirtyRef.current)return;
      try{
        const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});if(!response.ok)return;
        const remote=await response.json() as Envelope<T>;
        if(remote.state===null||remote.revision<=revisionRef.current)return;
        const merged=options.mergeRemote?options.mergeRemote(remote.state,stateRef.current):options.normalize(remote.state);
        const json=JSON.stringify(prepare(merged));revisionRef.current=remote.revision;lastRemoteRef.current=json;stateRef.current=merged;setState(merged);setSync({status:"SYNCED",revision:remote.revision,updatedBy:remote.updatedBy||undefined,updatedAt:remote.updatedAt||undefined});
      }catch{}
    },1500);
    return()=>window.clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope]);

  return {state,setState,sync,commit};
}
