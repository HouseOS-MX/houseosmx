import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {withRetry} from "@/server/retry";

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
  serviceDate?:(value:T)=>string|null;
  loader:()=>Promise<T>;
};

const scopeFor=(domain:string,propertyId:string)=>`canonical:${propertyId}:${domain}`;
const inFlightRefreshes=new Map<string,Promise<CanonicalResult<unknown>>>();
const stored=<T>(value:unknown):StoredCanonical<T>|null=>{
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const row=value as Partial<StoredCanonical<T>>;
  if(row.schemaVersion!==1||typeof row.domain!=="string"||typeof row.source!=="string"||typeof row.propertyId!=="string"||typeof row.syncedAt!=="string"||!Number.isFinite(Date.parse(row.syncedAt))||Date.parse(row.syncedAt)>Date.now()||!("data" in row))return null;
  return row as StoredCanonical<T>;
};
const age=(value:StoredCanonical<unknown>)=>Math.max(0,Date.now()-new Date(value.syncedAt).getTime());

export async function getCanonicalData<T>(options:CanonicalOptions<T>):Promise<CanonicalResult<T>>{
  const scope=scopeFor(options.domain,options.propertyId);
  const current=await getSharedDocument(scope);
  const candidate=stored<T>(current?.state);
  const cached=candidate&&candidate.domain===options.domain&&candidate.propertyId===options.propertyId&&candidate.source===options.source?candidate:null;
  if(cached&&!options.force&&age(cached)<=options.ttlMs){
    return{data:cached.data,sync:{domain:options.domain,source:options.source,scope,revision:current?.revision||0,syncedAt:cached.syncedAt,serviceDate:cached.serviceDate,freshness:"LIVE",ageMs:age(cached),attempts:cached.attempts}};
  }

  const refreshKey=JSON.stringify([scope,options.source]);
  const pending=inFlightRefreshes.get(refreshKey);
  if(pending)return pending as Promise<CanonicalResult<T>>;

  const refresh=(async():Promise<CanonicalResult<T>>=>{let attempts=0;
  try{
    const value=await withRetry(async()=>{attempts+=1;return options.loader();},{attempts:3,baseDelayMs:180,maxDelayMs:1400});
    const syncedAt=new Date().toISOString();
    const next:StoredCanonical<T>={schemaVersion:1,domain:options.domain,source:options.source,propertyId:options.propertyId,syncedAt,serviceDate:options.serviceDate?.(value)??null,data:value,attempts};
    let expected=current?.revision||0;
    let saved=await saveSharedDocument(scope,next,expected,"SYSTEM · canonical sync");
    if(!saved.ok){
      const latest=await getSharedDocument(scope);
      const latestValue=stored<T>(latest?.state);
      if(latestValue&&latestValue.domain===options.domain&&latestValue.propertyId===options.propertyId&&latestValue.source===options.source&&new Date(latestValue.syncedAt).getTime()>=new Date(syncedAt).getTime()){
        return{data:latestValue.data,sync:{domain:options.domain,source:options.source,scope,revision:latest?.revision||0,syncedAt:latestValue.syncedAt,serviceDate:latestValue.serviceDate,freshness:"LIVE",ageMs:age(latestValue),attempts:latestValue.attempts}};
      }
      expected=latest?.revision||0;
      saved=await saveSharedDocument(scope,next,expected,"SYSTEM · canonical sync");
      if(!saved.ok)throw new Error(`Canonical ${options.domain} state changed during synchronization.`);
    }
    return{data:value,sync:{domain:options.domain,source:options.source,scope,revision:saved.document.revision,syncedAt,serviceDate:next.serviceDate,freshness:"LIVE",ageMs:0,attempts}};
  }catch(error){
    const limit=options.staleIfErrorMs??Math.max(options.ttlMs*10,15*60*1000);
    if(cached&&age(cached)<=limit){
      return{data:cached.data,sync:{domain:options.domain,source:options.source,scope,revision:current?.revision||0,syncedAt:cached.syncedAt,serviceDate:cached.serviceDate,freshness:"STALE",ageMs:age(cached),attempts:Math.max(attempts,cached.attempts),staleReason:error instanceof Error?error.message:"Refresh failed"}};
    }
    throw error;
  }
  })();
  inFlightRefreshes.set(refreshKey,refresh as Promise<CanonicalResult<unknown>>);
  try{return await refresh;}finally{if(inFlightRefreshes.get(refreshKey)===refresh)inFlightRefreshes.delete(refreshKey);}
}

export async function canonicalStatus(domain:string,propertyId:string){
  const scope=scopeFor(domain,propertyId);const doc=await getSharedDocument(scope);const value=stored<unknown>(doc?.state);
  if(!value)return{domain,scope,revision:doc?.revision||0,syncedAt:null,serviceDate:null,ageMs:null};
  return{domain,scope,revision:doc?.revision||0,syncedAt:value.syncedAt,serviceDate:value.serviceDate,ageMs:age(value),source:value.source,attempts:value.attempts};
}

/** Read the last canonical snapshot without refreshing its upstream source. */
export async function readCanonicalData<T>(domain:string,propertyId:string):Promise<CanonicalResult<T>|null>{
  const scope=scopeFor(domain,propertyId),document=await getSharedDocument(scope),value=stored<T>(document?.state);
  if(!value||value.domain!==domain||value.propertyId!==propertyId)return null;
  // This reader makes no upstream request and has no domain TTL to certify LIVE.
  return{data:value.data,sync:{domain,source:value.source,scope,revision:document?.revision||0,syncedAt:value.syncedAt,serviceDate:value.serviceDate,freshness:"STALE",ageMs:age(value),attempts:value.attempts,staleReason:"Retained snapshot only; current source freshness has not been assessed."}};
}

