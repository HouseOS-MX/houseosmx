import {cloudbedsFetch,cloudbedsBudgetActive,rejectCloudbedsBudgetAuthentication} from './cloudbeds-request';
import {supportingRequestDiagnostic,supportingRefreshFailed,providerCategory} from './supporting-refresh-outcome';

/** Shared PMS GET transport. Payloads/URLs/credentials never enter diagnostics. */
export async function cloudbedsOperationalRequest(endpoint:string,params:Record<string,string|number|boolean|undefined>,supporting=false,retryUpstream=false):Promise<unknown>{
 let diagnostic=supportingRequestDiagnostic(endpoint),observed=false,origin:'FRESH'|'COALESCED'='FRESH';
 const key=process.env.CLOUDBEDS_API_KEY?.trim();if(!key){if(supporting){diagnostic.configuration();supportingRefreshFailed();}throw new Error('CLOUDBEDS_API_KEY is not configured.');}
 const url=new URL('https://api.cloudbeds.com/api/v1.3/'+endpoint);for(const [k,v]of Object.entries(params))if(v!==undefined)url.searchParams.set(k,String(v));
 const controller=new AbortController(),timer=cloudbedsBudgetActive()?null:setTimeout(()=>controller.abort(),12_000);
 try{
  const response=await cloudbedsFetch(url,{cache:'no-store',...(!cloudbedsBudgetActive()?{signal:controller.signal}:{}),headers:{accept:'application/json','x-api-key':key,'X-PROPERTY-ID':process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'}},{retryUpstream,onCoalesced:()=>{origin='COALESCED';diagnostic=supportingRequestDiagnostic(endpoint,1,undefined,origin);},onAttempt:attempt=>{
   if(!supporting)return;observed=true;diagnostic=supportingRequestDiagnostic(endpoint,attempt.attempt,attempt.durationMs,origin);if(attempt.httpStatus!==null)diagnostic.response(attempt.httpStatus);if(attempt.category)diagnostic.transport(attempt.category);
  }});
  if(supporting)diagnostic.response(response.status);
  let payload:unknown;try{payload=await response.json()}catch(error){if(supporting)diagnostic.parsingFailure();throw error;}
  if(supporting)diagnostic.parsed(payload);
  if(supporting&&payload&&typeof payload!=='object')diagnostic.transport('INVALID_RESPONSE');
  if(payload&&typeof payload==='object'&&(payload as {success?:boolean}).success===false&&['AUTHENTICATION','CONNECTION_INACTIVE','PROPERTY_INACTIVE','PROPERTY_ACCESS_DENIED'].includes(providerCategory(payload)))rejectCloudbedsBudgetAuthentication();
  if(!response.ok||!payload||typeof payload!=='object'||(payload as {success?:boolean}).success===false)throw new Error('Cloudbeds operational source rejected the request or returned invalid data.');
  return payload;
 }catch(error){
  if(supporting){const safe=error as {httpStatus?:number;deferred?:boolean;category?:string};if(!observed){if(typeof safe?.httpStatus==='number')diagnostic.response(safe.httpStatus);if(safe?.deferred)diagnostic.deferred();else diagnostic.failure(error,safe?.category==='TIMEOUT');}supportingRefreshFailed();}
  throw error;
 }finally{if(timer!==null)clearTimeout(timer);}
}
