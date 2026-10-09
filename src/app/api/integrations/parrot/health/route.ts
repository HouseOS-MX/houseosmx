import {authorizeDataAccess} from '@/server/data-access';
import {getParrotHealth} from "@/server/parrot";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){
 const auth=await authorizeDataAccess(['INTEGRATION_HEALTH_VIEW']);if('response' in auth)return auth.response;
  try{
    const health=await getParrotHealth();
    return Response.json({ok:true,parrot:"connected",accessibleStores:health.stores.length,stores:health.stores.map(store=>store.name),rateLimitRemaining:health.rateLimitRemaining,deployment:process.env.VERCEL_ENV||process.env.NODE_ENV||"unknown"},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,parrot:"error",error:"Parrot provider unavailable."},{status:503,headers:{"cache-control":"no-store"}});
  }
}
