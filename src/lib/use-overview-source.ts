"use client";

import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from "react";
import {applyOverviewSourceAttempt,emptyOverviewSource,type OverviewSourceAttempt,type OverviewSourceResult} from "@/domain/overview-source-result";
import {ClientSecurityChangedError,SourceAuthorizationError,getClientSecuritySnapshot,getServerSecuritySnapshot,isAuthorizationFailure,isClientSecurityCurrent,rejectCurrentAuthorization,subscribeClientSecurity} from "./client-security-context";

export const OVERVIEW_OPERATIONAL_REFRESH_MS=60_000;
export const OVERVIEW_FINANCIAL_REFRESH_MS=10*60_000;
const pending=new Map<string,{promise:Promise<unknown>;controller:AbortController}>();
subscribeClientSecurity(()=>{for(const entry of pending.values())entry.controller.abort();pending.clear();});

/** Only reads from the same authenticated security generation may coalesce. No completed-value cache. */
export async function requestOverviewSource<T>(key:string,loader:(signal:AbortSignal)=>Promise<T>,accessScope?:string):Promise<T>{
 const captured=getClientSecuritySnapshot();
 if(captured.phase==='PAUSED'||captured.phase==='SIGNED_OUT'||accessScope&&captured.phase==='VERIFIED'&&accessScope!==captured.identity)throw new ClientSecurityChangedError();
 const scopedKey=JSON.stringify([captured.generation,accessScope??captured.identity,key]),existing=pending.get(scopedKey);
 if(existing)return existing.promise as Promise<T>;
 const controller=new AbortController();
 const promise=(async()=>{try{
  const value=await loader(controller.signal);
  if(!isClientSecurityCurrent(captured))throw new ClientSecurityChangedError();
  return value;
 }catch(error){
  if(!isClientSecurityCurrent(captured))throw new ClientSecurityChangedError();
  if(error instanceof SourceAuthorizationError||isAuthorizationFailure(error)&&Number((error as {status:number}).status)===401)rejectCurrentAuthorization(captured);
  throw error;
 }})();
 pending.set(scopedKey,{promise,controller});
 try{return await promise}finally{if(pending.get(scopedKey)?.promise===promise)pending.delete(scopedKey)}
}
type Options<T>={
 key:string;url:string;retainedUrl?:string;refreshMs:number;enabled?:boolean;accessScope?:string;
 validate?:(value:unknown)=>T;classify?:(value:T,at:string)=>OverviewSourceAttempt<T>;
};
const defaultValidate=<T,>(value:unknown)=>{if(!value||typeof value!=="object"||(value as {ok?:boolean}).ok===false)throw new Error("Source response is unavailable.");return value as T};
const unavailable=<T,>(message:string)=>applyOverviewSourceAttempt(emptyOverviewSource<T>(),{outcome:'FAILED',at:new Date().toISOString(),error:message});

export type OverviewSourceControl<T>=OverviewSourceResult<T>&{loading:boolean;refresh:()=>void};
export function useOverviewSource<T>({key,url,retainedUrl,refreshMs,enabled=true,accessScope,validate=defaultValidate<T>,classify}:Options<T>):OverviewSourceControl<T>{
 const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
 const allowed=enabled&&security.phase!=='PAUSED'&&security.phase!=='SIGNED_OUT'&&(!accessScope||security.phase==='UNBOUND'||accessScope===security.identity);
 const scope=JSON.stringify([security.generation,accessScope??security.identity,key,url,retainedUrl,allowed]);
 const currentScope=useRef(scope);currentScope.current=scope;
 const [stored,setStored]=useState<{scope:string;result:OverviewSourceResult<T>}>(()=>({scope,result:emptyOverviewSource<T>()}));
 const [reading,setReading]=useState<string|null>(null);
 const retry=useRef<(()=>Promise<void>)|null>(null);
 const refresh=useCallback(()=>{void retry.current?.()},[]);
 useEffect(()=>{let active=true,localInFlight=false,freshSettled=false,freshError="",denied=false;
  setStored({scope,result:allowed?emptyOverviewSource<T>():unavailable<T>('Source access is not authorized for the current session.')});
  if(!allowed)return;
  const current=()=>active&&!denied&&currentScope.current===scope&&isClientSecurityCurrent(security);
  const accept=(attempt:OverviewSourceAttempt<T>)=>{if(current())setStored(previous=>current()?{scope,result:applyOverviewSourceAttempt(previous.scope===scope?previous.result:emptyOverviewSource<T>(),attempt)}:previous)};
  const reject=(reason:unknown,at:string)=>{
   if(!current())return;
   if(isAuthorizationFailure(reason)||reason instanceof ClientSecurityChangedError){
    denied=true;
    if(isAuthorizationFailure(reason))rejectCurrentAuthorization(security);
    setStored({scope,result:unavailable<T>(reason instanceof Error?reason.message:'Source access denied.')});
   }else accept({outcome:'FAILED',at,error:reason instanceof Error?reason.message:'Source unavailable.'});
  };
  const read=(target:string,timeoutMs:number,suffix='')=>requestOverviewSource(key+suffix,async signal=>{
   const response=await fetch(target,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)])});
    const body=await response.json().catch(()=>null);
    if(response.status===401||response.status===403)throw new SourceAuthorizationError(response.status,body?.error);
    if(!response.ok)throw new Error(body?.error||`${key} unavailable (${response.status}).`);
    return validate(body);
  },accessScope);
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
  return()=>{active=false;if(retry.current===load)retry.current=null;window.clearInterval(timer)};
 },[scope,key,url,retainedUrl,refreshMs,enabled,accessScope,validate,classify]);
 // Mask stale values in the security-change render, before effects run.
 if(!allowed)return {...unavailable<T>('Source access is not authorized for the current session.'),loading:false,refresh};
 return {...(stored.scope===scope?stored.result:emptyOverviewSource<T>()),loading:reading===scope,refresh};
}
