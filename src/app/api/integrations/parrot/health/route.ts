import {getParrotHealth} from "@/server/parrot";
import {requireReadPermission} from "@/server/api-read-access";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){
  const denied=await requireReadPermission("INTEGRATION_HEALTH_VIEW");if(denied)return denied;
  try{
    const health=await getParrotHealth();
    return Response.json({ok:true,parrot:"connected",accessibleStores:health.stores.length,stores:health.stores.map(store=>store.name),rateLimitRemaining:health.rateLimitRemaining,deployment:process.env.VERCEL_ENV||process.env.NODE_ENV||"unknown"},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,parrot:"error",error:error instanceof Error?error.message:"Parrot connection failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
