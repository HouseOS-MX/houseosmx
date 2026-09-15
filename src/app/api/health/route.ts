import {storageHealth} from "@/server/house-store";
export const runtime="nodejs";
export async function GET(){
  const storage=await storageHealth();
  const requireManaged=process.env.HOUSEOS_REQUIRE_MANAGED_DB==="true";
  const ready=storage.ok&&(!requireManaged||storage.managed);
  return Response.json({ok:ready,service:"house-os",storage:{mode:storage.mode,managed:storage.managed,latencyMs:storage.latencyMs,ok:storage.ok,...("code" in storage?{code:storage.code,requestId:storage.requestId}:{})},deployment:process.env.VERCEL_ENV||process.env.NODE_ENV||"unknown"},{status:ready?200:503});
}
