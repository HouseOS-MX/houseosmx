import {createHash} from "node:crypto";
export type CloudbedsFailureCategory="RATE_LIMITED"|"TIMEOUT"|"AUTHENTICATION"|"UPSTREAM_UNAVAILABLE"|"MALFORMED_RESPONSE"|"UNKNOWN";
export class CloudbedsSourceError extends Error{
 constructor(readonly code:string,readonly category:CloudbedsFailureCategory,message:string,readonly responseStatus=503,readonly retryAfter=0){super(message);this.name="CloudbedsSourceError";}
}
export class CloudbedsUnavailableError extends CloudbedsSourceError{
 constructor(retryAfter=0,rateLimited=true){super(rateLimited?"CLOUDBEDS_RATE_LIMITED":"CLOUDBEDS_UNAVAILABLE",rateLimited?"RATE_LIMITED":"UPSTREAM_UNAVAILABLE",rateLimited?"Cloudbeds is rate-limited. Required source truth is unavailable; retry shortly.":"Authoritative Cloudbeds source truth is unavailable. No complete result can be confirmed.",503,retryAfter);}
}
export const cloudbedsMalformedResponse=(message="Cloudbeds returned a malformed response.")=>new CloudbedsSourceError("CLOUDBEDS_MALFORMED_RESPONSE","MALFORMED_RESPONSE",message,502);
const pending=new Map<string,Promise<Response>>();
const cooldown=new Map<string,number>();
function delayMs(value:string|null){if(!value)return 250;const seconds=Number(value);return Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(value)-Date.now())||250;}
/** In-flight GET coalescing only: never reuse a completed/stale financial response. */
export async function cloudbedsFetch(url:URL,init:RequestInit):Promise<Response>{
 if(init.method&&init.method!=="GET")throw new Error("Cloudbeds read helper accepts GET only.");
 const headers=new Headers(init.headers),identity=createHash("sha256").update(JSON.stringify([...headers.entries()].sort())).digest("hex");
 const group=`${url.origin}:${identity}`,key=`${group}:${url.href}`;
 const existing=pending.get(key);if(existing)return(await existing).clone();
 const run=async()=>{
  const until=cooldown.get(group)||0;if(until>Date.now())throw new CloudbedsUnavailableError(Math.ceil((until-Date.now())/1000));
  cooldown.delete(group);
  for(let attempt=0;attempt<3;attempt++){
   let response:Response;try{response=await fetch(url,init);}catch(error){if(error instanceof Error&&error.name==="AbortError")throw new CloudbedsSourceError("CLOUDBEDS_TIMEOUT","TIMEOUT","Cloudbeds request timed out before authoritative truth was available.",504);throw new CloudbedsUnavailableError(0,false);}
   if(response.status===401||response.status===403){await response.body?.cancel();throw new CloudbedsSourceError("CLOUDBEDS_AUTHENTICATION_FAILED","AUTHENTICATION","Cloudbeds rejected the configured integration credentials.",502);}
   if(response.status>=500){await response.body?.cancel();throw new CloudbedsSourceError("CLOUDBEDS_UPSTREAM_UNAVAILABLE","UPSTREAM_UNAVAILABLE",`Cloudbeds upstream service failed (${response.status}).`,503);}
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

