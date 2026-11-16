import {getSharedDocument,getSharedDocumentsRaw,saveSharedDocument} from "@/server/house-store";
import {withRetry} from "@/server/retry";
import {LIVE_REFRESH_MS,liveSourceRefreshAllowed} from './live-source-policy';
import {canonicalRefreshTrace,refreshFailure,emitRevenueDiagnostic,REVENUE_DIAGNOSTIC_DOMAIN,type RefreshStage,type CasOutcome,type NewerSnapshot} from "./canonical-refresh-diagnostics";

export type CanonicalFreshness="LIVE"|"STALE";
export type CanonicalSyncMeta={
  domain:string;
  source:string;
  scope:string;
  revision:number;
  syncedAt:string;
  serviceDate:string|null;
  freshness:CanonicalFreshness;
  ageMs:number;
  attempts:number;
  staleReason?:string;
};
export type CanonicalResult<T>={data:T;sync:CanonicalSyncMeta};

type StoredCanonical<T>={
  schemaVersion:1;
  domain:string;
  source:string;
  propertyId:string;
  syncedAt:string;
  serviceDate:string|null;
  data:T;
  attempts:number;
};

type CanonicalOptions<T>={
  domain:string;
  source:string;
  propertyId:string;
  ttlMs:number;
  staleIfErrorMs?:number;
  force?:boolean;
  /** Live operational sources are populated by the shared scheduler, not readers. */
  liveSource?:'CLOUDBEDS'|'PARROT';
  /** Retain an established historical fact independently of refresh age. */
  preserve?:(value:T)=>boolean;
  serviceDate?:(value:T)=>string|null;
  reconcile?:(previous:T|null,next:T)=>T;
  loader:()=>Promise<T>;
};

const scopeFor=(domain:string,propertyId:string)=>`canonical:${propertyId}:${domain}`;
const inFlightRefreshes=new Map<string,Promise<CanonicalResult<unknown>>>();
const refreshIds=new WeakMap<Promise<CanonicalResult<unknown>>,string>();
const stored=<T>(value:unknown):StoredCanonical<T>|null=>{
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const row=value as Partial<StoredCanonical<T>>;
  if(row.schemaVersion!==1||typeof row.domain!=="string"||typeof row.source!=="string"||typeof row.propertyId!=="string"||typeof row.syncedAt!=="string"||!("data" in row))return null;
  return row as StoredCanonical<T>;
};
const age=(value:StoredCanonical<unknown>)=>Math.max(0,Date.now()-new Date(value.syncedAt).getTime());

export async function getCanonicalData<T>(options:CanonicalOptions<T>):Promise<CanonicalResult<T>>{
  const scope=scopeFor(options.domain,options.propertyId);
  const trace=canonicalRefreshTrace(options.domain,options.propertyId);
  let current:Awaited<ReturnType<typeof getSharedDocument>>;
  try{current=await getSharedDocument(scope)}catch(error){trace?.emit({stage:"CACHE_READ",sourceFreshness:"UNAVAILABLE",cacheAgeMs:null,loaderAttempts:0,retryOutcome:"NOT_NEEDED",casOutcome:"NOT_ATTEMPTED",newerConfirmedSnapshot:"UNKNOWN",...refreshFailure(error,"CACHE_READ","NOT_ATTEMPTED")});throw error;}
  const cached=stored<T>(current?.state);
  if(options.domain===REVENUE_DIAGNOSTIC_DOMAIN)trace?.snapshot({revision:current?.revision,syncedAt:cached?.syncedAt,serviceDate:cached?.serviceDate});
  if(options.liveSource&&!liveSourceRefreshAllowed(options.liveSource,options.propertyId)){
    const limit=options.staleIfErrorMs??15*60_000;
    if(!cached||cached.propertyId!==options.propertyId||cached.domain!==options.domain||!Number.isFinite(Date.parse(cached.syncedAt))||Date.parse(cached.syncedAt)>Date.now()||age(cached)>limit)throw new Error(`Saved ${options.domain} evidence is unavailable or expired. Current source state is unknown.`);
    const stale=age(cached)>LIVE_REFRESH_MS;
    return{data:cached.data,sync:{domain:options.domain,source:cached.source,scope,revision:current?.revision||0,syncedAt:cached.syncedAt,serviceDate:cached.serviceDate,freshness:stale?'STALE':'LIVE',ageMs:age(cached),attempts:cached.attempts,...(stale?{staleReason:'LAST CONFIRMED · scheduled source refresh is pending; original confirmation time retained.'}:{})}};
  }
  if(cached&&(options.preserve?.(cached.data)||(!options.force&&age(cached)<=options.ttlMs))){
    trace?.emit({stage:"CACHE_HIT",sourceFreshness:"LIVE",cacheAgeMs:age(cached),loaderAttempts:0,retryOutcome:"NOT_NEEDED",casOutcome:"NOT_ATTEMPTED",newerConfirmedSnapshot:"UNKNOWN"});
    return{data:cached.data,sync:{domain:options.domain,source:options.source,scope,revision:current?.revision||0,syncedAt:cached.syncedAt,serviceDate:cached.serviceDate,freshness:"LIVE",ageMs:age(cached),attempts:cached.attempts}};
  }

  const pending=inFlightRefreshes.get(scope);
  if(pending){
    const refreshId=refreshIds.get(pending);
    try{const result=await pending as CanonicalResult<T>;trace?.emit({stage:"COALESCED",sourceFreshness:result.sync.freshness,cacheAgeMs:result.sync.ageMs,loaderAttempts:0,retryOutcome:"NOT_NEEDED",casOutcome:"NOT_ATTEMPTED",newerConfirmedSnapshot:"UNKNOWN"},refreshId);return result}
    catch(error){trace?.emit({stage:"COALESCED",sourceFreshness:"UNAVAILABLE",cacheAgeMs:cached?age(cached):null,loaderAttempts:0,retryOutcome:"NOT_NEEDED",casOutcome:"NOT_ATTEMPTED",newerConfirmedSnapshot:"UNKNOWN",...refreshFailure(error,"COALESCED","NOT_ATTEMPTED")},refreshId);throw error;}
  }

  const refresh=(async():Promise<CanonicalResult<T>>=>{let attempts=0,stage:RefreshStage="LOADER",casOutcome:CasOutcome="NOT_ATTEMPTED",newerConfirmedSnapshot:NewerSnapshot="UNKNOWN",loaderSucceeded=false;
  const observeLatest=(value:StoredCanonical<T>|null)=>{if(value&&Number.isFinite(Date.parse(value.syncedAt))&&(!cached||Number.isFinite(Date.parse(cached.syncedAt))))newerConfirmedSnapshot=!cached||Date.parse(value.syncedAt)>Date.parse(cached.syncedAt)?"YES":"NO";};
  try{
    const loaded=await withRetry(async()=>{attempts+=1;return options.loader();},{attempts:3,baseDelayMs:180,maxDelayMs:1400});
    loaderSucceeded=true;stage="RECONCILE";
    let value=options.reconcile?options.reconcile(cached?.data??null,loaded):loaded;
    stage="SNAPSHOT_METADATA";
    // A retained upstream response must never receive a new evidence clock.
    const sourceAsOf=options.liveSource&&value&&typeof value==='object'&&'asOf' in value?(value as {asOf?:unknown}).asOf:null;
    const syncedAt=typeof sourceAsOf==='string'?sourceAsOf:new Date().toISOString();
    if(options.domain===REVENUE_DIAGNOSTIC_DOMAIN)trace?.snapshot({revision:current?.revision,asOf:syncedAt,ageMs:Date.now()-Date.parse(syncedAt),sourceTimeValid:Number.isFinite(Date.parse(syncedAt))&&Date.parse(syncedAt)<=Date.now()});
    if(options.liveSource&&(!Number.isFinite(Date.parse(syncedAt))||Date.parse(syncedAt)>Date.now()||Date.now()-Date.parse(syncedAt)>LIVE_REFRESH_MS))throw new Error(`Live ${options.domain} source did not confirm current evidence.`);
    const next:StoredCanonical<T>={schemaVersion:1,domain:options.domain,source:options.source,propertyId:options.propertyId,syncedAt,serviceDate:options.serviceDate?.(value)??null,data:value,attempts};
    let expected=current?.revision||0;
    stage="CACHE_WRITE";
    if(options.domain===REVENUE_DIAGNOSTIC_DOMAIN){trace?.snapshot({revision:current?.revision,expectedRevision:expected,syncedAt,serviceDate:next.serviceDate});emitRevenueDiagnostic(options.propertyId,'SAVE_ATTEMPT',{expectedRevision:expected,syncedAt,serviceDate:next.serviceDate,canonicalStage:stage});}
    let saved=await saveSharedDocument(scope,next,expected,"SYSTEM · canonical sync");
    if(!saved.ok){
      casOutcome="CONFLICT";observeLatest(stored<T>(saved.current?.state));stage="CONFLICT_READ";
      const latest=await getSharedDocument(scope);
      const latestValue=stored<T>(latest?.state);
      observeLatest(latestValue);
      if(latestValue&&(options.preserve?.(latestValue.data)||new Date(latestValue.syncedAt).getTime()>=new Date(syncedAt).getTime())){
        if(options.domain===REVENUE_DIAGNOSTIC_DOMAIN)trace?.snapshot({revision:latest?.revision,syncedAt:latestValue.syncedAt,serviceDate:latestValue.serviceDate,receiptConfirmed:false});
        casOutcome="LATEST_REUSED";trace?.emit({stage,sourceFreshness:"LIVE",cacheAgeMs:age(latestValue),loaderAttempts:attempts,retryOutcome:attempts>1?"SUCCEEDED":"NOT_NEEDED",casOutcome,newerConfirmedSnapshot});
        return{data:latestValue.data,sync:{domain:options.domain,source:options.source,scope,revision:latest?.revision||0,syncedAt:latestValue.syncedAt,serviceDate:latestValue.serviceDate,freshness:"LIVE",ageMs:age(latestValue),attempts:latestValue.attempts}};
      }
      if(options.preserve&&options.reconcile){stage="RECONCILE";value=options.reconcile(latestValue?.data??null,loaded);next.data=value;}
      expected=latest?.revision||0;
      stage="CAS_RETRY";
      if(options.domain===REVENUE_DIAGNOSTIC_DOMAIN)emitRevenueDiagnostic(options.propertyId,'SAVE_ATTEMPT',{expectedRevision:expected,syncedAt,serviceDate:next.serviceDate,canonicalStage:stage});
      saved=await saveSharedDocument(scope,next,expected,"SYSTEM · canonical sync");
      if(!saved.ok){casOutcome="RETRY_CONFLICT";observeLatest(stored<T>(saved.current?.state));throw new Error(`Canonical ${options.domain} state changed during synchronization.`);}
      casOutcome="RETRY_ACCEPTED";
    }else casOutcome="ACCEPTED";
    if(options.domain===REVENUE_DIAGNOSTIC_DOMAIN)trace?.snapshot({revision:saved.document.revision,expectedRevision:expected,syncedAt,serviceDate:next.serviceDate,receiptConfirmed:true});
    trace?.emit({stage,sourceFreshness:"LIVE",cacheAgeMs:0,loaderAttempts:attempts,retryOutcome:attempts>1?"SUCCEEDED":"NOT_NEEDED",casOutcome,newerConfirmedSnapshot});
    return{data:value,sync:{domain:options.domain,source:options.source,scope,revision:saved.document.revision,syncedAt,serviceDate:next.serviceDate,freshness:"LIVE",ageMs:0,attempts}};
  }catch(error){
    const limit=options.staleIfErrorMs??Math.max(options.ttlMs*10,15*60*1000);
    trace?.emit({stage,sourceFreshness:cached&&age(cached)<=limit?"STALE":"UNAVAILABLE",cacheAgeMs:cached?age(cached):null,loaderAttempts:attempts,retryOutcome:loaderSucceeded?attempts>1?"SUCCEEDED":"NOT_NEEDED":attempts>=3?"EXHAUSTED":"FAILED",casOutcome,newerConfirmedSnapshot,...refreshFailure(error,stage,casOutcome)});
    if(cached&&age(cached)<=limit){
      return{data:cached.data,sync:{domain:options.domain,source:options.source,scope,revision:current?.revision||0,syncedAt:cached.syncedAt,serviceDate:cached.serviceDate,freshness:"STALE",ageMs:age(cached),attempts:Math.max(attempts,cached.attempts),staleReason:error instanceof Error?error.message:"Refresh failed"}};
    }
    throw error;
  }
  })();
  inFlightRefreshes.set(scope,refresh as Promise<CanonicalResult<unknown>>);
  if(trace)refreshIds.set(refresh as Promise<CanonicalResult<unknown>>,trace.refreshId);
  try{return await refresh;}finally{if(inFlightRefreshes.get(scope)===refresh)inFlightRefreshes.delete(scope);}
}

export async function canonicalStatus(domain:string,propertyId:string){
  const scope=scopeFor(domain,propertyId);const doc=await getSharedDocument(scope);const value=stored<unknown>(doc?.state);
  if(!value)return{domain,scope,revision:doc?.revision||0,syncedAt:null,serviceDate:null,ageMs:null};
  return{domain,scope,revision:doc?.revision||0,syncedAt:value.syncedAt,serviceDate:value.serviceDate,ageMs:age(value),source:value.source,attempts:value.attempts};
}

/** Read the last canonical snapshot without refreshing its upstream source. */
export async function readCanonicalData<T>(domain:string,propertyId:string):Promise<CanonicalResult<T>|null>{
  const scope=scopeFor(domain,propertyId);
  let document:Awaited<ReturnType<typeof getSharedDocument>>;
  try{document=await getSharedDocument(scope);}catch(error){if(domain===REVENUE_DIAGNOSTIC_DOMAIN)emitRevenueDiagnostic(propertyId,'READER_REJECTED',{reason:'READ_FAILED',canonicalStage:'CACHE_READ'},error);throw error;}
  const value=stored<T>(document?.state);
  if(domain===REVENUE_DIAGNOSTIC_DOMAIN)emitRevenueDiagnostic(propertyId,'READER_READ',{documentPresent:Boolean(document),envelopeValid:Boolean(value),revision:document?.revision,syncedAt:value?.syncedAt,serviceDate:value?.serviceDate,propertyMatches:value?.propertyId===propertyId});
  if(!value)return null;
  return{data:value.data,sync:{domain,source:value.source,scope,revision:document?.revision||0,syncedAt:value.syncedAt,serviceDate:value.serviceDate,freshness:"LIVE",ageMs:age(value),attempts:value.attempts}};
}

/** Reads a bounded set of retained canonical snapshots with one managed-storage request. */
export async function readCanonicalDataMany<T>(domains:string[],propertyId:string):Promise<Map<string,CanonicalResult<T>>>{
  const unique=[...new Set(domains)];
  if(unique.length>80)throw new Error("Canonical retained-data batch exceeds the 80-domain safety bound.");
  const scopeByDomain=new Map(unique.map(domain=>[domain,scopeFor(domain,propertyId)]));
  const documents=await getSharedDocumentsRaw([...scopeByDomain.values()]);
  const results=new Map<string,CanonicalResult<T>>();
  for(const [domain,scope] of scopeByDomain){
    const document=documents.get(scope),value=stored<T>(document?.state);
    if(!document||!value)continue;
    results.set(domain,{data:value.data,sync:{domain,source:value.source,scope,revision:document.revision,syncedAt:value.syncedAt,serviceDate:value.serviceDate,freshness:"LIVE",ageMs:age(value),attempts:value.attempts}});
  }
  return results;
}
