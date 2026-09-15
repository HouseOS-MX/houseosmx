"use client";
import {Dispatch,SetStateAction,useCallback,useEffect,useRef,useState} from "react";
import {isProviderFailureStatus,ProviderPollGate} from "@/lib/provider-polling";

export type SharedSyncState={status:"LOADING"|"SYNCED"|"SAVING"|"CONFLICT"|"OFFLINE"|"RESTRICTED";revision:number;updatedBy?:string;updatedAt?:string;message?:string;pendingOffline?:boolean};
type Envelope<T>={scope:string;revision:number;state:T|null;updatedAt:string|null;updatedBy:string|null};
type Options<T>={normalize:(value:unknown)=>T;prepareRemote?:(value:T,previous?:T)=>unknown;mergeRemote?:(remote:unknown,current:T)=>T;mergeLocalOnHydrate?:boolean;localKeys?:readonly(keyof T)[];};
type SharedStateResult<T>={state:T;setState:Dispatch<SetStateAction<T>>;sync:SharedSyncState;acceptCanonical:(envelope:Envelope<T>)=>void;commit:(updater:(current:T)=>T)=>Promise<T>;};

class RejectedSharedWrite extends Error {}
async function rejectedWrite(response:Response){const body=await response.json().catch(()=>null);return new RejectedSharedWrite(body?.error||`Save rejected (${response.status})`);}

const ACTIVE_POLL_MS=10_000;

export function useSharedState<T>(scope:string,seed:T,storageKey:string,options:Options<T>):SharedStateResult<T>{
  const [state,setState]=useState<T>(seed);
  const [sync,setSync]=useState<SharedSyncState>({status:"LOADING",revision:0});
  const stateRef=useRef(state);
  const canonicalRef=useRef(seed);
  const optionsRef=useRef(options);optionsRef.current=options;
  const revisionRef=useRef(0);
  const hydratedRef=useRef(false);
  const dirtyRef=useRef(false);
  const committingRef=useRef(false);
  const mutationRef=useRef(0);
  const pollGateRef=useRef(new ProviderPollGate());
  const lastRemoteRef=useRef("");
  const saveTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const pendingKey=`${storageKey}:pending:${scope}`;
  const prepare=(value:T,previous?:T)=>optionsRef.current.prepareRemote?optionsRef.current.prepareRemote(value,previous):value;
  // Local role/simulation context is not a canonical write and must remain usable while saving.
  const retainLocal=(canonical:T,local=stateRef.current)=>{if(!optionsRef.current.localKeys?.length)return canonical;const next={...canonical};for(const key of optionsRef.current.localKeys||[])next[key]=local[key];return next;};
  const withoutLocal=(value:T)=>{const next={...value};for(const key of optionsRef.current.localKeys||[])delete next[key];return next;};
  const acceptedState=(envelope:Envelope<T>,fallback:T)=>retainLocal(envelope.state!==null&&envelope.state!==undefined?optionsRef.current.normalize(envelope.state):fallback);
  const setLocalState:Dispatch<SetStateAction<T>>=useCallback(updater=>{
    const next=typeof updater==="function"?(updater as (value:T)=>T)(stateRef.current):updater;
    const localOnly=Boolean(optionsRef.current.localKeys?.length)&&JSON.stringify(withoutLocal(next))===JSON.stringify(withoutLocal(stateRef.current));
    if(committingRef.current&&!localOnly)throw new Error("A shared-state update is already saving. Try again in a moment.");
    if(localOnly)canonicalRef.current=retainLocal(canonicalRef.current,next);else mutationRef.current+=1;
    stateRef.current=next;setState(next);
  },[]);

  useEffect(()=>{stateRef.current=state},[state]);

  const persistLocal=(value:T)=>{try{window.localStorage.setItem(storageKey,JSON.stringify(value));}catch{}};
  const clearPending=()=>{try{window.localStorage.removeItem(pendingKey);}catch{}};
  const readPending=()=>{try{const raw=window.localStorage.getItem(pendingKey);return raw?optionsRef.current.normalize(JSON.parse(raw)):null;}catch{return null;}};

  // A resolved HTTP rejection is not an offline edit. Discard that attempt,
  // restore authoritative state, and leave its failure visible without replaying it.
  const recoverRejectedWrite=async(error:RejectedSharedWrite)=>{
    clearPending();
    let accepted=canonicalRef.current;
    let next:SharedSyncState={status:"OFFLINE",revision:revisionRef.current,pendingOffline:false,message:"Changes were not saved: "+error.message+". Canonical refresh is unavailable; reload before editing."};
    try{
      const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
      if(!response.ok)throw new Error("Canonical refresh failed");
      const envelope=await response.json() as Envelope<T>;
      if(envelope.state===null||envelope.revision<revisionRef.current)throw new Error("Canonical state missing or older than last known state");
      accepted=acceptedState(envelope,accepted);revisionRef.current=envelope.revision;
      next={status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined,pendingOffline:false,message:"Changes were not saved: "+error.message+". Showing saved shared state; review and try again."};
    }catch{}
    canonicalRef.current=accepted;stateRef.current=accepted;lastRemoteRef.current=JSON.stringify(prepare(accepted));
    dirtyRef.current=false;setState(accepted);persistLocal(accepted);clearPending();setSync(next);
    return accepted;
  };

  useEffect(()=>{
    let cancelled=false;
    hydratedRef.current=false;
    (async()=>{
      let local=seed;
      try{const raw=window.localStorage.getItem(storageKey);if(raw)local=optionsRef.current.normalize(JSON.parse(raw));}catch{}
      const pending=readPending();
      if(pending)clearPending();
      try{
        const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
        if(!response.ok)throw new Error(`Shared state unavailable (${response.status})`);
        const envelope=await response.json() as Envelope<T>;
        if(envelope.state!==null){
          const remote=optionsRef.current.normalize(envelope.state);
          canonicalRef.current=remote;
          const resolved=optionsRef.current.mergeRemote&&optionsRef.current.mergeLocalOnHydrate?optionsRef.current.mergeRemote(envelope.state,local):remote;
          if(cancelled)return;
          stateRef.current=resolved;
          setState(resolved);
          revisionRef.current=envelope.revision;
          lastRemoteRef.current=JSON.stringify(prepare(remote));
          setSync({status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined,pendingOffline:false,message:pending?"A previous unsaved local change was discarded after canonical state recovered.":undefined});
        }else{
          const prepared=prepare(local);
          const init=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision:0})});
          if(!init.ok)throw new Error(`Could not initialize shared state (${init.status})`);
          const created=await init.json() as Envelope<T>;
          if(cancelled)return;
          const accepted=acceptedState(created,local);
          canonicalRef.current=accepted;stateRef.current=accepted;
          setState(accepted);
          revisionRef.current=created.revision;
          lastRemoteRef.current=JSON.stringify(prepare(accepted));
          persistLocal(accepted);
          clearPending();
          setSync({status:"SYNCED",revision:created.revision,updatedBy:created.updatedBy||undefined,updatedAt:created.updatedAt||undefined});
        }
      }catch(error){
        if(cancelled)return;
        stateRef.current=local;
        setState(local);
        // The cached copy is display-only while canonical storage is unavailable.
        // Mark it as the observed baseline so hydration cannot replay it as a new edit.
        lastRemoteRef.current=JSON.stringify(prepare(local));
        setSync({status:"OFFLINE",revision:0,message:error instanceof Error?error.message:"Shared state unavailable",pendingOffline:false});
      }finally{
        if(!cancelled)hydratedRef.current=true;
      }
    })();
    return()=>{cancelled=true};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,storageKey]);

  const commit=useCallback(async(updater:(current:T)=>T)=>{
    if(!hydratedRef.current)throw new Error("Shared state is still loading. Try again in a moment.");
    if(committingRef.current)throw new Error("A shared-state update is already saving. Try again in a moment.");
    committingRef.current=true;
    mutationRef.current+=1;
    if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}
    const before=stateRef.current;
    const optimistic=updater(before);
    stateRef.current=optimistic;
    setState(optimistic);
    dirtyRef.current=true;
    setSync(s=>({...s,status:"SAVING",message:undefined,pendingOffline:true}));
    const save=async(base:T,expectedRevision:number)=>{
      const next=updater(base);
      const prepared=prepare(next,base);
      const json=JSON.stringify(prepared);
      const response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision})});
      return{response,next,json};
    };
    try{
      let result={response:await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepare(optimistic,before),expectedRevision:revisionRef.current})}),next:optimistic,json:JSON.stringify(prepare(optimistic))};
      if(result.response.status===409){
        const conflict=await result.response.json() as {current?:Envelope<T>};
        if(!conflict.current||conflict.current.state===null||conflict.current.state===undefined)throw new RejectedSharedWrite("Shared state changed on another device.");
        const base=optionsRef.current.normalize(conflict.current.state);
        result=await save(base,conflict.current.revision);
      }
      if(!result.response.ok){
        throw await rejectedWrite(result.response);
      }
      const saved=await result.response.json() as Envelope<T>;
      const accepted=acceptedState(saved,result.next);
      const acceptedJson=JSON.stringify(prepare(accepted));
      revisionRef.current=saved.revision;
      lastRemoteRef.current=acceptedJson;
      dirtyRef.current=false;
      canonicalRef.current=accepted;stateRef.current=accepted;
      setState(accepted);
      persistLocal(accepted);
      clearPending();
      setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false});
      return accepted;
    }catch(error){
      if(error instanceof RejectedSharedWrite){await recoverRejectedWrite(error);throw error;}
      dirtyRef.current=false;
      clearPending();const accepted=canonicalRef.current;lastRemoteRef.current=JSON.stringify(prepare(accepted));stateRef.current=accepted;setState(accepted);persistLocal(accepted);
      setSync(s=>({...s,status:"OFFLINE",message:`Changes were not saved: ${error instanceof Error?error.message:"Shared save failed"}. Canonical state was restored; retry the action after connectivity recovers.`,pendingOffline:false}));
      throw error;
    }finally{
      committingRef.current=false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,storageKey]);

  useEffect(()=>{
    if(!hydratedRef.current||committingRef.current)return;
    const prepared=prepare(state);
    const json=JSON.stringify(prepared);
    if(json===lastRemoteRef.current){persistLocal(state);return;}
    dirtyRef.current=true;
    setSync(s=>({...s,status:s.status==="OFFLINE"?"OFFLINE":"SAVING",pendingOffline:true}));
    if(saveTimer.current)clearTimeout(saveTimer.current);
    saveTimer.current=setTimeout(async()=>{
      committingRef.current=true;
      try{
        let response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision:revisionRef.current})});
        if(response.status===409){
          const body=await response.json() as {current?:Envelope<T>};
          if(optionsRef.current.mergeRemote&&body.current?.state!==null&&body.current?.state!==undefined){
            const merged=optionsRef.current.mergeRemote(body.current.state,stateRef.current);
            const mergedPrepared=prepare(merged);
            response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:mergedPrepared,expectedRevision:body.current.revision})});
            if(response.ok){
              const saved=await response.json() as Envelope<T>;
              const accepted=acceptedState(saved,merged);
              const acceptedJson=JSON.stringify(prepare(accepted));
              revisionRef.current=saved.revision;
              lastRemoteRef.current=acceptedJson;
              dirtyRef.current=false;
              canonicalRef.current=accepted;stateRef.current=accepted;
              setState(accepted);
              persistLocal(accepted);
              clearPending();
              setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false});
              return;
            }
          }
          throw await rejectedWrite(response);
        }
        if(!response.ok)throw await rejectedWrite(response);
        const saved=await response.json() as Envelope<T>;
        const accepted=acceptedState(saved,stateRef.current);
        const acceptedJson=JSON.stringify(prepare(accepted));
        revisionRef.current=saved.revision;
        lastRemoteRef.current=acceptedJson;
        dirtyRef.current=false;
        canonicalRef.current=accepted;stateRef.current=accepted;
        setState(accepted);
        persistLocal(accepted);
        clearPending();
        setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false});
      }catch(error){
        if(error instanceof RejectedSharedWrite){await recoverRejectedWrite(error);return;}
        dirtyRef.current=false;
        clearPending();const accepted=canonicalRef.current;lastRemoteRef.current=JSON.stringify(prepare(accepted));stateRef.current=accepted;setState(accepted);persistLocal(accepted);
        setSync(s=>({...s,status:"OFFLINE",message:`Changes were not saved: ${error instanceof Error?error.message:"Shared save failed"}. Canonical state was restored; retry after connectivity recovers.`,pendingOffline:false}));
      }finally{committingRef.current=false;}
    },300);
    return()=>{if(saveTimer.current)clearTimeout(saveTimer.current)};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[state,scope,storageKey]);

  useEffect(()=>{
    let active=true;
    const refresh=async()=>{
      if(!active||document.visibilityState!=="visible"||!hydratedRef.current||dirtyRef.current||committingRef.current||!pollGateRef.current.tryStart())return;
      const mutation=mutationRef.current;
      const degraded=()=>setSync(s=>s.status==="SAVING"?s:{...s,status:"OFFLINE",message:"Provider unavailable; showing last-known shared state. Freshness is not confirmed.",pendingOffline:false});
      try{
        const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
        if(!active||mutation!==mutationRef.current)return;
        if(!response.ok){if(isProviderFailureStatus(response.status)){pollGateRef.current.providerFailed();degraded();}return;}
        const remote=await response.json() as Envelope<T>;
        if(!active||mutation!==mutationRef.current||dirtyRef.current||committingRef.current)return;
        if(remote.state===null||remote.revision<revisionRef.current)return;
        const normalized=optionsRef.current.normalize(remote.state);
        const merged=optionsRef.current.mergeRemote&&optionsRef.current.mergeLocalOnHydrate
          ?optionsRef.current.mergeRemote(remote.state,stateRef.current)
          :normalized;
        const json=JSON.stringify(prepare(merged));
        revisionRef.current=remote.revision;
        lastRemoteRef.current=json;
        canonicalRef.current=merged;stateRef.current=merged;
        setState(merged);
        persistLocal(merged);
        setSync({status:"SYNCED",revision:remote.revision,updatedBy:remote.updatedBy||undefined,updatedAt:remote.updatedAt||undefined,pendingOffline:false});
        pollGateRef.current.succeeded();
      }catch{
        if(!active||mutation!==mutationRef.current)return;
        pollGateRef.current.providerFailed();
        degraded();
      }finally{
        pollGateRef.current.finished();
      }
    };
    const onVisible=()=>{if(document.visibilityState==="visible")void refresh();};
    const onFocus=()=>{void refresh();};
    const timer=window.setInterval(()=>{void refresh()},ACTIVE_POLL_MS);
    document.addEventListener("visibilitychange",onVisible);
    window.addEventListener("focus",onFocus);
    return()=>{
      active=false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange",onVisible);
      window.removeEventListener("focus",onFocus);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope]);

  const acceptCanonical=(envelope:Envelope<T>)=>{
    if(committingRef.current||dirtyRef.current)throw new Error("Another local change is pending. Refresh to retrieve the saved verification.");
    if(envelope.revision<revisionRef.current)throw new Error("Canonical response is older than last known state.");
    mutationRef.current+=1;
    const accepted=optionsRef.current.mergeRemote?optionsRef.current.mergeRemote(envelope.state,stateRef.current):acceptedState(envelope,stateRef.current);
    revisionRef.current=envelope.revision;lastRemoteRef.current=JSON.stringify(prepare(accepted));
    canonicalRef.current=accepted;stateRef.current=accepted;setState(accepted);persistLocal(accepted);clearPending();
    setSync({status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined});
  };
  return{state,setState:setLocalState,sync,commit,acceptCanonical};
}
