"use client";

import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from "react";
import {useDeferInitialDashboardRead} from './front-desk-startup';
import {applyOverviewSourceAttempt,emptyOverviewSource,type OverviewSourceAttempt,type OverviewSourceResult} from "@/domain/overview-source-result";
import {ClientSecurityChangedError,SourceAuthorizationError,getClientSecuritySnapshot,getServerSecuritySnapshot,isAuthorizationFailure,isClientSecurityCurrent,rejectCurrentAuthorization,subscribeClientSecurity} from "./client-security-context";

export const OVERVIEW_OPERATIONAL_REFRESH_MS=60_000;
export const OVERVIEW_FINANCIAL_REFRESH_MS=5*60_000;
type PendingRead={promise:Promise<unknown>;controller:AbortController;consumers:number;listeners:Set<(value:unknown)=>void>};
const pending=new Map<string,PendingRead>();
subscribeClientSecurity(()=>{for(const entry of pending.values())entry.controller.abort();pending.clear();});

/** Only reads from the same authenticated security generation may coalesce. No completed-value cache. */
export async function requestOverviewSource<T>(key:string,loader:(signal:AbortSignal,publish:(value:T)=>void)=>Promise<T>,accessScope?:string,consumer?:{signal?:AbortSignal;onProgress?:(value:T)=>void}):Promise<T>{
 const captured=getClientSecuritySnapshot();
 if(captured.phase==='PAUSED'||captured.phase==='SIGNED_OUT'||accessScope&&captured.phase==='VERIFIED'&&accessScope!==captured.identity)throw new ClientSecurityChangedError();
 if(consumer?.signal?.aborted)throw consumer.signal.reason;
 const scopedKey=JSON.stringify([captured.generation,accessScope??captured.identity,key]);
 let entry=pending.get(scopedKey);
 const listener=consumer?.onProgress?(value:unknown)=>consumer.onProgress!(value as T):undefined;
 if(!entry){
  const controller=new AbortController();entry={promise:Promise.resolve(undefined),controller,consumers:0,listeners:new Set()};
  if(listener)entry.listeners.add(listener);
  const own=entry;
  own.promise=(async()=>{try{
   const value=await loader(controller.signal,value=>{if(isClientSecurityCurrent(captured))for(const publish of own.listeners)publish(value)});
   if(!isClientSecurityCurrent(captured))throw new ClientSecurityChangedError();return value;
  }catch(error){if(!isClientSecurityCurrent(captured))throw new ClientSecurityChangedError();if(error instanceof SourceAuthorizationError||isAuthorizationFailure(error)&&Number((error as {status:number}).status)===401)rejectCurrentAuthorization(captured);throw error;}})();
  pending.set(scopedKey,own);
  const remove=()=>{if(pending.get(scopedKey)===own)pending.delete(scopedKey)};void own.promise.then(remove,remove);
 }
 const shared=entry;shared.consumers++;if(listener)shared.listeners.add(listener);
 return new Promise<T>((resolve,reject)=>{let finished=false;const cleanup=()=>{if(finished)return false;finished=true;consumer?.signal?.removeEventListener('abort',cancel);if(listener)shared.listeners.delete(listener);shared.consumers--;return true};
  const cancel=()=>{if(!cleanup())return;if(shared.consumers===0){shared.controller.abort();if(pending.get(scopedKey)===shared)pending.delete(scopedKey)}reject(consumer?.signal?.reason??new Error('Obsolete Overview read cancelled.'))};
  if(consumer?.signal?.aborted)cancel();else consumer?.signal?.addEventListener('abort',cancel,{once:true});
  shared.promise.then(value=>{if(cleanup())resolve(value as T)},error=>{if(cleanup())reject(error)});
 });
}

type Options<T>={
 key:string;url:string;retainedUrl?:string;refreshMs:number;enabled?:boolean;accessScope?:string;deferred?:boolean;primary?:boolean;
 validate?:(value:unknown)=>T;classify?:(value:T,at:string)=>OverviewSourceAttempt<T>;
 decodeResponse?:(response:Response,publish:(value:T)=>void)=>Promise<T>;mergeProgress?:(previous:T|null,incoming:T)=>T;
};
const defaultValidate=<T,>(value:unknown)=>{if(!value||typeof value!=="object"||(value as {ok?:boolean}).ok===false)throw new Error("Source response is unavailable.");return value as T};
const unavailable=<T,>(message:string)=>applyOverviewSourceAttempt(emptyOverviewSource<T>(),{outcome:'FAILED',at:new Date().toISOString(),error:message});

export type OverviewSourceControl<T>=OverviewSourceResult<T>&{loading:boolean;refresh:()=>void};
export function useOverviewSource<T>({key,url,retainedUrl,refreshMs,enabled=true,deferred:explicitlyDeferred=false,primary=false,accessScope,validate=defaultValidate<T>,classify,decodeResponse,mergeProgress}:Options<T>):OverviewSourceControl<T>{
 const waiting=useDeferInitialDashboardRead();
 const deferred=explicitlyDeferred||(!primary&&waiting);
 const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
 const allowed=enabled&&security.phase!=='PAUSED'&&security.phase!=='SIGNED_OUT'&&(!accessScope||security.phase==='UNBOUND'||accessScope===security.identity);
 const scope=JSON.stringify([security.generation,accessScope??security.identity,key,url,retainedUrl,allowed]);
 const currentScope=useRef(scope);currentScope.current=scope;
 const [stored,setStored]=useState<{scope:string;result:OverviewSourceResult<T>}>(()=>({scope,result:emptyOverviewSource<T>()}));
 const [reading,setReading]=useState<string|null>(null);
 const retry=useRef<(()=>Promise<void>)|null>(null);
 const refresh=useCallback(()=>{void retry.current?.()},[]);
 useEffect(()=>{let active=true,localInFlight=false,freshSettled=false,freshError="",denied=false;const consumerAbort=new AbortController();
  setStored({scope,result:allowed?emptyOverviewSource<T>():unavailable<T>('Source access is not authorized for the current session.')});
  if(!allowed||deferred)return;
  const current=()=>active&&!denied&&currentScope.current===scope&&isClientSecurityCurrent(security);
  const accept=(attempt:OverviewSourceAttempt<T>)=>{if(current())setStored(previous=>current()?{scope,result:applyOverviewSourceAttempt(previous.scope===scope?previous.result:emptyOverviewSource<T>(),attempt)}:previous)};
  const reject=(reason:unknown,at:string)=>{
   if(!current())return;
   if(isAuthorizationFailure(reason)||reason instanceof ClientSecurityChangedError){
    denied=true;
    if(isAuthorizationFailure(reason))rejectCurrentAuthorization(security);
    setStored({scope,result:unavailable<T>(reason instanceof Error?reason.message:'Source access denied.')});
   }else if(decodeResponse)setStored(previous=>current()?{scope,result:previous.scope===scope&&previous.result.value&&previous.result.lastConfirmedValue===null?{...previous.result,state:'INCOMPLETE',latestAttempt:'FAILED',lastAttemptAt:at,error:reason instanceof Error?reason.message:'Source unavailable.'}:applyOverviewSourceAttempt(previous.result,{outcome:'FAILED',at,error:reason instanceof Error?reason.message:'Source unavailable.'})}:previous);
   else accept({outcome:'FAILED',at,error:reason instanceof Error?reason.message:'Source unavailable.'});
  };
  const read=(target:string,timeoutMs:number,suffix='')=>requestOverviewSource<T>(key+suffix,async (signal,publish)=>{
   const response=await fetch(target,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]),...(decodeResponse?{headers:{accept:'application/x-ndjson'}}:{})});
    if(decodeResponse&&response.ok)return validate(await decodeResponse(response,publish));
    const body=await response.json().catch(()=>null);
    if(response.status===401||response.status===403)throw new SourceAuthorizationError(response.status,body?.error);
    if(!response.ok)throw new Error(body?.error||`${key} unavailable (${response.status}).`);
    return validate(body);
  },accessScope,{signal:consumerAbort.signal,onProgress:decodeResponse?value=>{if(current())setStored(previous=>{if(!current())return previous;const before=previous.scope===scope?previous.result:emptyOverviewSource<T>();return{scope,result:{...before,state:before.lastConfirmedValue!==null?before.state:'PROVISIONAL',value:mergeProgress?mergeProgress(before.value,validate(value)):validate(value)}}})}:undefined});
  if(retainedUrl)void read(retainedUrl,15000,':retained').then(value=>{
   if(current()&&!freshSettled){const at=new Date().toISOString(),attempt=classify?.(value,at);if(attempt?.outcome==='FAILED')return;const row=value as {asOf?:string;sync?:{syncedAt?:string}};
    accept({outcome:'PARTIAL',at,value,confirmedAt:attempt?.outcome==='PARTIAL'?attempt.confirmedAt:row.sync?.syncedAt||row.asOf,error:freshError||'Last confirmed · refreshing'});
   }
  }).catch(reason=>{if(isAuthorizationFailure(reason)||reason instanceof ClientSecurityChangedError)reject(reason,new Date().toISOString());});
  const load=async()=>{if(localInFlight||!current())return;localInFlight=true;setReading(scope);const at=new Date().toISOString();
   try{
    const value=await read(url,45000);
    if(!current())return;
    const attempt=classify?classify(value,at):{outcome:'SUCCESS' as const,at,value};freshSettled=attempt.outcome!=='FAILED';freshError=attempt.outcome==='FAILED'?attempt.error:'';
    accept(attempt);
   }catch(reason){const timedOut=reason instanceof Error&&(reason.name==='TimeoutError'||reason.name==='AbortError');freshError=timedOut?'The request timed out. Retry when the connection is available.':reason instanceof Error?reason.message:`${key} unavailable.`;reject(timedOut?new Error(freshError):reason,at)}
   finally{localInFlight=false;if(active&&currentScope.current===scope)setReading(null)}
  };
  retry.current=load;
  void load();const timer=window.setInterval(()=>void load(),refreshMs);
  return()=>{active=false;consumerAbort.abort();if(retry.current===load)retry.current=null;window.clearInterval(timer)};
 },[scope,key,url,retainedUrl,refreshMs,enabled,deferred,accessScope,validate,classify,decodeResponse,mergeProgress]);
 // Mask stale values in the security-change render, before effects run.
 if(!allowed)return {...unavailable<T>('Source access is not authorized for the current session.'),loading:false,refresh};
 return {...(stored.scope===scope?stored.result:emptyOverviewSource<T>()),loading:deferred||reading===scope,refresh};
}
