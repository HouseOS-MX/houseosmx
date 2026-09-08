import {createHash} from "node:crypto";
export class CloudbedsUnavailableError extends Error{
 readonly code:string;
 constructor(readonly retryAfter=0,rateLimited=true){super(rateLimited?"Cloudbeds is rate-limited. Required source truth is unavailable; retry shortly.":"Authoritative Cloudbeds source truth is unavailable. No complete result can be confirmed.");this.code=rateLimited?"CLOUDBEDS_RATE_LIMITED":"CLOUDBEDS_UNAVAILABLE";}
}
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
   let response:Response;try{response=await fetch(url,init);}catch{throw new CloudbedsUnavailableError(0,false);}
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
export function cloudbedsFailureResponse(error:unknown){
 if(!(error instanceof CloudbedsUnavailableError))return null;
 return Response.json({ok:false,sourceStatus:error.code==="CLOUDBEDS_RATE_LIMITED"?"RATE_LIMITED":"UNAVAILABLE",code:error.code,error:error.message},{status:503,headers:{"cache-control":"no-store",...(error.retryAfter?{"retry-after":String(error.retryAfter)}:{})}});
}
