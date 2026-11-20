import {createHash} from 'node:crypto';
import {cloudbedsFetch,cloudbedsBudgetActive,cloudbedsCollectionScope,rejectCloudbedsBudgetAuthentication} from './cloudbeds-request';
import {supportingRequestDiagnostic,supportingRefreshFailed,providerCategory,captureSupportingRefresh,retainSupportingFailures,supportingFailureFromError} from './supporting-refresh-outcome';

type Observation={promise:Promise<unknown>;settled:boolean};
const observations=new WeakMap<object,Map<string,Observation>>();
const observedAt=new WeakMap<object,string>();
export const cloudbedsObservationTime=(payload:unknown)=>payload&&typeof payload==='object'?observedAt.get(payload):undefined;
function observationKey(endpoint:string,params:Record<string,string|number|boolean|undefined>){
 const credential=createHash('sha256').update(process.env.CLOUDBEDS_API_KEY||'').digest('hex');
 return JSON.stringify([credential,process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192',endpoint,Object.entries(params).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))]);
}
export function hasCloudbedsObservation(endpoint:string,params:Record<string,string|number|boolean|undefined>){const scope=cloudbedsCollectionScope();return Boolean(scope&&observations.get(scope)?.has(observationKey(endpoint,params)));}

/** Shared PMS GET transport. Payloads/URLs/credentials never enter diagnostics. */
export async function cloudbedsOperationalRequest(endpoint:string,params:Record<string,string|number|boolean|undefined>,supporting=false,retryUpstream=false,singleAttempt=false):Promise<unknown>{
 const scope=cloudbedsCollectionScope();
 // Only PMS guest/reservation observations, only inside this producer lifetime.
 // Financial/reporting requests and the next producer never share this cache.
 if(singleAttempt||!scope||!['getGuest','getReservation','getReservations'].includes(endpoint))return perform(endpoint,params,supporting,retryUpstream,singleAttempt);
 let cache=observations.get(scope);if(!cache){cache=new Map();observations.set(scope,cache);}
 const key=observationKey(endpoint,params),prior=cache.get(key);
 if(prior){const origin=prior.settled?'CACHED':'COALESCED';return prior.promise.then(value=>{retainSupportingFailures(summaries.get(value as object),origin);return value;},error=>{if(supporting){supportingRefreshFailed();retainSupportingFailures(supportingFailureFromError(error),origin);}throw error;});}
 const work=captureSupportingRefresh(()=>perform(endpoint,params,true,retryUpstream)).then(result=>{summaries.set(result.value as object,result);retainSupportingFailures(result);if(!result.succeeded&&supporting)supportingRefreshFailed();return result.value;},error=>{if(supporting){supportingRefreshFailed();retainSupportingFailures(supportingFailureFromError(error));}throw error;});
 const entry={promise:work,settled:false};cache.set(key,entry);
 try{return await work;}finally{entry.settled=true;}
}
const summaries=new WeakMap<object,Awaited<ReturnType<typeof captureSupportingRefresh>>>();
async function perform(endpoint:string,params:Record<string,string|number|boolean|undefined>,supporting:boolean,retryUpstream:boolean,singleAttempt=false):Promise<unknown>{
 let diagnostic=supportingRequestDiagnostic(endpoint),observed=false,origin:'FRESH'|'COALESCED'='FRESH';
 const key=process.env.CLOUDBEDS_API_KEY?.trim();if(!key){if(supporting){diagnostic.configuration();supportingRefreshFailed();}throw new Error('CLOUDBEDS_API_KEY is not configured.');}
 const url=new URL('https://api.cloudbeds.com/api/v1.3/'+endpoint);for(const [k,v]of Object.entries(params))if(v!==undefined)url.searchParams.set(k,String(v));
 const controller=new AbortController(),timer=cloudbedsBudgetActive()&&!singleAttempt?null:setTimeout(()=>controller.abort(),12_000);
 try{
  const response=await cloudbedsFetch(url,{cache:'no-store',...(!cloudbedsBudgetActive()||singleAttempt?{signal:controller.signal}:{}),headers:{accept:'application/json','x-api-key':key,'X-PROPERTY-ID':process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'}},{retryUpstream,singleAttempt,onCoalesced:()=>{origin='COALESCED';diagnostic=supportingRequestDiagnostic(endpoint,1,undefined,origin);},onAttempt:attempt=>{
   if(!supporting)return;observed=true;diagnostic=supportingRequestDiagnostic(endpoint,attempt.attempt,attempt.durationMs,origin);if(attempt.httpStatus!==null)diagnostic.response(attempt.httpStatus);if(attempt.category)diagnostic.transport(attempt.category);
  }});
  if(supporting)diagnostic.response(response.status);
  if(singleAttempt&&!response.ok){await response.body?.cancel();throw Object.assign(new Error('Cloudbeds single-attempt read failed.'),{httpStatus:response.status});}
  let payload:unknown;try{payload=await response.json()}catch(error){if(supporting)diagnostic.parsingFailure();throw error;}
  if(supporting)diagnostic.parsed(payload);
  if(supporting&&payload&&typeof payload!=='object')diagnostic.transport('INVALID_RESPONSE');
  if(payload&&typeof payload==='object'&&(payload as {success?:boolean}).success===false&&['AUTHENTICATION','CONNECTION_INACTIVE','PROPERTY_INACTIVE','PROPERTY_ACCESS_DENIED'].includes(providerCategory(payload)))rejectCloudbedsBudgetAuthentication();
  if(!response.ok||!payload||typeof payload!=='object'||(payload as {success?:boolean}).success===false)throw new Error('Cloudbeds operational source failure: request rejected or invalid data.');
  const root=payload as Record<string,unknown>,data=root.data&&typeof root.data==='object'&&!Array.isArray(root.data)?root.data as Record<string,unknown>:root;
  const identity=endpoint==='getGuest'?'guestID':endpoint==='getReservation'?'reservationID':null;
  if(identity&&params[identity]!=null&&data[identity]!=null&&String(data[identity])!==String(params[identity])||params.propertyID!=null&&data.propertyID!=null&&String(data.propertyID)!==String(params.propertyID)){
   if(supporting){diagnostic.transport('INVALID_RESPONSE');supportingRefreshFailed();}throw new Error('Cloudbeds observation identity mismatch.');
  }
  observedAt.set(payload,new Date().toISOString());
  return payload;
 }catch(error){
  if(supporting){const safe=error as {httpStatus?:number;deferred?:boolean;category?:string};if(!observed){if(typeof safe?.httpStatus==='number')diagnostic.response(safe.httpStatus);if(safe?.deferred)diagnostic.deferred();else diagnostic.failure(error,safe?.category==='TIMEOUT');}supportingRefreshFailed();}
  throw error;
 }finally{if(timer!==null)clearTimeout(timer);}
}
