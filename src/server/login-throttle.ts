import {createHash} from "node:crypto";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const WINDOW_MS=5*60_000;
const ATTEMPTS=10;
/** Security default, not an operating SLA. Shared persistence makes the budget
 * survive serverless invocations; first-write CAS requires migration 0017. */
export async function consumeLoginAttempt(userCode:string,at=Date.now()){
 const scope=`auth-attempts:${createHash("sha256").update(userCode).digest("hex")}`;
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument(scope),row=doc?.state as {windowStart?:number;attempts?:number}|undefined;
  const fresh=typeof row?.windowStart==="number"&&at>=row.windowStart&&at-row.windowStart<WINDOW_MS;
  const windowStart=fresh?row!.windowStart!:at,count=fresh&&typeof row?.attempts==="number"?row.attempts:0;
  if(count>=ATTEMPTS)return{allowed:false,retryAfter:Math.max(1,Math.ceil((windowStart+WINDOW_MS-at)/1000))};
  const saved=await saveSharedDocument(scope,{windowStart,attempts:count+1},doc?.revision||0,"SYSTEM · authentication limiter");
  if(saved.ok)return{allowed:true,retryAfter:0};
 }
 throw new Error("Authentication rate-limit storage is unavailable.");
}
