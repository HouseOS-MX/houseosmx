import {createHash,timingSafeEqual} from "node:crypto";
import {runMorningCycle} from "@/server/morning-cycle";

export const runtime="nodejs";
export const dynamic="force-dynamic";

// Only the SHA-256 digest is stored in source. The scheduler credential itself
// is generated inside Supabase and never leaves Vault except in the signed call.
const SCHEDULER_KEY_SHA256="f7a5201a7a91bbb220676910a748e0bfca21f9c55965375bf348a7deda8ae592";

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
