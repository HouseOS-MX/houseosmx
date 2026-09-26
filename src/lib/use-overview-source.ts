"use client";

import {useEffect,useState} from "react";
import {applyOverviewSourceAttempt,emptyOverviewSource,type OverviewSourceAttempt,type OverviewSourceResult} from "@/domain/overview-source-result";

export const OVERVIEW_OPERATIONAL_REFRESH_MS=60_000;
export const OVERVIEW_FINANCIAL_REFRESH_MS=10*60_000;

const pending=new Map<string,Promise<unknown>>();

/** Coalesces only identical reads that are currently in flight; completed values are never globally cached. */
export async function requestOverviewSource<T>(key:string,loader:()=>Promise<T>):Promise<T>{
 const existing=pending.get(key);if(existing)return existing as Promise<T>;
 const request=loader();pending.set(key,request);
 try{return await request}finally{if(pending.get(key)===request)pending.delete(key)}
}

type Options<T>={
 key:string;
 url:string;
 retainedUrl?:string;
 refreshMs:number;
 validate?:(value:unknown)=>T;
 classify?:(value:T,at:string)=>OverviewSourceAttempt<T>;
};

const defaultValidate=<T,>(value:unknown)=>{if(!value||typeof value!=="object"||(value as {ok?:boolean}).ok===false)throw new Error("Source response is unavailable.");return value as T};

export function useOverviewSource<T>({key,url,retainedUrl,refreshMs,validate=defaultValidate<T>,classify}:Options<T>):OverviewSourceResult<T>{
 const [result,setResult]=useState<OverviewSourceResult<T>>(()=>emptyOverviewSource<T>());
 useEffect(()=>{let active=true,localInFlight=false,freshSettled=false,freshError="";
  if(retainedUrl)void requestOverviewSource(`${key}:retained`,async()=>{const response=await fetch(retainedUrl,{cache:"no-store",signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error("Retained source unavailable");return validate(await response.json())}).then(value=>{
   if(active&&!freshSettled){const at=new Date().toISOString(),attempt=classify?.(value,at);if(attempt?.outcome==="FAILED")return;const row=value as {asOf?:string;sync?:{syncedAt?:string}};setResult(previous=>applyOverviewSourceAttempt(previous,{outcome:"PARTIAL",at,value,confirmedAt:attempt?.outcome==="PARTIAL"?attempt.confirmedAt:row.sync?.syncedAt||row.asOf,error:freshError||"Last confirmed · refreshing"}))}
  }).catch(()=>{/* The independent fresh request reports availability. */});
  const load=async()=>{if(localInFlight)return;localInFlight=true;const at=new Date().toISOString();
   try{
    const value=await requestOverviewSource(key,async()=>{const response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(45000)}),body=await response.json().catch(()=>null);if(!response.ok)throw new Error(body?.error||`${key} unavailable (${response.status}).`);return validate(body)});
    const attempt=classify?classify(value,at):{outcome:"SUCCESS" as const,at,value};freshSettled=attempt.outcome!=="FAILED";freshError=attempt.outcome==="FAILED"?attempt.error:"";
    if(active)setResult(previous=>applyOverviewSourceAttempt(previous,attempt));
   }catch(reason){freshError=reason instanceof Error?reason.message:`${key} unavailable.`;if(active)setResult(previous=>applyOverviewSourceAttempt(previous,{outcome:"FAILED",at,error:reason instanceof Error?reason.message:`${key} unavailable.`}))}
   finally{localInFlight=false}
  };
  void load();const timer=window.setInterval(()=>void load(),refreshMs);return()=>{active=false;window.clearInterval(timer)};
 },[key,url,retainedUrl,refreshMs,validate,classify]);
 return result;
}
