import {createHash} from "node:crypto";
import {AsyncLocalStorage,AsyncResource} from 'node:async_hooks';
import {liveSourceRefreshAllowed} from './live-source-policy';
export type CloudbedsFailureCategory="RATE_LIMITED"|"TIMEOUT"|"AUTHENTICATION"|"UPSTREAM_UNAVAILABLE"|"MALFORMED_RESPONSE"|"UNKNOWN";
export class CloudbedsSourceError extends Error{
 constructor(readonly code:string,readonly category:CloudbedsFailureCategory,message:string,readonly responseStatus=503,readonly retryAfter=0){super(message);this.name="CloudbedsSourceError";}
}
export class CloudbedsUnavailableError extends CloudbedsSourceError{
 constructor(retryAfter=0,rateLimited=true){super(rateLimited?"CLOUDBEDS_RATE_LIMITED":"CLOUDBEDS_UNAVAILABLE",rateLimited?"RATE_LIMITED":"UPSTREAM_UNAVAILABLE",rateLimited?"Cloudbeds is rate-limited. Required source truth is unavailable; retry shortly.":"Authoritative Cloudbeds source truth is unavailable. No complete result can be confirmed.",503,retryAfter);}
}
export const cloudbedsMalformedResponse=(message="Cloudbeds returned a malformed response.")=>new CloudbedsSourceError("CLOUDBEDS_MALFORMED_RESPONSE","MALFORMED_RESPONSE",message,502);
type Attempt={attempt:number;httpStatus:number|null;durationMs:number;category?:'RATE_LIMITED'|'TIMEOUT'|'NETWORK'|'AUTHENTICATION'|'UPSTREAM_UNAVAILABLE'|'CANCELLED'|'DEADLINE_EXCEEDED'};
type Observer={onAttempt?:(attempt:Attempt)=>void;onCoalesced?:()=>void;retryUpstream?:boolean};
type BudgetOptions={maxAttempts?:number;runtimeMs?:number;gapMs?:number;cooldownUntil?:string;rememberCooldown?:(until:string)=>Promise<void>};
type Budget={attempts:number;maxAttempts:number;deadline:number;gapMs:number;nextStart:number;cooldown:number;tail:Promise<unknown>;pending:Map<string,{promise:Promise<Response>;observers:Set<Observer>}>;groups:Set<string>;optionalDenials:Set<string>;blocked:'AUTHENTICATION'|'COORDINATION_FAILED'|null;stop:AbortController;closed:boolean;rememberCooldown?:BudgetOptions['rememberCooldown']};
const budgets=new AsyncLocalStorage<Budget>();
const optionalReads=new AsyncLocalStorage<boolean>();
const committedHistory=new AsyncLocalStorage<Budget>();
/** Only the native producer's tail, after its durable core, Revenue and horizon
 * saves, may spend the remaining CURRENT allowance on sequential history reads.
 * The original queue, ownership, cancellation and deadline still apply. */
export function withCommittedRevenueGuestHistory<T>(run:()=>Promise<T>){
 const budget=budgets.getStore();
 if(!budget||budget.closed||!liveSourceRefreshAllowed('CLOUDBEDS'))throw new Error('Committed history requires the active shared producer.');
 return committedHistory.run(budget,run);
}
export const committedRevenueGuestHistoryActive=()=>Boolean(budgets.getStore()&&committedHistory.getStore()===budgets.getStore());
export const returningGuestHistoryAllowed=()=>cloudbedsEnrichmentAllowed(committedRevenueGuestHistoryActive()?'CURRENT':'SECONDARY');
/** Supporting reports retain the same queue/deadline but cannot revoke PMS authority. */
export const withOptionalCloudbedsReads=<T>(run:()=>Promise<T>)=>optionalReads.run(true,run);
/** Opaque lifetime for sharing a bulk read within the existing producer budget. */
export const cloudbedsCollectionScope=():object|undefined=>budgets.getStore();
export const cloudbedsBudgetActive=()=>Boolean(budgets.getStore());
/** Read-only admission proof; never creates, extends or resets the shared budget. */
export function cloudbedsBudgetOpen(){const b=budgets.getStore();return Boolean(b&&!b.closed&&!b.stop.signal.aborted&&!b.blocked&&Date.now()<b.deadline&&b.attempts+b.pending.size<b.maxAttempts);}
/** Admission before optional work is queued. Leave room for every already queued
 * request's existing 12-second timeout plus durable completion. A rejected
 * admission is unobserved coverage, not a provider request or a provider error. */
export function cloudbedsEnrichmentAllowed(priority:'CURRENT'|'SECONDARY'|'BIRTHDAY_HORIZON'='CURRENT'){
 const b=budgets.getStore();if(!b)return true;
 if(b.blocked==='AUTHENTICATION')throw new CloudbedsSourceError('CLOUDBEDS_AUTHENTICATION_FAILED','AUTHENTICATION','Cloudbeds credentials were rejected.');
 if(b.blocked==='COORDINATION_FAILED')throw deferred('COORDINATION_FAILED');
 if(b.closed||b.stop.signal.aborted)throw deferred('DEADLINE_EXCEEDED');
 const reserve=priority==='SECONDARY'?60_000:priority==='BIRTHDAY_HORIZON'?30_000:15_000;
 return b.attempts+b.pending.size<b.maxAttempts&&Math.max(Date.now(),b.nextStart,b.cooldown)+12_000*(b.pending.size+1)+reserve<b.deadline;
}
export function rejectCloudbedsBudgetAuthentication(){const b=budgets.getStore();if(b&&!optionalReads.getStore())b.blocked='AUTHENTICATION';}
/** The existing durable producer lease owns this one budget across every phase.
 * One queue (not one pool per helper); no database read on the request path. */
export function withCloudbedsRequestBudget<T>(run:()=>Promise<T>,options:BudgetOptions={}){
 if(budgets.getStore())return run();
 const until=Date.parse(options.cooldownUntil??'');
 const b:Budget={attempts:0,maxAttempts:Math.min(600,Math.max(1,options.maxAttempts??600)),deadline:Date.now()+Math.min(210_000,Math.max(1,options.runtimeMs??210_000)),gapMs:Math.max(250,options.gapMs??250),nextStart:0,cooldown:Number.isFinite(until)?until:0,tail:Promise.resolve(),pending:new Map(),groups:new Set(),optionalDenials:new Set(),blocked:null,stop:new AbortController(),closed:false,rememberCooldown:options.rememberCooldown};
 return budgets.run(b,async()=>{const timer=setTimeout(()=>b.stop.abort(),Math.max(0,b.deadline-Date.now()));try{return await run();}finally{b.closed=true;b.stop.abort();clearTimeout(timer);await b.tail.catch(()=>{});for(const group of b.groups)if(activeCredentialBudgets.get(group)===b)activeCredentialBudgets.delete(group);}});
}
function deferred(reason:'BUDGET_EXHAUSTED'|'DEADLINE_EXCEEDED'|'CANCELLED'|'COORDINATION_FAILED'){
 return Object.assign(new CloudbedsSourceError('CLOUDBEDS_'+reason,'UNKNOWN','Cloudbeds refresh deferred; authoritative confirmation is unavailable.'),{deferred:true,reason,httpStatus:null,attemptCount:0});
}
async function pause(ms:number,signal?:AbortSignal|null){
 if(signal?.aborted)throw deferred('CANCELLED');
 await new Promise<void>((resolve,reject)=>{const done=()=>{signal?.removeEventListener('abort',abort);resolve();},timer=setTimeout(done,ms),abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(deferred('CANCELLED'));};signal?.addEventListener('abort',abort,{once:true});});
}
async function budgetFetch(b:Budget,url:URL,init:RequestInit,observer:Observer):Promise<Response>{
 if(init.signal?.aborted)throw deferred('CANCELLED');
 // Each coalesced consumer keeps its own supporting-attempt diagnostic context.
 observer={...observer,...(observer.onAttempt?{onAttempt:AsyncResource.bind(observer.onAttempt)}:{})};
 const headers=new Headers(init.headers),group=credentialGroup(url,headers),optional=optionalReads.getStore()===true,authority=group+':'+url.pathname;
 const canonical=new URL(url);canonical.searchParams.sort();const property=canonical.searchParams.get('propertyID')??canonical.searchParams.get('propertyIDs')??headers.get('x-property-id')??'';const body=typeof init.body==='string'?createHash('sha256').update(init.body).digest('hex'):'';const key=group+':'+property+':'+(init.method??'GET')+':'+canonical.href+':'+body;
 const existing=b.pending.get(key);if(existing){existing.observers.add(observer);observer.onCoalesced?.();return(await existing.promise).clone();}
 const observers=new Set([observer]),notify=(attempt:Attempt)=>{for(const listener of observers)try{listener.onAttempt?.(attempt)}catch{/* Diagnostics never change provider outcomes. */}};
 const work=b.tail.catch(()=>{}).then(async()=>{
  for(let attempt=1;attempt<=3;attempt++){
   if(optional&&b.optionalDenials.has(authority))throw Object.assign(new CloudbedsSourceError('CLOUDBEDS_AUTHENTICATION_FAILED','AUTHENTICATION','Cloudbeds report authority was rejected.'),{httpStatus:null,attemptCount:0,deferred:true});
   if(b.blocked==='AUTHENTICATION')throw Object.assign(new CloudbedsSourceError('CLOUDBEDS_AUTHENTICATION_FAILED','AUTHENTICATION','Cloudbeds credentials were rejected.'),{httpStatus:null,attemptCount:0,deferred:true});
   if(b.blocked==='COORDINATION_FAILED')throw deferred('COORDINATION_FAILED');
   if(b.closed)throw deferred('CANCELLED');
   if(init.signal?.aborted)throw deferred('CANCELLED');
   if(b.attempts>=b.maxAttempts)throw deferred('BUDGET_EXHAUSTED');
   const eligible=Math.max(b.nextStart,b.cooldown,cooldown.get(group)??0),now=Date.now();
   if(Math.max(now,eligible)>=b.deadline)throw deferred('DEADLINE_EXCEEDED');
   if(eligible>now)await pause(eligible-now,AbortSignal.any([b.stop.signal,...(init.signal?[init.signal]:[])]));
   // A preceding HTTP-200 rejection may be classified while this caller waits.
   if(b.blocked==='AUTHENTICATION')throw Object.assign(new CloudbedsSourceError('CLOUDBEDS_AUTHENTICATION_FAILED','AUTHENTICATION','Cloudbeds credentials were rejected.'),{httpStatus:null,attemptCount:0,deferred:true});
   if(b.blocked==='COORDINATION_FAILED')throw deferred('COORDINATION_FAILED');
   if(b.closed)throw deferred('CANCELLED');
   if(init.signal?.aborted)throw deferred('CANCELLED');
   if(Date.now()>=b.deadline)throw deferred('DEADLINE_EXCEEDED');
   b.attempts++;b.nextStart=Date.now()+b.gapMs;
   const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,Math.min(12_000,b.deadline-Date.now()));init.signal?.addEventListener('abort',abort,{once:true});b.stop.signal.addEventListener('abort',abort,{once:true});
   const started=performance.now();let response:Response;
   try{const raw=await fetch(url,{...init,signal:controller.signal});const body=await raw.arrayBuffer();response=new Response([204,205,304].includes(raw.status)?null:body,{status:raw.status,statusText:raw.statusText,headers:raw.headers});}
   catch{const category=init.signal?.aborted||b.closed?'CANCELLED':Date.now()>=b.deadline?'DEADLINE_EXCEEDED':controller.signal.aborted?'TIMEOUT':'NETWORK';notify({attempt,httpStatus:null,durationMs:Math.round(performance.now()-started),category});throw Object.assign(new CloudbedsSourceError(category==='TIMEOUT'?'CLOUDBEDS_TIMEOUT':'CLOUDBEDS_UNAVAILABLE',category==='TIMEOUT'?'TIMEOUT':'UPSTREAM_UNAVAILABLE','Cloudbeds request did not complete.'),{httpStatus:null,attemptCount:attempt,diagnosticReported:true,reason:category});}
   finally{clearTimeout(timer);init.signal?.removeEventListener('abort',abort);b.stop.signal.removeEventListener('abort',abort);}
   const status=response.status,category=status===429?'RATE_LIMITED':status===401||status===403?'AUTHENTICATION':status>=500?'UPSTREAM_UNAVAILABLE':undefined;
   notify({attempt,httpStatus:status,durationMs:Math.round(performance.now()-started),...(category?{category}:{})});
   if(status===401||status===403){if(optional)b.optionalDenials.add(authority);else b.blocked='AUTHENTICATION';throw Object.assign(new CloudbedsSourceError('CLOUDBEDS_AUTHENTICATION_FAILED','AUTHENTICATION','Cloudbeds credentials were rejected.'),{httpStatus:status,attemptCount:attempt,diagnosticReported:true});}
   if(status>=500&&observer.retryUpstream&&attempt<3){b.nextStart=Math.max(b.nextStart,Date.now()+250*2**(attempt-1));continue;}
   if(status!==429)return response;
   // Never retry before Retry-After. Positive jitter also spaces concurrent jobs.
   const wait=Math.max(delayMs(response.headers.get('retry-after')),1000*2**(attempt-1))+100+Math.floor(Math.random()*151);
   b.cooldown=Math.max(b.cooldown,Date.now()+wait);
   cooldown.set(group,b.cooldown);
   try{await b.rememberCooldown?.(new Date(b.cooldown).toISOString());}catch{b.blocked='COORDINATION_FAILED';throw deferred('COORDINATION_FAILED');}
   if(attempt===3||b.cooldown>=b.deadline)throw Object.assign(new CloudbedsUnavailableError(Math.max(1,Math.ceil((b.cooldown-Date.now())/1000))),{httpStatus:429,attemptCount:attempt,diagnosticReported:true});
  }
  throw new CloudbedsUnavailableError();
 });
 b.tail=work;b.pending.set(key,{promise:work,observers});try{return(await work).clone()}finally{if(b.pending.get(key)?.promise===work)b.pending.delete(key);}
}
const pending=new Map<string,Promise<Response>>();
const cooldown=new Map<string,number>();
const activeCredentialBudgets=new Map<string,Budget>();
/** Existing report/query POSTs are reads, not financial mutations. Only these
 * server-owned read shapes may share the producer's existing deadline/queue.
 * Outside a producer budget, retain the caller's original fetch behavior. */
export async function cloudbedsProducerReadFetch(input:string|URL,init:RequestInit):Promise<Response>{
 const url=new URL(input),method=init.method??'GET';
 if(url.origin!=='https://api.cloudbeds.com')throw new Error('Unsupported Cloudbeds read origin.');
 if(method!=='GET'){
  const accounting=url.pathname==='/accounting/v1.0/transactions',report=/^\/datainsights\/v1\.1\/(?:stock_reports\/\d+\/query\/summary|reports\/query\/summary)$/.test(url.pathname);
  let body:Record<string,unknown>|null=null;try{const parsed=JSON.parse(typeof init.body==='string'?init.body:'null');if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))body=parsed}catch{/* invalid read shape */}
  const keys=accounting?['filters','pageToken','limit','sort']:['property_ids','dataset_id','columns','group_rows','group_columns','custom_cdfs','filters','sort','settings','periods','formats','comparisons'];
  if(method!=='POST'||!body||(!accounting&&!report)||(accounting?!('filters' in body):!('property_ids' in body))||Object.keys(body).some(key=>!keys.includes(key)))throw new Error('Unsupported Cloudbeds report read.');
 }
 const headers=new Headers(init.headers),group=credentialGroup(url,headers),budget=activeCredentialBudgets.get(group)??budgets.getStore();
 if(!budget)return fetch(input,init);
 activeCredentialBudgets.set(group,budget);budget.groups.add(group);return budgetFetch(budget,url,init,{});
}
function credentialGroup(url:URL,headers:Headers){return url.origin+':'+createHash('sha256').update(headers.get('x-api-key')??headers.get('authorization')??'').digest('hex');}
function delayMs(value:string|null){if(!value)return 250;const seconds=Number(value);return Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(value)-Date.now())||250;}
/** In-flight GET coalescing only: never reuse a completed/stale financial response. */
export async function cloudbedsFetch(url:URL,init:RequestInit,observer:Observer={}):Promise<Response>{
 if(init.method&&init.method!=="GET")throw new Error("Cloudbeds read helper accepts GET only.");
 const headers=new Headers(init.headers),group=credentialGroup(url,headers),budget=activeCredentialBudgets.get(group)??budgets.getStore();
 if(budget){activeCredentialBudgets.set(group,budget);budget.groups.add(group);return budgetFetch(budget,url,init,observer);}
 const key=`${group}:${headers.get('x-property-id')??''}:${url.href}`;
 const existing=pending.get(key);if(existing)return(await existing).clone();
 const run=async()=>{
  const until=cooldown.get(group)||0;if(until>Date.now())throw new CloudbedsUnavailableError(Math.ceil((until-Date.now())/1000));
  cooldown.delete(group);
  for(let attempt=0;attempt<3;attempt++){
   const started=performance.now();let response:Response;try{response=await fetch(url,init);}catch(error){const timedOut=error instanceof Error&&(error.name==='AbortError'||error.name==='TimeoutError');observer.onAttempt?.({attempt:attempt+1,httpStatus:null,durationMs:Math.round(performance.now()-started),category:timedOut?'TIMEOUT':'NETWORK'});if(timedOut)throw new CloudbedsSourceError("CLOUDBEDS_TIMEOUT","TIMEOUT","Cloudbeds request timed out before authoritative truth was available.",504);throw new CloudbedsUnavailableError(0,false);}
   observer.onAttempt?.({attempt:attempt+1,httpStatus:response.status,durationMs:Math.round(performance.now()-started),...(response.status===429?{category:'RATE_LIMITED' as const}:response.status===401||response.status===403?{category:'AUTHENTICATION' as const}:response.status>=500?{category:'UPSTREAM_UNAVAILABLE' as const}:{})});
   if(response.status===401||response.status===403){await response.body?.cancel();throw Object.assign(new CloudbedsSourceError("CLOUDBEDS_AUTHENTICATION_FAILED","AUTHENTICATION","Cloudbeds rejected the configured integration credentials.",502),{httpStatus:response.status});}
   if(response.status>=500){await response.body?.cancel();if(observer.retryUpstream&&attempt<2){await pause(250*(attempt+1),init.signal);continue;}throw new CloudbedsSourceError("CLOUDBEDS_UPSTREAM_UNAVAILABLE","UPSTREAM_UNAVAILABLE",`Cloudbeds upstream service failed (${response.status}).`,503);}
   if(response.status!==429)return response;
   const wait=Math.max(delayMs(response.headers.get("retry-after")),250*2**attempt);
   cooldown.set(group,Date.now()+wait);await response.body?.cancel();
   if(attempt===2||wait>2000)throw new CloudbedsUnavailableError(Math.max(1,Math.ceil(wait/1000)));
   await new Promise(resolve=>setTimeout(resolve,wait));
  }
  throw new CloudbedsUnavailableError();
 };
 const work=run();pending.set(key,work);
 try{return(await work).clone();}finally{pending.delete(key);}
}
export function cloudbedsFailureResponse(error:unknown,fallbackMessage?:string){
 const known=error instanceof CloudbedsSourceError?error:null;
 if(!known&&!fallbackMessage)return null;
 const category=known?.category??"UNKNOWN";
 return Response.json({ok:false,source:"cloudbeds",sourceStatus:category==="RATE_LIMITED"?"RATE_LIMITED":category==="TIMEOUT"?"TIMEOUT":category==="AUTHENTICATION"?"AUTHENTICATION_FAILED":category==="MALFORMED_RESPONSE"?"MALFORMED_RESPONSE":category==="UPSTREAM_UNAVAILABLE"?"UNAVAILABLE":"UNKNOWN",code:known?.code??"CLOUDBEDS_UNKNOWN_FAILURE",error:known?.message??fallbackMessage},{status:known?.responseStatus??502,headers:{"cache-control":"no-store",...(known?.retryAfter?{"retry-after":String(known.retryAfter)}:{})}});
}

