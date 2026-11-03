import {AsyncLocalStorage} from 'node:async_hooks';

export type SupportingEndpoint='getGuest'|'getReservation'|'getGuestsByFilter'|'getReservations'|'UNKNOWN';
export type SupportingFailureCategory='AUTHENTICATION'|'RATE_LIMITED'|'UPSTREAM_UNAVAILABLE'|'HTTP_ERROR'|'PROVIDER_ERROR'|'UNKNOWN'|'CONNECTION_INACTIVE'|'PROPERTY_INACTIVE'|'PROPERTY_ACCESS_DENIED'|'DEFERRED'|'CANCELLED'|'DEADLINE_EXCEEDED'|'TIMEOUT'|'NETWORK'|'INVALID_RESPONSE'|'PARSE_FAILURE'|'CONFIGURATION'|'NOT_RETAINED';
export type SupportingFailureOrigin='FRESH'|'CACHED'|'COALESCED';
export type SupportingRequestFailure={endpoint:SupportingEndpoint;httpStatus:number|null;category:SupportingFailureCategory;durationMs:number|null;attemptCount:number|null;origin:SupportingFailureOrigin;occurrences:number};
export type SupportingFailureSummary={failures:SupportingRequestFailure[];truncated:boolean};
const endpoints=new Set(['getGuest','getReservation','getGuestsByFilter','getReservations']);
const categories=new Set(['AUTHENTICATION','RATE_LIMITED','UPSTREAM_UNAVAILABLE','HTTP_ERROR','PROVIDER_ERROR','UNKNOWN','CONNECTION_INACTIVE','PROPERTY_INACTIVE','PROPERTY_ACCESS_DENIED','DEFERRED','CANCELLED','DEADLINE_EXCEEDED','TIMEOUT','NETWORK','INVALID_RESPONSE','PARSE_FAILURE','CONFIGURATION','NOT_RETAINED']);
const origins=new Set(['FRESH','CACHED','COALESCED']);
export const SUPPORTING_FAILURE_LIMIT=16;
type Execution={failed:boolean;diagnostics:SupportingFailureSummary};
const execution=new AsyncLocalStorage<Execution>();
const thrown=new WeakMap<object,SupportingFailureSummary>();
const responses=new WeakMap<object,SupportingRequestFailure>();
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object';
const bounded=(v:unknown,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?Math.min(max,Math.round(v)):null;

/** Reconstruct every retained/logged field. Never spread provider/cache/error data. */
export function sanitizeSupportingFailures(value:unknown,origin?:SupportingFailureOrigin):SupportingFailureSummary{
 const row=object(value)?value:{},input=Array.isArray(row.failures)?row.failures:[],failures:SupportingRequestFailure[]=[];
 for(const raw of input.slice(0,SUPPORTING_FAILURE_LIMIT)){
  if(!object(raw))continue;
  failures.push({endpoint:endpoints.has(String(raw.endpoint))?raw.endpoint as SupportingEndpoint:'UNKNOWN',httpStatus:typeof raw.httpStatus==='number'&&Number.isInteger(raw.httpStatus)&&raw.httpStatus>=100&&raw.httpStatus<=599?raw.httpStatus:null,category:categories.has(String(raw.category))?raw.category as SupportingFailureCategory:'NOT_RETAINED',durationMs:bounded(raw.durationMs,240_000),attemptCount:bounded(raw.attemptCount,3),origin:origin??(origins.has(String(raw.origin))?raw.origin as SupportingFailureOrigin:'FRESH'),occurrences:Math.max(1,bounded(raw.occurrences,10_000)??1)});
 }
 return{failures,truncated:row.truncated===true||input.length>SUPPORTING_FAILURE_LIMIT};
}
export const unknownSupportingFailure=(origin:SupportingFailureOrigin):SupportingFailureSummary=>({failures:[{endpoint:'UNKNOWN',httpStatus:null,category:'NOT_RETAINED',durationMs:null,attemptCount:null,origin,occurrences:1}],truncated:false});
function append(summary:SupportingFailureSummary,item:SupportingRequestFailure){
 const same=summary.failures.find(f=>f.endpoint===item.endpoint&&f.httpStatus===item.httpStatus&&f.category===item.category&&f.origin===item.origin&&f.attemptCount===item.attemptCount);
 if(same){const total=same.occurrences+item.occurrences;same.occurrences=Math.min(10_000,total);if(total>10_000)summary.truncated=true;if(item.durationMs!==null)same.durationMs=Math.max(same.durationMs??0,item.durationMs);return;}
 if(summary.failures.length<SUPPORTING_FAILURE_LIMIT)summary.failures.push({...item});else summary.truncated=true;
}
export function retainSupportingFailures(value:unknown,origin?:SupportingFailureOrigin){
 const current=execution.getStore();if(!current)return;
 const summary=sanitizeSupportingFailures(value,origin);for(const item of summary.failures)append(current.diagnostics,item);current.diagnostics.truncated ||= summary.truncated;
}
// Outcome classification remains independent of instrumentation.
export function supportingRefreshFailed(){const current=execution.getStore();if(current)current.failed=true;}
export function supportingFailureFromError(error:unknown){return object(error)?thrown.get(error):undefined;}
export async function captureSupportingRefresh<T>(run:()=>Promise<T>){
 const current:Execution={failed:false,diagnostics:{failures:[],truncated:false}};
 return execution.run(current,async()=>{
  try{return{value:await run(),succeeded:!current.failed,...sanitizeSupportingFailures(current.diagnostics)};}
  catch(error){if(object(error))thrown.set(error,sanitizeSupportingFailures(current.diagnostics));throw error;}
 });
}
const httpCategory=(status:number):SupportingFailureCategory=>status===401||status===403?'AUTHENTICATION':status===429?'RATE_LIMITED':status>=500?'UPSTREAM_UNAVAILABLE':'HTTP_ERROR';
export function providerCategory(payload:unknown):SupportingFailureCategory{
 const row=object(payload)?payload:{},error=object(row.error)?row.error:{};
 // Exact code allowlist only. Never inspect or retain arbitrary provider messages.
 const code=row.code??row.errorCode??error.code;
 if([401,403,'401','403','UNAUTHORIZED','FORBIDDEN','INVALID_API_KEY','AUTHENTICATION_FAILED'].includes(code as never))return'AUTHENTICATION';
 if([429,'429','RATE_LIMITED','TOO_MANY_REQUESTS'].includes(code as never))return'RATE_LIMITED';
 // Exact documented cases only; the message and any property details never leave this function.
 const message=typeof row.message==='string'?row.message.trim():'';
 if(message==='User who approved this connection is not active anymore')return'CONNECTION_INACTIVE';
 if(message.startsWith('Your request could not be fully completed. The property(ies) you are accessing have an invalid status. See details: '))return'PROPERTY_INACTIVE';
 if(message==="None of the included property id's match the access_token user's property id")return'PROPERTY_ACCESS_DENIED';
 return'UNKNOWN';
}
/** Observer only: no request, retry, delay, outcome or parsing-policy decisions. */
export function supportingRequestDiagnostic(endpoint:string,attemptCount=1,durationMs?:number,origin:SupportingFailureOrigin='FRESH'){
 const started=performance.now();let status:number|null=null,recorded=false;
 const metadata=(category:SupportingFailureCategory):SupportingRequestFailure=>({endpoint:endpoints.has(endpoint)?endpoint as SupportingEndpoint:'UNKNOWN',httpStatus:status,category,durationMs:Math.min(240_000,Math.max(0,Math.round(durationMs??performance.now()-started))),attemptCount,origin,occurrences:1});
 const report=(category:SupportingFailureCategory)=>{if(recorded)return;recorded=true;retainSupportingFailures({failures:[metadata(category)],truncated:false});};
 return{
  response(value:number){status=value;},
  parsed(payload:unknown){if(object(payload))responses.set(payload,metadata('INVALID_RESPONSE'));if(status!==null&&(status<200||status>=300))return;if(!payload)report('INVALID_RESPONSE');else if(object(payload)&&payload.success===false)report(providerCategory(payload));},
  parsingFailure(){report(status!==null&&(status<200||status>=300)?httpCategory(status):'PARSE_FAILURE');},
  failure(error?:unknown,timedOut=false){report(timedOut?'TIMEOUT':status!==null&&(status<200||status>=300)?httpCategory(status):error instanceof SyntaxError?'PARSE_FAILURE':'NETWORK');},
  transport(category:SupportingFailureCategory){report(categories.has(category)?category:'UNKNOWN');},
  configuration(){if(recorded)return;recorded=true;retainSupportingFailures({failures:[{...metadata('CONFIGURATION'),attemptCount:0}],truncated:false});},
  deferred(){if(recorded)return;recorded=true;retainSupportingFailures({failures:[{...metadata('DEFERRED'),httpStatus:null,attemptCount:0}],truncated:false});},
 };
}
export function supportingInvalidResponse(endpoint:SupportingEndpoint,payload:unknown){
 if(!payload||object(payload)&&payload.success===false)return; // Already observed by the request parser.
 const previous=object(payload)?responses.get(payload):undefined;
 retainSupportingFailures({failures:[previous??{endpoint,httpStatus:null,category:'INVALID_RESPONSE',durationMs:null,attemptCount:null,origin:'FRESH',occurrences:1}],truncated:false});
}
