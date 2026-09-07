import {authorizeApi} from "@/server/api-authorization";
import {getParrotHealth} from "@/server/parrot";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){
 const access=await authorizeApi(["INTEGRATION_HEALTH_VIEW","INTEGRATION_MANAGE"]);if(access.response)return access.response;

  try{
    const health=await getParrotHealth();
    return Response.json({ok:true,parrot:"connected",accessibleStores:health.stores.length,stores:health.stores.map(store=>store.name),rateLimitRemaining:health.rateLimitRemaining,deployment:process.env.VERCEL_ENV||process.env.NODE_ENV||"unknown"},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,parrot:"error",error:error instanceof Error?error.message:"Parrot connection failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
