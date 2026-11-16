import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID,createHash} from "node:crypto";
import {CloudbedsSourceError} from "./cloudbeds-request";
import {ProviderUnavailableError} from "./provider-errors";
import {sanitizeSupportingFailures} from './supporting-refresh-outcome';

export type RefreshStage="CACHE_READ"|"CACHE_HIT"|"COALESCED"|"LOADER"|"RECONCILE"|"SNAPSHOT_METADATA"|"CACHE_WRITE"|"CONFLICT_READ"|"CAS_RETRY";
export type CasOutcome="NOT_ATTEMPTED"|"ACCEPTED"|"CONFLICT"|"LATEST_REUSED"|"RETRY_ACCEPTED"|"RETRY_CONFLICT";
export type NewerSnapshot="YES"|"NO"|"UNKNOWN";
type DiagnosticFields={stage:RefreshStage;sourceFreshness:"LIVE"|"STALE"|"UNAVAILABLE";cacheAgeMs:number|null;loaderAttempts:number;retryOutcome:"NOT_NEEDED"|"SUCCEEDED"|"FAILED"|"EXHAUSTED";casOutcome:CasOutcome;newerConfirmedSnapshot:NewerSnapshot;errorCategory?:string;errorCode?:string};
const requests=new AsyncLocalStorage<string>();
const revenueTrace=new AsyncLocalStorage<{propertyId:string;startedAt:number;interval:number;collectorReached:boolean;skipLogged:boolean;events:number}>();
export const REVENUE_DIAGNOSTIC_DOMAIN='revenue-strategy-inputs-v1';
type RevenueOutcome='NATIVE_ENTRY'|'FINANCIAL_STARTED'|'NOT_REACHED'|'COLLECTOR_STARTED'|'COLLECTOR_REJECTED'|'COLLECTED'|'SAVE_ATTEMPT'|'SAVE_FAILED'|'SAVED'|'CANONICAL_STAGE'|'READER_READ'|'READER_REJECTED'|'READER_ACCEPTED';
const revenueReasons=new Set(['SLOT_NOT_DUE','ACTIVE_LEASE','CORE_NOT_CONFIRMED','CORE_COMPLETION_FAILED','ADMISSION_DECLINED','ADMISSION_FAILED','INJECTED_RUN','BEFORE_COLLECTOR','FINANCIAL_PREREQUISITE','SUPPORTING_PREPARATION','MANAGEMENT_READ','MANAGEMENT_NOT_CURRENT','DEMAND_HISTORY_SAVE','CANONICAL_READ_FAILED','READ_FAILED','NO_USABLE_SOURCE','SCHEMA_MISMATCH','PROPERTY_MISMATCH','DATE_MISMATCH','MANAGEMENT_DATE_MISMATCH','REVENUE_DATE_MISMATCH','REVENUE_PROPERTY_MISMATCH','SOURCE_EXPIRED','SOURCE_TIME_INVALID_OR_FUTURE','ENVELOPE_CLOCK_MISMATCH','PREDICATE_EXCEPTION','PUBLISHED_DEFINITION_CHANGED']);
const revenueDependencies=new Set(['RETAINED_REPORTS','POLICY','MANAGEMENT','STRATEGY','WEEK_REPORTS','DEMAND_HISTORY','PRIVATE_ROOMS','DEMAND_HISTORY_SAVE']);
const day=(value:unknown)=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value?value:null;
const stamp=(value:unknown)=>typeof value==='string'&&value.length<=40&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)&&day(value.slice(0,10))&&Number.isFinite(Date.parse(value))?value:null;
const bounded=(value:unknown,max:number)=>typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(0,Math.floor(value))):null;

/** Temporary, payload-free observations of existing work only. No reads/writes. */
export function emitRevenueDiagnostic(propertyId:string,outcome:RevenueOutcome,fields:Record<string,unknown>={},error?:unknown){
 const requestId=requests.getStore(),context=revenueTrace.getStore();if(!requestId)return;
 if(context){if(outcome==='COLLECTOR_STARTED')context.collectorReached=true;if(outcome==='NOT_REACHED')context.skipLogged=true;if(context.events++>=48)return;}
 try{
  const safe:Record<string,unknown>={};
  if(revenueReasons.has(String(fields.reason)))safe.reason=fields.reason;
  if(revenueDependencies.has(String(fields.dependency)))safe.dependency=fields.dependency;
  for(const key of ['revision','expectedRevision'])if(key in fields)safe[key]=typeof fields[key]==='number'&&Number.isSafeInteger(fields[key])&&(fields[key] as number)>=0?fields[key]:null;
  for(const key of ['date','sourceDate','managementDate','revenueDate','serviceDate'])if(key in fields)safe[key]=day(fields[key]);
  for(const key of ['asOf','syncedAt'])if(key in fields)safe[key]=stamp(fields[key]);
  for(const key of ['ageMs','remainingMs','eligibleInMs'])if(key in fields)safe[key]=bounded(fields[key],86_400_000);
  for(const key of ['attempts','pendingRequests','loaderAttempts'])if(key in fields)safe[key]=bounded(fields[key],600);
  for(const key of ['documentPresent','envelopeValid','propertyMatches','dateMatches','clockMatches','admitted','receiptConfirmed','sourceTimeValid','financeFulfilled','businessFulfilled'])if(typeof fields[key]==='boolean')safe[key]=fields[key];
  for(const key of ['freshness','revenueStatus','canonicalStage','casOutcome','retryOutcome'])if(typeof fields[key]==='string'&&/^(LIVE|STALE|UNAVAILABLE|PARTIAL|NO_POLICY|CACHE_READ|CACHE_HIT|COALESCED|LOADER|RECONCILE|SNAPSHOT_METADATA|CACHE_WRITE|CONFLICT_READ|CAS_RETRY|NOT_ATTEMPTED|ACCEPTED|CONFLICT|LATEST_REUSED|RETRY_ACCEPTED|RETRY_CONFLICT|NOT_NEEDED|SUCCEEDED|FAILED|EXHAUSTED)$/.test(fields[key] as string))safe[key]=fields[key];
  if(typeof fields.errorCode==='string'&&[...Object.keys(cloudbedsCategories),...providerCodes,'40001','40P01','57014','CANONICAL_CAS_CONFLICT','CANONICAL_RECONCILIATION_FAILED','UNKNOWN'].includes(fields.errorCode))safe.errorCode=fields.errorCode;
  if(typeof fields.errorCategory==='string'&&[...Object.values(cloudbedsCategories),'STORAGE_TIMEOUT','STORAGE_UNAVAILABLE','STORAGE_CONCURRENCY','STORAGE_QUERY_CANCELED','CAS_CONFLICT','APPLICATION_EXCEPTION','UNRESOLVED'].includes(fields.errorCategory))safe.errorCategory=fields.errorCategory;
  if(error!==undefined){Object.assign(safe,refreshFailure(error,(fields.canonicalStage as RefreshStage)||'LOADER',(fields.casOutcome as CasOutcome)||'NOT_ATTEMPTED'));const reason=(error as {reason?:unknown}|null)?.reason;if(['BUDGET_EXHAUSTED','DEADLINE_EXCEEDED','CANCELLED','COORDINATION_FAILED'].includes(String(reason)))safe.deferredReason=reason;}
  const trustedProperty=/^\d{1,24}$/.test(propertyId)?propertyId:'INVALID_PROPERTY';
  if(trustedProperty!=='INVALID_PROPERTY'&&typeof safe.revision==='number'&&safe.revision>0&&safe.syncedAt)safe.snapshotKey=createHash('sha256').update(JSON.stringify([REVENUE_DIAGNOSTIC_DOMAIN,trustedProperty,safe.revision,safe.syncedAt])).digest('hex').slice(0,24);
  console.info(JSON.stringify({event:'revenue_collection_chain',requestId,domain:REVENUE_DIAGNOSTIC_DOMAIN,propertyId:trustedProperty,interval:context?.interval??Math.floor(Date.now()/300000),elapsedMs:context?bounded(Date.now()-context.startedAt,300000):null,outcome,...safe}));
 }catch{/* A failed log sink never changes work, retries, persistence or response. */}
}
export function noteRevenueNotReached(propertyId:string,reason:string,error?:unknown,fields:Record<string,unknown>={}){const c=revenueTrace.getStore();if(c&&!c.collectorReached&&!c.skipLogged)emitRevenueDiagnostic(propertyId,'NOT_REACHED',{...fields,reason},error);}
export async function withRevenueCollectionTrace<T>(propertyId:string,run:()=>Promise<T>){
 return revenueTrace.run({propertyId,startedAt:Date.now(),interval:Math.floor(Date.now()/300000),collectorReached:false,skipLogged:false,events:0},async()=>{
  emitRevenueDiagnostic(propertyId,'NATIVE_ENTRY');
  try{return await run();}finally{const c=revenueTrace.getStore()!;if(!c.collectorReached&&!c.skipLogged)emitRevenueDiagnostic(propertyId,'NOT_REACHED',{reason:'BEFORE_COLLECTOR'});}
 });
}

/** Existing server diagnostics, correlated to a real producer slot. No source data. */
export function emitDobSupportingDiagnostics(interval:number,startedAt:string,ok:boolean,value:unknown){
 if(!Number.isSafeInteger(interval)||interval<0||!Number.isFinite(Date.parse(startedAt)))return;
 try{console.info(JSON.stringify({event:'canonical_supporting_refresh',requestId:requests.getStore()||randomUUID(),domain:'dob-birthday',interval,startedAt:new Date(startedAt).toISOString(),ok,...sanitizeSupportingFailures(value)}));}catch{/* Diagnostics never change execution or persistence. */}
}

/** Server-generated correlation only; no incoming identifiers or payloads are retained. */
export async function withCanonicalSourceRequest(run:()=>Promise<Response>){
 const requestId=randomUUID();
 return requests.run(requestId,async()=>{const response=await run();response.headers.set("x-houseos-source-request-id",requestId);return response});
}

const cloudbedsCategories:Record<string,string>={CLOUDBEDS_RATE_LIMITED:"CLOUDBEDS_RATE_LIMITED",CLOUDBEDS_UNAVAILABLE:"CLOUDBEDS_UPSTREAM_UNAVAILABLE",CLOUDBEDS_TIMEOUT:"CLOUDBEDS_TIMEOUT",CLOUDBEDS_AUTHENTICATION_FAILED:"CLOUDBEDS_AUTHENTICATION",CLOUDBEDS_UPSTREAM_UNAVAILABLE:"CLOUDBEDS_UPSTREAM_UNAVAILABLE",CLOUDBEDS_MALFORMED_RESPONSE:"CLOUDBEDS_MALFORMED_RESPONSE"};
const providerCodes=new Set(["SUPABASE_TIMEOUT","SUPABASE_ORIGIN_UNAVAILABLE","SUPABASE_NETWORK_FAILURE"]);
const storageStages=new Set<RefreshStage>(["CACHE_READ","CACHE_WRITE","CONFLICT_READ","CAS_RETRY"]);

/** Error messages, causes, arbitrary codes and provider payloads are never logged. */
export function refreshFailure(error:unknown,stage:RefreshStage,cas:CasOutcome){
 if(cas==="RETRY_CONFLICT")return{errorCategory:"CAS_CONFLICT",errorCode:"CANONICAL_CAS_CONFLICT"};
 if(error instanceof CloudbedsSourceError&&Object.hasOwn(cloudbedsCategories,error.code))return{errorCategory:cloudbedsCategories[error.code],errorCode:error.code};
 if(error instanceof ProviderUnavailableError&&providerCodes.has(error.code))return{errorCategory:error.code==="SUPABASE_TIMEOUT"?"STORAGE_TIMEOUT":"STORAGE_UNAVAILABLE",errorCode:error.code};
 if(storageStages.has(stage)){
  const data=(error as {data?:{code?:unknown}}|null)?.data;
  const code=data?.code;
  if(code==="40001"||code==="40P01")return{errorCategory:"STORAGE_CONCURRENCY",errorCode:code};
  if(code==="57014")return{errorCategory:"STORAGE_QUERY_CANCELED",errorCode:code};
 }
 if(stage==="RECONCILE"||stage==="SNAPSHOT_METADATA")return{errorCategory:"APPLICATION_EXCEPTION",errorCode:"CANONICAL_RECONCILIATION_FAILED"};
 return{errorCategory:"UNRESOLVED",errorCode:"UNKNOWN"};
}

export function canonicalRefreshTrace(domain:string,propertyId=''){
 if(domain!=="pms-today"&&domain!==REVENUE_DIAGNOSTIC_DOMAIN)return null;
 const requestId=requests.getStore()||randomUUID(),refreshId=randomUUID();
 let snapshot:Record<string,unknown>={};
 return{refreshId,snapshot(fields:Record<string,unknown>){snapshot=fields;},emit(fields:DiagnosticFields,joinedRefreshId?:string){
  if(domain===REVENUE_DIAGNOSTIC_DOMAIN){
   const outcome:RevenueOutcome=fields.errorCode?(fields.stage==='CACHE_READ'?'NOT_REACHED':fields.stage==='LOADER'?'COLLECTOR_REJECTED':'SAVE_FAILED'):fields.casOutcome==='ACCEPTED'||fields.casOutcome==='RETRY_ACCEPTED'||fields.casOutcome==='LATEST_REUSED'?'SAVED':'CANONICAL_STAGE';
   emitRevenueDiagnostic(propertyId,outcome,{...snapshot,reason:fields.stage==='CACHE_READ'?'CANONICAL_READ_FAILED':undefined,canonicalStage:fields.stage,freshness:fields.sourceFreshness,loaderAttempts:fields.loaderAttempts,casOutcome:fields.casOutcome,retryOutcome:fields.retryOutcome,errorCode:fields.errorCode,errorCategory:fields.errorCategory});
   return;
  }
  // Diagnostics must not turn a successful source read into an application failure.
  try{console.info(JSON.stringify({event:"canonical_source_refresh",requestId,refreshId:joinedRefreshId||refreshId,domain:"pms-today",...fields,cacheAgeMs:fields.cacheAgeMs!==null&&Number.isFinite(fields.cacheAgeMs)?Math.min(86_400_000,Math.max(0,Math.floor(fields.cacheAgeMs/1000)*1000)):null,loaderAttempts:Math.min(3,Math.max(0,fields.loaderAttempts))}))}catch{}
 }};
}
