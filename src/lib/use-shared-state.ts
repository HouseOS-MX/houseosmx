"use client";
import {Dispatch,SetStateAction,useCallback,useEffect,useRef,useState} from "react";

export type SharedSyncState={status:"LOADING"|"SYNCED"|"SAVING"|"CONFLICT"|"OFFLINE";revision:number;updatedBy?:string;updatedAt?:string;message?:string;pendingOffline?:boolean};
type Envelope<T>={scope:string;revision:number;state:T|null;updatedAt:string|null;updatedBy:string|null};
type Options<T>={normalize:(value:unknown)=>T;prepareRemote?:(value:T,previous?:T)=>unknown;mergeRemote?:(remote:unknown,current:T)=>T;};
type SharedStateResult<T>={state:T;setState:Dispatch<SetStateAction<T>>;sync:SharedSyncState;acceptCanonical:(envelope:Envelope<T>)=>void;commit:(updater:(current:T)=>T)=>Promise<T>;};

const ACTIVE_POLL_MS=10_000;

export function useSharedState<T>(scope:string,seed:T,storageKey:string,options:Options<T>):SharedStateResult<T>{
  const [state,setState]=useState<T>(seed);
  const [sync,setSync]=useState<SharedSyncState>({status:"LOADING",revision:0});
  const stateRef=useRef(state);
  const revisionRef=useRef(0);
  const hydratedRef=useRef(false);
  const dirtyRef=useRef(false);
  const committingRef=useRef(false);
  const pollingRef=useRef(false);
  const lastRemoteRef=useRef("");
  const saveTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const pendingKey=`${storageKey}:pending:${scope}`;
  const prepare=(value:T,previous?:T)=>options.prepareRemote?options.prepareRemote(value,previous):value;
  const acceptedState=(envelope:Envelope<T>,fallback:T)=>envelope.state!==null&&envelope.state!==undefined?options.normalize(envelope.state):fallback;

  useEffect(()=>{stateRef.current=state},[state]);

  const persistLocal=(value:T)=>{try{window.localStorage.setItem(storageKey,JSON.stringify(value));}catch{}};
  const queuePending=(value:T)=>{persistLocal(value);try{window.localStorage.setItem(pendingKey,JSON.stringify(value));}catch{}};
  const clearPending=()=>{try{window.localStorage.removeItem(pendingKey);}catch{}};
  const readPending=()=>{try{const raw=window.localStorage.getItem(pendingKey);return raw?options.normalize(JSON.parse(raw)):null;}catch{return null;}};

  useEffect(()=>{
    let cancelled=false;
    hydratedRef.current=false;
    (async()=>{
      let local=seed;
      try{const raw=window.localStorage.getItem(storageKey);if(raw)local=options.normalize(JSON.parse(raw));}catch{}
      const pending=readPending();
      if(pending)local=pending;
      try{
        const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
        if(!response.ok)throw new Error(`Shared state unavailable (${response.status})`);
        const envelope=await response.json() as Envelope<T>;
        if(envelope.state!==null){
          const remote=options.normalize(envelope.state);
          const resolved=pending?(options.mergeRemote?options.mergeRemote(envelope.state,local):local):(options.mergeRemote?options.mergeRemote(envelope.state,local):remote);
          if(cancelled)return;
          stateRef.current=resolved;
          setState(resolved);
          revisionRef.current=envelope.revision;
          lastRemoteRef.current=JSON.stringify(prepare(remote));
          setSync({status:pending?"OFFLINE":"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined,pendingOffline:Boolean(pending),message:pending?"Local changes are queued for replay.":undefined});
        }else{
          const prepared=prepare(local);
          const init=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision:0})});
          if(!init.ok)throw new Error(`Could not initialize shared state (${init.status})`);
          const created=await init.json() as Envelope<T>;
          if(cancelled)return;
          const accepted=acceptedState(created,local);
          stateRef.current=accepted;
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
        setSync({status:"OFFLINE",revision:0,message:error instanceof Error?error.message:"Shared state unavailable",pendingOffline:Boolean(pending)});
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
    if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}
    const before=stateRef.current;
    const optimistic=updater(before);
    stateRef.current=optimistic;
    setState(optimistic);
    queuePending(optimistic);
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
        if(!conflict.current||conflict.current.state===null||conflict.current.state===undefined)throw new Error("Shared state changed on another device. Changes remain queued.");
        const base=options.normalize(conflict.current.state);
        result=await save(base,conflict.current.revision);
      }
      if(!result.response.ok){
        const body=await result.response.json().catch(()=>null) as {error?:string}|null;
        throw new Error(body?.error||`Save failed (${result.response.status})`);
      }
      const saved=await result.response.json() as Envelope<T>;
      const accepted=acceptedState(saved,result.next);
      const acceptedJson=JSON.stringify(prepare(accepted));
      revisionRef.current=saved.revision;
      lastRemoteRef.current=acceptedJson;
      dirtyRef.current=false;
      stateRef.current=accepted;
      setState(accepted);
      persistLocal(accepted);
      clearPending();
      setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false});
      return accepted;
    }catch(error){
      dirtyRef.current=false;
      queuePending(stateRef.current);
      setSync(s=>({...s,status:"OFFLINE",message:error instanceof Error?error.message:"Shared save failed",pendingOffline:true}));
      return stateRef.current;
    }finally{
      committingRef.current=false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,storageKey]);

  useEffect(()=>{
    if(!hydratedRef.current||committingRef.current)return;
    persistLocal(state);
    const prepared=prepare(state);
    const json=JSON.stringify(prepared);
    if(json===lastRemoteRef.current)return;
    queuePending(state);
    dirtyRef.current=true;
    setSync(s=>({...s,status:s.status==="OFFLINE"?"OFFLINE":"SAVING",pendingOffline:true}));
    if(saveTimer.current)clearTimeout(saveTimer.current);
    saveTimer.current=setTimeout(async()=>{
      try{
        let response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision:revisionRef.current})});
        if(response.status===409){
          const body=await response.json() as {current?:Envelope<T>};
          if(options.mergeRemote&&body.current?.state!==null&&body.current?.state!==undefined){
            const merged=options.mergeRemote(body.current.state,stateRef.current);
            const mergedPrepared=prepare(merged);
            response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:mergedPrepared,expectedRevision:body.current.revision})});
            if(response.ok){
              const saved=await response.json() as Envelope<T>;
              const accepted=acceptedState(saved,merged);
              const acceptedJson=JSON.stringify(prepare(accepted));
              revisionRef.current=saved.revision;
              lastRemoteRef.current=acceptedJson;
              dirtyRef.current=false;
              stateRef.current=accepted;
              setState(accepted);
              persistLocal(accepted);
              clearPending();
              setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false});
              return;
            }
          }
          dirtyRef.current=false;
          setSync({status:"CONFLICT",revision:body.current?.revision??revisionRef.current,updatedBy:body.current?.updatedBy||undefined,updatedAt:body.current?.updatedAt||undefined,message:"Another device changed this state. Local changes remain queued.",pendingOffline:true});
          return;
        }
        if(!response.ok)throw new Error(`Save failed (${response.status})`);
        const saved=await response.json() as Envelope<T>;
        const accepted=acceptedState(saved,stateRef.current);
        const acceptedJson=JSON.stringify(prepare(accepted));
        revisionRef.current=saved.revision;
        lastRemoteRef.current=acceptedJson;
        dirtyRef.current=false;
        stateRef.current=accepted;
        setState(accepted);
        persistLocal(accepted);
        clearPending();
        setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false});
      }catch(error){
        dirtyRef.current=false;
        queuePending(stateRef.current);
        setSync(s=>({...s,status:"OFFLINE",message:error instanceof Error?error.message:"Shared save failed",pendingOffline:true}));
      }
    },300);
    return()=>{if(saveTimer.current)clearTimeout(saveTimer.current)};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[state,scope,storageKey]);

  useEffect(()=>{
    let active=true;
    const refresh=async()=>{
      if(!active||document.visibilityState!=="visible"||!hydratedRef.current||dirtyRef.current||committingRef.current||pollingRef.current)return;
      pollingRef.current=true;
      try{
        const pending=readPending();
        const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
        if(!response.ok)return;
        const remote=await response.json() as Envelope<T>;
        if(pending){
          const merged=options.mergeRemote&&remote.state!==null?options.mergeRemote(remote.state,pending):pending;
          const prepared=prepare(merged);
          const write=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:prepared,expectedRevision:remote.revision})});
          if(write.ok){
            const saved=await write.json() as Envelope<T>;
            const accepted=acceptedState(saved,merged);
            const acceptedJson=JSON.stringify(prepare(accepted));
            revisionRef.current=saved.revision;
            lastRemoteRef.current=acceptedJson;
            stateRef.current=accepted;
            setState(accepted);
            persistLocal(accepted);
            clearPending();
            setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false});
          }else if(write.status===409){
            setSync(s=>({...s,status:"CONFLICT",message:"Queued offline changes conflict with a newer server revision.",pendingOffline:true}));
          }
          return;
        }
        if(remote.state===null||remote.revision<=revisionRef.current)return;
        const merged=options.mergeRemote?options.mergeRemote(remote.state,stateRef.current):options.normalize(remote.state);
        const json=JSON.stringify(prepare(merged));
        revisionRef.current=remote.revision;
        lastRemoteRef.current=json;
        stateRef.current=merged;
        setState(merged);
        persistLocal(merged);
        setSync({status:"SYNCED",revision:remote.revision,updatedBy:remote.updatedBy||undefined,updatedAt:remote.updatedAt||undefined,pendingOffline:false});
      }catch{
        setSync(s=>s.status==="SAVING"?s:{...s,status:"OFFLINE",message:"Connection unavailable; local state is preserved.",pendingOffline:Boolean(readPending())});
      }finally{
        pollingRef.current=false;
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
    const accepted=options.mergeRemote?options.mergeRemote(envelope.state,stateRef.current):acceptedState(envelope,stateRef.current);
    revisionRef.current=envelope.revision;lastRemoteRef.current=JSON.stringify(prepare(accepted));
    stateRef.current=accepted;setState(accepted);persistLocal(accepted);clearPending();
    setSync({status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined});
  };
  return{state,setState,sync,commit,acceptCanonical};
}
