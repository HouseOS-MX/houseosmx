import {createHash,timingSafeEqual} from "node:crypto";
import {runMorningCycle} from "@/server/morning-cycle";

export const runtime="nodejs";
export const dynamic="force-dynamic";

// Only the SHA-256 digest is stored in source. The scheduler credential itself
// lives in Supabase Vault and is sent only in the internal request header.
const SCHEDULER_KEY_SHA256="e01b1e76708a27ac2133c512a675b302fa0dcc3a0f588e6deb1bd79b74618a8d";

function authorized(request:Request){
 const supplied=request.headers.get("x-houseos-scheduler-key")||"";
 const expected=Buffer.from(SCHEDULER_KEY_SHA256,"hex");
 const actual=createHash("sha256").update(supplied).digest();
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}

export async function POST(request:Request){
 if(!authorized(request))return Response.json({ok:false,error:"Unauthorized"},{status:401,headers:{"cache-control":"no-store"}});
 try{
  const result=await runMorningCycle({actor:"SYSTEM · Morning Cycle",source:"SYSTEM",note:"Server-scheduled House OS morning cycle."});
  return Response.json(result,{status:result.ok?200:503,headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,briefPublished:false,error:error instanceof Error?error.message:"Morning cycle failed."},{status:500,headers:{"cache-control":"no-store"}});
 }
}
