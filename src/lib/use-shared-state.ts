"use client";
import {useDeferInitialDashboardRead,useFrontDeskStartup} from '@/lib/front-desk-startup';
import {Dispatch,SetStateAction,useCallback,useEffect,useRef,useState} from "react";
import {isProviderFailureStatus,ProviderPollGate} from "@/lib/provider-polling";
import {requestOverviewSource} from "@/lib/use-overview-source";
import {subscribeHousekeepingChanges,type SharedChange} from './housekeeping-notifications';
import {ClientSecurityChangedError,getClientSecuritySnapshot,isAuthorizationFailure,isClientSecurityCurrent,retireLegacyClientCache,scopedClientCacheKey} from '@/lib/client-security-context';
import {toolsWriteBody,ToolsWriteSizeError} from '@/domain/tools-write';
import {houseWriteBody,HouseWriteSizeError} from '@/domain/house-write';
import {HOUSE_STALE_SAVE_HEADER,HOUSE_STALE_SAVE_CAPABILITY,houseStaleMetadata,type HouseStaleMetadata} from '@/domain/house-stale-save';
import type {ActivityRecurrenceCommand,RecurrenceReceipt} from '@/domain/activity-recurrence-command';

export type SharedSyncState={status:"LOADING"|"SYNCED"|"SAVING"|"CONFLICT"|"OFFLINE"|"RESTRICTED";revision:number;updatedBy?:string;updatedAt?:string;message?:string;pendingOffline?:boolean};
type Envelope<T>={scope:string;revision:number;state:T|null;updatedAt:string|null;updatedBy:string|null};
type Metadata={scope:string;revision:number;updatedAt:string|null;updatedBy:string|null};
type Options<T>={normalize:(value:unknown)=>T;prepareRemote?:(value:T,previous?:T)=>unknown;mergeRemote?:(remote:unknown,current:T)=>T;mergeLocalOnHydrate?:boolean;readOnlyMissingHousekeeping?:boolean;};
export type PreparedSharedWrite={body:string;expectedRevision:number};
export type SharedCommitOptions={optimistic?:boolean;conflictRecovery?:'DEFER_AUTOMATIC';recurrence?:ActivityRecurrenceCommand;onRecurrenceSaved?:(receipt:RecurrenceReceipt)=>void;onWritePrepared?:(command:PreparedSharedWrite)=>void};
type SharedStateResult<T>={state:T;setState:Dispatch<SetStateAction<T>>;sync:SharedSyncState;acceptCanonical:(envelope:Envelope<T>)=>void;commit:(updater:(current:T)=>T,options?:SharedCommitOptions)=>Promise<T>;};

export class RejectedSharedWrite extends Error {constructor(message:string,readonly uncertain=false,readonly houseMetadata?:HouseStaleMetadata){super(message);}}
class SharedReadError extends Error{constructor(message:string,readonly status:number){super(message)}}
async function rejectedWrite(response:Response,expectedRevision?:number){const body=await response.json().catch(()=>null);return new RejectedSharedWrite(body?.error||`Save rejected (${response.status})`,false,expectedRevision===undefined?undefined:houseStaleMetadata(body,expectedRevision)??undefined);}
async function sharedRead<T>(scope:string){
 // This is a read-only display projection. Rejections, actions and canonical
 // save before-images continue to use the complete version on the server.
 const view=scope==='house'&&typeof window!=='undefined'&&['/app','/operations/overview'].includes(window.location?.pathname)?'?view=dashboard':'';
 return requestOverviewSource<Envelope<T>>(`shared:${scope}${view}`,async()=>{const response=await fetch(`/api/shared/${scope}${view}`,{cache:"no-store"});if(!response.ok)throw new SharedReadError(`Shared state unavailable (${response.status})`,response.status);return response.json() as Promise<Envelope<T>>})}
async function sharedMetadata(scope:string){return requestOverviewSource<Metadata>(`shared-metadata:${scope}`,async()=>{const response=await fetch(`/api/shared/${scope}?metadata=1`,{cache:"no-store"});if(!response.ok)throw new SharedReadError(`Shared state metadata unavailable (${response.status})`,response.status);return response.json() as Promise<Metadata>})}

const ACTIVE_POLL_MS=10_000;
const boundedScope=(scope:string)=>scope==='tools'||scope==='house';
const scopeLabel=(scope:string)=>scope==='house'?'House':'Tools';
const writeHeaders=(scope:string)=>({'content-type':'application/json',...(scope==='house'?{[HOUSE_STALE_SAVE_HEADER]:HOUSE_STALE_SAVE_CAPABILITY,...(typeof window!=='undefined'&&['/app','/operations/overview'].includes(window.location?.pathname)?{'x-house-audit-view':'dashboard'}:{})}:{})});
const writeBody=(scope:string,before:unknown,next:unknown,revision:number)=>scope==='tools'?toolsWriteBody(before,next,revision):scope==='house'?houseWriteBody(before,next,revision):JSON.stringify({state:next,expectedRevision:revision});

export function useSharedState<T>(scope:string,seed:T,storageKey:string,options:Options<T>):SharedStateResult<T>{
  const legacyStorageKey=storageKey;storageKey=scopedClientCacheKey(storageKey);
  const authority=getClientSecuritySnapshot();
  // A verification outage invalidates in-flight reads, not the same subject's
  // retained draft. Revocation, entitlement changes and sign-out change the
  // immutable scope/reset version and still clear it. Never accept the old read.
  const readAccessChanged=(error:unknown)=>{
    const current=getClientSecuritySnapshot();
    const sameRetainedScope=authority.identity!==null&&current.identity===authority.identity&&current.resetVersion===authority.resetVersion&&(current.phase==='VERIFIED'||current.phase==='PAUSED'&&current.reason==='verification unavailable');
    return isAuthorizationFailure(error)||error instanceof ClientSecurityChangedError&&!sameRetainedScope||current.phase==='SIGNED_OUT';
  };
  const [state,setState]=useState<T>(seed);
  const [sync,setSync]=useState<SharedSyncState>({status:"LOADING",revision:0});
  const stateRef=useRef(state);
  const canonicalRef=useRef(seed);
  const optionsRef=useRef(options);optionsRef.current=options;
  const revisionRef=useRef(0);
  const {priority}=useFrontDeskStartup();
  const deferHydration=useDeferInitialDashboardRead(scope==='tools'||(scope==='house'&&priority==='condition'));
  const hydratedRef=useRef(false);
  const missingReadNeedsProof=useRef(false);
  const missingReadRevisionFloor=useRef(0);
  const dirtyRef=useRef(false);
  const committingRef=useRef(false);
  const mutationRef=useRef(0);
  const pollGateRef=useRef(new ProviderPollGate());
  const lastRemoteRef=useRef("");
  const saveTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  // Only the derived automatic roster writer may defer its conflict readback.
  // Keep the old snapshot/clock visibly unconfirmed, never adopt metadata as
  // full state and never move its rejected download into the next poll.
  const deferredHouseRevision=useRef<number|null>(null);
  const pendingKey=`${storageKey}:pending:${scope}`;
  const prepare=(value:T,previous?:T)=>optionsRef.current.prepareRemote?optionsRef.current.prepareRemote(value,previous):value;
  const acceptedState=(envelope:Envelope<T>,fallback:T)=>envelope.state!==null&&envelope.state!==undefined?optionsRef.current.normalize(envelope.state):fallback;
  const setLocalState:Dispatch<SetStateAction<T>>=useCallback(updater=>{
    if(committingRef.current)throw new Error("A shared-state update is already saving. Try again in a moment.");
    const next=typeof updater==="function"?(updater as (value:T)=>T)(stateRef.current):updater;
    mutationRef.current+=1;stateRef.current=next;setState(next);
  },[]);

  useEffect(()=>{stateRef.current=state},[state]);

  const persistLocal=(value:T)=>{if(!isClientSecurityCurrent(authority)||['PAUSED','SIGNED_OUT'].includes(getClientSecuritySnapshot().phase))return;try{window.localStorage.setItem(storageKey,JSON.stringify(value));}catch{}};
  const clearPending=()=>{try{window.localStorage.removeItem(pendingKey);}catch{}};
  const readPending=()=>{try{const raw=window.localStorage.getItem(pendingKey);return raw?optionsRef.current.normalize(JSON.parse(raw)):null;}catch{return null;}};

  // Absence of today's command-state document is not a request to create it.
  // This opt-in never establishes physical readiness or any write authority.
  const readOnlyWorkState=(envelope:Envelope<T>,retained:T,pending:T|null,security:ReturnType<typeof getClientSecuritySnapshot>)=>{
    if(!/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(scope)||security.phase!=='VERIFIED'||!isClientSecurityCurrent(security))throw new ClientSecurityChangedError();
    if(!envelope||envelope.scope!==scope||!Number.isSafeInteger(envelope.revision)||envelope.revision<0||!Object.prototype.hasOwnProperty.call(envelope,'state'))throw Error('Current Housekeeping work could not be established. No initialization was attempted.');
    if(envelope.state!==null){
      if(!envelope.state||typeof envelope.state!=='object'||Array.isArray(envelope.state)||envelope.revision<1||typeof envelope.updatedAt!=='string'||!Number.isFinite(Date.parse(envelope.updatedAt))||typeof envelope.updatedBy!=='string')throw Error('Current Housekeeping work proof is incomplete.');
      return envelope.state;
    }
    const empty=(value:unknown)=>Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===0);
    if(envelope.revision!==0||envelope.updatedAt!==null||envelope.updatedBy!==null||revisionRef.current!==0||!empty(seed)||!empty(retained)||pending!==null&&!empty(pending))throw Error('Missing Housekeeping work is unconfirmed. Retained work was not replaced or initialized.');
    return optionsRef.current.normalize({});
  };

  // A resolved HTTP rejection is not an offline edit. Discard that attempt,
  // restore authoritative state, and leave its failure visible without replaying it.
  const recoverRejectedWrite=async(error:RejectedSharedWrite)=>{
    clearPending();
    const outcome=scope==='house'&&error.uncertain?'Save outcome is unconfirmed: ':'Changes were not saved: ';
    let accepted=canonicalRef.current;
    let next:SharedSyncState={status:"OFFLINE",revision:revisionRef.current,pendingOffline:false,message:outcome+error.message+". Canonical refresh is unavailable; reload before editing."};
    try{
      const envelope=await sharedRead<T>(scope);
      if(envelope.state===null||envelope.revision<revisionRef.current)throw new Error("Canonical state missing or older than last known state");
      accepted=acceptedState(envelope,accepted);revisionRef.current=envelope.revision;
      next={status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined,pendingOffline:false,message:outcome+error.message+". Showing saved shared state; "+(scope==='house'&&error.uncertain?'compare before retrying.':'review and try again.')};
    }catch(readError){
      if(readAccessChanged(readError)){accepted=seed;next={status:'RESTRICTED',revision:0,pendingOffline:false,message:'Access denied. Retained shared data was cleared; the change was not saved.'};}
    }
    canonicalRef.current=accepted;stateRef.current=accepted;lastRemoteRef.current=JSON.stringify(prepare(accepted));
    dirtyRef.current=false;setState(accepted);persistLocal(accepted);clearPending();setSync(next);
    return accepted;
  };

  useEffect(()=>{
    let cancelled=false;
    if(deferHydration)return;
    const readOnlyMissingAtStart=optionsRef.current.readOnlyMissingHousekeeping===true;
    hydratedRef.current=false;
    missingReadNeedsProof.current=optionsRef.current.readOnlyMissingHousekeeping===true;
    if(optionsRef.current.readOnlyMissingHousekeeping){
      missingReadRevisionFloor.current=0;revisionRef.current=0;canonicalRef.current=seed;
      stateRef.current=seed;dirtyRef.current=false;setState(seed);setSync({status:'LOADING',revision:0});
    }
    (async()=>{
      retireLegacyClientCache(legacyStorageKey,scope);
      let local=seed;
      try{const raw=window.localStorage.getItem(storageKey);if(raw)local=optionsRef.current.normalize(JSON.parse(raw));}catch{}
      const pending=readPending();
      if(pending&&!optionsRef.current.readOnlyMissingHousekeeping)clearPending();
      try{
        let envelope=await sharedRead<T>(scope);
        if(cancelled&&(readOnlyMissingAtStart||optionsRef.current.readOnlyMissingHousekeeping))return;
        if(optionsRef.current.readOnlyMissingHousekeeping){
          const confirmed=readOnlyWorkState(envelope,local,pending,authority);
          envelope={...envelope,state:confirmed};
        }
        if(envelope.state!==null){
          const remote=optionsRef.current.normalize(envelope.state);
          canonicalRef.current=remote;
          const resolved=optionsRef.current.mergeRemote&&optionsRef.current.mergeLocalOnHydrate?optionsRef.current.mergeRemote(envelope.state,local):remote;
          if(cancelled)return;
          stateRef.current=resolved;
          setState(resolved);
          revisionRef.current=envelope.revision;
          deferredHouseRevision.current=null;
          lastRemoteRef.current=JSON.stringify(prepare(remote));
          missingReadNeedsProof.current=false;
          missingReadRevisionFloor.current=envelope.revision;
          if(optionsRef.current.readOnlyMissingHousekeeping)clearPending();
          setSync({status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined,pendingOffline:false,message:pending?"A previous unsaved local change was discarded after canonical state recovered.":undefined});
        }else{
          const prepared=prepare(local);
          const init=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:writeHeaders(scope),body:writeBody(scope,{},prepared,0)});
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
        if(readAccessChanged(error)){
          clearPending();try{window.localStorage.removeItem(storageKey)}catch{}
          stateRef.current=seed;canonicalRef.current=seed;lastRemoteRef.current=JSON.stringify(prepare(seed));dirtyRef.current=false;setState(seed);
          setSync({status:'RESTRICTED',revision:0,pendingOffline:false,message:'Access denied. Retained shared data was cleared.'});return;
        }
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
  },[scope,storageKey,deferHydration]);

  const commit=useCallback(async(updater:(current:T)=>T,options:SharedCommitOptions={})=>{
    // Reverification of this exact subject may advance the read generation.
    // Capture this deliberate save now; never adopt another identity/reset.
    const writeAuthority=getClientSecuritySnapshot();
    if(writeAuthority.identity!==authority.identity||writeAuthority.resetVersion!==authority.resetVersion||writeAuthority.phase==='PAUSED'||writeAuthority.phase==='SIGNED_OUT')throw new ClientSecurityChangedError();
    if(!hydratedRef.current)throw new Error("Shared state is still loading. Try again in a moment.");
    if(deferredHouseRevision.current!==null)throw new RejectedSharedWrite('House changed. Reload saved House before editing; the automatic roster update was not saved.');
    if(committingRef.current)throw new Error("A shared-state update is already saving. Try again in a moment.");
    if(options.recurrence&&dirtyRef.current)throw Error('Another local change is pending. Save or refresh it before changing recurrence.');
    const before=stateRef.current;
    const optimistic=updater(before);
    if(options.recurrence&&(scope!=='tools'||optimistic!==before))throw Error('A recurrence command cannot include other shared-state changes.');
    committingRef.current=true;
    mutationRef.current+=1;
    if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}
    if(options.optimistic!==false){stateRef.current=optimistic;setState(optimistic);}
    dirtyRef.current=true;
    setSync(s=>({...s,status:"SAVING",message:undefined,pendingOffline:true}));
    try{
      const body=options.recurrence?JSON.stringify({recurrence:options.recurrence,expectedRevision:revisionRef.current}):writeBody(scope,prepare(canonicalRef.current),prepare(optimistic,before),revisionRef.current);
      options.onWritePrepared?.({body,expectedRevision:revisionRef.current});
      const result={response:await fetch(`/api/shared/${scope}`,{method:options.recurrence?'PATCH':'PUT',headers:writeHeaders(scope),body}),next:optimistic};
      if(result.response.status===409){
        const conflict=await rejectedWrite(result.response,scope==='house'?revisionRef.current:undefined);
        throw new RejectedSharedWrite(`${conflict.message}. Review the current state and retry explicitly.`,!conflict.houseMetadata,conflict.houseMetadata);
      }
      if(!result.response.ok){
        if(boundedScope(scope)&&result.response.status>=500)throw Error(`${scopeLabel(scope)} save is unconfirmed. Refresh saved shared state before retrying.`);
        throw await rejectedWrite(result.response);
      }
      const saved=await result.response.json() as Envelope<T>&{recurrenceResult?:RecurrenceReceipt;auditWarning?:string};
      if(boundedScope(scope)){
        if(!isClientSecurityCurrent(writeAuthority))throw new ClientSecurityChangedError();
        if(!saved.state||saved.scope!==scope||!Number.isSafeInteger(saved.revision))throw Error(`${scopeLabel(scope)} save is unconfirmed: canonical readback is incomplete. Refresh before retrying.`);
      }
      if(options.recurrence){
        const receipt=saved.recurrenceResult;
        if(!saved.state||saved.scope!==scope||!Number.isSafeInteger(saved.revision)||!receipt||![receipt.created,receipt.updated,receipt.archived].every(value=>Number.isSafeInteger(value)&&value>=0))throw Error('Save unconfirmed: canonical recurrence receipt is incomplete. Refresh before retrying.');
      }
      if(saved.revision<revisionRef.current)throw new RejectedSharedWrite("Canonical response is older than last known state.");
      const accepted=acceptedState(saved,result.next);
      const acceptedJson=JSON.stringify(prepare(accepted));
      revisionRef.current=saved.revision;
      lastRemoteRef.current=acceptedJson;
      dirtyRef.current=false;
      canonicalRef.current=accepted;stateRef.current=accepted;
      setState(accepted);
      persistLocal(accepted);
      clearPending();
      setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false,...(boundedScope(scope)&&saved.auditWarning?{message:`Saved, but audit recording needs review: ${saved.auditWarning}. Do not repeat the save.`}:{})});
      if(options.recurrence&&saved.recurrenceResult)options.onRecurrenceSaved?.({...saved.recurrenceResult,...(saved.auditWarning?{auditWarning:saved.auditWarning}:{})});
      return accepted;
    }catch(error){
      if(boundedScope(scope)&&!isClientSecurityCurrent(writeAuthority)){
        dirtyRef.current=false;clearPending();canonicalRef.current=seed;stateRef.current=seed;lastRemoteRef.current=JSON.stringify(prepare(seed));setState(seed);
        setSync({status:'RESTRICTED',revision:0,pendingOffline:false,message:'Access changed. Reopen saved shared state; do not repeat the save.'});
        throw error;
      }
      if(error instanceof ToolsWriteSizeError||error instanceof HouseWriteSizeError){await recoverRejectedWrite(new RejectedSharedWrite(error.message));throw error;}
      if(error instanceof RejectedSharedWrite){
        if(scope==='house'&&options.conflictRecovery==='DEFER_AUTOMATIC'&&error.houseMetadata){
          deferredHouseRevision.current=error.houseMetadata.revision;
          const accepted=canonicalRef.current;
          dirtyRef.current=false;clearPending();stateRef.current=accepted;
          lastRemoteRef.current=JSON.stringify(prepare(accepted));setState(accepted);
          setSync(s=>({...s,status:'CONFLICT',pendingOffline:false,message:'Changes were not saved: automatic roster synchronization paused because House changed. Showing last-confirmed House; reload saved House before editing. The published Schedule remains available.'}));
        }else await recoverRejectedWrite(error);
        throw error;
      }
      dirtyRef.current=false;
      clearPending();const accepted=canonicalRef.current;lastRemoteRef.current=JSON.stringify(prepare(accepted));stateRef.current=accepted;setState(accepted);persistLocal(accepted);
      setSync(s=>({...s,status:"OFFLINE",message:boundedScope(scope)?`${scopeLabel(scope)} save is unconfirmed. Refresh saved shared state before retrying; no automatic retry was made.`:`Changes were not saved: ${error instanceof Error?error.message:"Shared save failed"}. Canonical state was restored; retry the action after connectivity recovers.`,pendingOffline:false}));
      throw error;
    }finally{
      committingRef.current=false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,storageKey]);

  useEffect(()=>{
    if(!hydratedRef.current||committingRef.current||deferredHouseRevision.current!==null)return;
    const prepared=prepare(state);
    const json=JSON.stringify(prepared);
    if(json===lastRemoteRef.current){persistLocal(state);return;}
    dirtyRef.current=true;
    setSync(s=>({...s,status:s.status==="OFFLINE"?"OFFLINE":"SAVING",pendingOffline:true}));
    if(saveTimer.current)clearTimeout(saveTimer.current);
    saveTimer.current=setTimeout(async()=>{
      committingRef.current=true;
      try{
        const response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:writeHeaders(scope),body:writeBody(scope,prepare(canonicalRef.current),prepared,revisionRef.current)});
        if(response.status===409){const conflict=await rejectedWrite(response);throw new RejectedSharedWrite(`${conflict.message}. Review the current state and retry explicitly.`,true);}
        if(boundedScope(scope)&&response.status>=500)throw Error(`${scopeLabel(scope)} save is unconfirmed. Refresh before retrying.`);
        if(!response.ok)throw await rejectedWrite(response);
        const saved=await response.json() as Envelope<T>&{auditWarning?:string};
        if(boundedScope(scope)&&(!isClientSecurityCurrent(authority)||!saved.state||saved.scope!==scope||!Number.isSafeInteger(saved.revision)||saved.revision<revisionRef.current))throw Error(`${scopeLabel(scope)} save is unconfirmed. Access or canonical readback changed.`);
        const accepted=acceptedState(saved,stateRef.current);
        const acceptedJson=JSON.stringify(prepare(accepted));
        revisionRef.current=saved.revision;
        lastRemoteRef.current=acceptedJson;
        dirtyRef.current=false;
        canonicalRef.current=accepted;stateRef.current=accepted;
        setState(accepted);
        persistLocal(accepted);
        clearPending();
        setSync({status:"SYNCED",revision:saved.revision,updatedBy:saved.updatedBy||undefined,updatedAt:saved.updatedAt||undefined,pendingOffline:false,...(boundedScope(scope)&&saved.auditWarning?{message:`Saved, but audit recording needs review: ${saved.auditWarning}. Do not repeat the save.`}:{})});
      }catch(error){
        if(boundedScope(scope)&&!isClientSecurityCurrent(authority)){dirtyRef.current=false;clearPending();canonicalRef.current=seed;stateRef.current=seed;lastRemoteRef.current=JSON.stringify(prepare(seed));setState(seed);setSync({status:'RESTRICTED',revision:0,pendingOffline:false,message:'Access changed. Reopen saved shared state; do not repeat the save.'});return;}
        if(error instanceof ToolsWriteSizeError||error instanceof HouseWriteSizeError){await recoverRejectedWrite(new RejectedSharedWrite(error.message));return;}
        if(error instanceof RejectedSharedWrite){await recoverRejectedWrite(error);return;}
        dirtyRef.current=false;
        clearPending();const accepted=canonicalRef.current;lastRemoteRef.current=JSON.stringify(prepare(accepted));stateRef.current=accepted;setState(accepted);persistLocal(accepted);
        setSync(s=>({...s,status:"OFFLINE",message:boundedScope(scope)?`${scopeLabel(scope)} save is unconfirmed. Refresh saved shared state before retrying; no automatic retry was made.`:`Changes were not saved: ${error instanceof Error?error.message:"Shared save failed"}. Canonical state was restored; retry after connectivity recovers.`,pendingOffline:false}));
      }finally{committingRef.current=false;}
    },300);
    return()=>{if(saveTimer.current)clearTimeout(saveTimer.current)};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[state,scope,storageKey]);

  useEffect(()=>{
    let active=true;
    let notificationLive=true;
    const queued:{current:SharedChange|undefined}={current:undefined};
    const refresh=async(change?:SharedChange)=>{
      if(change)queued.current=change;
      if(!active||document.visibilityState!=="visible"||!hydratedRef.current||dirtyRef.current||committingRef.current||deferredHouseRevision.current!==null||!pollGateRef.current.tryStart())return;
      const notice=queued.current;queued.current=undefined;
      const mutation=mutationRef.current;
      const readAuthority=getClientSecuritySnapshot();
      const degraded=()=>setSync(s=>s.status==="SAVING"?s:{...s,status:"OFFLINE",message:"Provider unavailable; showing last-known shared state. Freshness is not confirmed.",pendingOffline:false});
      try{
        const reset=notice?.fromRevision===null&&notice.revision!==revisionRef.current;
        const metadata=notice&&notice.revision>0?{scope,revision:notice.revision,updatedAt:null,updatedBy:null}:await sharedMetadata(scope);
        if(!active||mutation!==mutationRef.current||dirtyRef.current||committingRef.current)return;
        if(optionsRef.current.readOnlyMissingHousekeeping&&(!isClientSecurityCurrent(readAuthority)||readAuthority.phase!=='VERIFIED'||readAuthority.identity!==authority.identity||readAuthority.resetVersion!==authority.resetVersion||metadata.scope!==scope||!Number.isSafeInteger(metadata.revision)||metadata.revision<0||metadata.revision===0&&(metadata.updatedAt!==null||metadata.updatedBy!==null))){missingReadNeedsProof.current=true;degraded();return;}
        if(optionsRef.current.readOnlyMissingHousekeeping){
          if(metadata.revision<missingReadRevisionFloor.current){missingReadNeedsProof.current=true;degraded();return;}
          missingReadRevisionFloor.current=Math.max(missingReadRevisionFloor.current,metadata.revision);
        }
        if(metadata.revision<revisionRef.current){if(optionsRef.current.readOnlyMissingHousekeeping){missingReadNeedsProof.current=true;degraded();}pollGateRef.current.succeeded();return;}
        if(metadata.revision===revisionRef.current&&!reset&&!missingReadNeedsProof.current){
          setSync(current=>{const updatedAt=metadata.updatedAt||current.updatedAt,updatedBy=metadata.updatedBy||current.updatedBy;return current.status==="SYNCED"&&current.revision===metadata.revision&&current.updatedAt===updatedAt&&current.updatedBy===updatedBy?current:{status:"SYNCED",revision:metadata.revision,updatedBy,updatedAt,pendingOffline:false};});
          pollGateRef.current.succeeded();
          return;
        }
        let remote:Envelope<T>;
        if(notice?.keys?.length&&notice.fromRevision===revisionRef.current&&/^housekeeping-/.test(scope)){
          const query=new URLSearchParams({date:scope.slice(13),revision:String(notice.revision)});for(const id of notice.keys)query.append('id',id);
          const delta=await requestOverviewSource<Envelope<Record<string,unknown>>&{removedIds:string[];reset?:boolean}>(`housekeeping-delta:${scope}:${notice.revision}:${notice.keys.join(',')}`,async signal=>{
            const response=await fetch(`/api/housekeeping/work?${query}`,{cache:'no-store',signal});
            if(response.status===409)return{reset:true} as Envelope<Record<string,unknown>>&{removedIds:string[];reset:true};
            if(!response.ok)throw new SharedReadError(`Housekeeping readback unavailable (${response.status})`,response.status);
            return response.json();
          });
          if(delta.reset)remote=await sharedRead<T>(scope);
          else{
            const combined={...(stateRef.current as Record<string,unknown>),...delta.state};for(const id of delta.removedIds)delete combined[id];
            remote={...delta,state:combined as T};
          }
        }else remote=await sharedRead<T>(scope);
        if(!active||mutation!==mutationRef.current)return;
        if(!active||mutation!==mutationRef.current||dirtyRef.current||committingRef.current)return;
        if(optionsRef.current.readOnlyMissingHousekeeping){
          if(remote.revision<missingReadRevisionFloor.current){missingReadNeedsProof.current=true;degraded();return;}
          remote={...remote,state:readOnlyWorkState(remote,stateRef.current,readPending(),readAuthority)};
        }
        if(remote.state===null||remote.revision<revisionRef.current)return;
        const normalized=optionsRef.current.normalize(remote.state);
        const merged=optionsRef.current.mergeRemote&&optionsRef.current.mergeLocalOnHydrate
          ?optionsRef.current.mergeRemote(remote.state,stateRef.current)
          :normalized;
        const json=JSON.stringify(prepare(merged));
        revisionRef.current=remote.revision;
        lastRemoteRef.current=json;
        canonicalRef.current=merged;stateRef.current=merged;
        missingReadNeedsProof.current=false;
        setState(merged);
        persistLocal(merged);
        setSync({status:"SYNCED",revision:remote.revision,updatedBy:remote.updatedBy||undefined,updatedAt:remote.updatedAt||undefined,pendingOffline:false});
        pollGateRef.current.succeeded();
      }catch(error){
        if(!active||mutation!==mutationRef.current)return;
        if(readAccessChanged(error)){
          clearPending();try{window.localStorage.removeItem(storageKey)}catch{}
          canonicalRef.current=seed;stateRef.current=seed;lastRemoteRef.current=JSON.stringify(prepare(seed));setState(seed);
          setSync({status:'RESTRICTED',revision:0,pendingOffline:false,message:'Access denied. Retained shared data was cleared.'});return;
        }
        if(!(error instanceof SharedReadError)||isProviderFailureStatus(error.status)){pollGateRef.current.providerFailed();degraded();}
      }finally{
        if(active&&!notificationLive)setSync(s=>s.status==='SAVING'||s.status==='RESTRICTED'?s:{...s,status:'OFFLINE',message:'Live updates unavailable; showing last-confirmed shared state. Reconnect or refresh to confirm changes.'});
        pollGateRef.current.finished();
        const pending=queued.current as SharedChange|undefined;
        if(active&&pending&&pending.revision>revisionRef.current)queueMicrotask(()=>void refresh());
      }
    };
    const housekeeping=/^housekeeping-/.test(scope);
    const unsubscribe=subscribeHousekeepingChanges(scope,notice=>{void refresh(notice);},()=>{
      notificationLive=false;
      if(active)setSync(s=>s.status==='SAVING'||s.status==='RESTRICTED'?s:{...s,status:'OFFLINE',message:'Live updates unavailable; showing last-confirmed shared state. Reconnect or refresh to confirm changes.'});
    },()=>{notificationLive=true;});
    const onVisible=()=>{if(document.visibilityState==="visible")void refresh();};
    const onFocus=()=>{void refresh();};
    const timer=housekeeping?null:window.setInterval(()=>{void refresh()},ACTIVE_POLL_MS);
    document.addEventListener("visibilitychange",onVisible);
    window.addEventListener("focus",onFocus);
    window.addEventListener("online",onFocus);
    return()=>{
      active=false;
      unsubscribe();
      if(timer!==null)window.clearInterval(timer);
      document.removeEventListener("visibilitychange",onVisible);
      window.removeEventListener("focus",onFocus);
      window.removeEventListener("online",onFocus);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope]);

  const acceptCanonical=(envelope:Envelope<T>)=>{
    if(committingRef.current||dirtyRef.current)throw new Error("Another local change is pending. Refresh to retrieve the saved verification.");
    // This callback also accepts selected domain receipts. Their object shape
    // cannot prove a complete authorized snapshot, so a deferred automatic
    // conflict resumes only through the ordinary authorized reload/hydration.
    if(deferredHouseRevision.current!==null)throw new Error('Reload saved House before resuming; a same-tab receipt cannot confirm the complete snapshot.');
    if(envelope.revision<revisionRef.current)throw new Error("Canonical response is older than last known state.");
    mutationRef.current+=1;
    const accepted=optionsRef.current.mergeRemote?optionsRef.current.mergeRemote(envelope.state,stateRef.current):acceptedState(envelope,stateRef.current);
    revisionRef.current=envelope.revision;lastRemoteRef.current=JSON.stringify(prepare(accepted));
    canonicalRef.current=accepted;stateRef.current=accepted;setState(accepted);persistLocal(accepted);clearPending();
    setSync({status:"SYNCED",revision:envelope.revision,updatedBy:envelope.updatedBy||undefined,updatedAt:envelope.updatedAt||undefined});
  };
  return{state,setState:setLocalState,sync,commit,acceptCanonical};
}
