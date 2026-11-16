import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {CloudbedsSourceError} from "./cloudbeds-request";
import {ProviderUnavailableError} from "./provider-errors";
import {sanitizeSupportingFailures} from './supporting-refresh-outcome';

export type RefreshStage="CACHE_READ"|"CACHE_HIT"|"COALESCED"|"LOADER"|"RECONCILE"|"SNAPSHOT_METADATA"|"CACHE_WRITE"|"CONFLICT_READ"|"CAS_RETRY";
export type CasOutcome="NOT_ATTEMPTED"|"ACCEPTED"|"CONFLICT"|"LATEST_REUSED"|"RETRY_ACCEPTED"|"RETRY_CONFLICT";
export type NewerSnapshot="YES"|"NO"|"UNKNOWN";
type DiagnosticFields={stage:RefreshStage;sourceFreshness:"LIVE"|"STALE"|"UNAVAILABLE";cacheAgeMs:number|null;loaderAttempts:number;retryOutcome:"NOT_NEEDED"|"SUCCEEDED"|"FAILED"|"EXHAUSTED";casOutcome:CasOutcome;newerConfirmedSnapshot:NewerSnapshot;errorCategory?:string;errorCode?:string};
const requests=new AsyncLocalStorage<string>();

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

export function canonicalRefreshTrace(domain:string){
 if(domain!=="pms-today")return null;
 const requestId=requests.getStore()||randomUUID(),refreshId=randomUUID();
 return{refreshId,emit(fields:DiagnosticFields,joinedRefreshId?:string){
  // Diagnostics must not turn a successful source read into an application failure.
  try{console.info(JSON.stringify({event:"canonical_source_refresh",requestId,refreshId:joinedRefreshId||refreshId,domain:"pms-today",...fields,cacheAgeMs:fields.cacheAgeMs!==null&&Number.isFinite(fields.cacheAgeMs)?Math.min(86_400_000,Math.max(0,Math.floor(fields.cacheAgeMs/1000)*1000)):null,loaderAttempts:Math.min(3,Math.max(0,fields.loaderAttempts))}))}catch{}
 }};
}
