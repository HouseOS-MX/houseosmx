import {SourceAuthorizationError} from "./client-security-context";
export const OVERVIEW_DOB_REFRESH_MS=10*60*1000;
export const OVERVIEW_DOB_POPULATION_REFRESH_MS=60*1000;

/** A late response must not replace a newer reconciled population/evidence pair. */
export function chooseDobCoverage<T extends {dobCoverage?:{populationAsOf:string|null;dobEvidenceAsOf:string|null;dobAttemptAsOf?:string|null}}>(current:T|undefined,incoming:T):T{
 if(!current)return incoming;
 for(const key of ['populationAsOf','dobEvidenceAsOf','dobAttemptAsOf'] as const){
  const prior=Date.parse(current.dobCoverage?.[key]??''),next=Date.parse(incoming.dobCoverage?.[key]??'');
  if(Number.isFinite(prior)&&(!Number.isFinite(next)||next<prior))return current;
 }
 return incoming;
}

let inFlight:Promise<unknown>|null=null;
let cached:{at:number;value:unknown}|null=null;

/** One same-tab Guest Intelligence read shared by the Overview and its bridges. */
export async function loadOverviewGuestIntelligence<T>():Promise<T>{
 if(cached&&Date.now()-cached.at<OVERVIEW_DOB_REFRESH_MS)return cached.value as T;
 if(inFlight)return inFlight as Promise<T>;
 const request=fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store",signal:AbortSignal.timeout(45000)}).then(async response=>{const body=await response.json() as {ok?:boolean};if(!response.ok||!body.ok)throw new Error("Guest intelligence unavailable");cached={at:Date.now(),value:body};return body;});
 inFlight=request;try{return await request as T}finally{if(inFlight===request)inFlight=null}
}

let retainedPending:Promise<unknown>|null=null;
export async function loadRetainedOverviewGuests<T>():Promise<T>{
 if(retainedPending)return retainedPending as Promise<T>;
 const work=fetch("/api/integrations/cloudbeds/guest-intelligence?view=retained",{cache:"no-store",signal:AbortSignal.timeout(15000)}).then(async r=>{if(!r.ok)throw new Error("No retained guest truth");return r.json()});
 retainedPending=work;try{return await work as T}finally{if(retainedPending===work)retainedPending=null}
}

/** Guest page reads are owned by one verified access lifetime, never the Overview payload cache. */
export function createGuestIntelligenceSessionReader(){
 const controller=new AbortController();
 let full:Promise<unknown>|null=null,retained:Promise<unknown>|null=null;
 const read=<T,>(summary:boolean):Promise<T>=>{
  if(controller.signal.aborted)return Promise.reject(new DOMException("Session changed","AbortError"));
  const pending=summary?retained:full;if(pending)return pending as Promise<T>;
  const work=fetch("/api/integrations/cloudbeds/guest-intelligence"+(summary?"?view=retained":""),{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(summary?15000:45000)])}).then(async response=>{
   const body=await response.json() as {ok?:boolean};if(response.status===401||response.status===403)throw new SourceAuthorizationError(response.status);if(!response.ok||!body.ok)throw Error("Guest intelligence unavailable");return body;
  });
  if(summary)retained=work;else full=work;
  return work.finally(()=>{if(summary&&retained===work)retained=null;if(!summary&&full===work)full=null;}) as Promise<T>;
 };
 return{full:<T,>()=>read<T>(false),retained:<T,>()=>read<T>(true),dispose:()=>controller.abort()};
}
