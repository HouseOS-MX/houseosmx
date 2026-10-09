import {authorizeDataAccess,cloudbedsWorkReadPermissions} from '@/server/data-access';
import {getCloudbedsTurnoverPlan} from "@/server/cloudbeds-turnover-plan";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(){
 const auth=await authorizeDataAccess(cloudbedsWorkReadPermissions);if('response' in auth)return auth.response;
 try{return Response.json(await getCloudbedsTurnoverPlan(),{status:200,headers:{"cache-control":"no-store"}})}
 catch(error){return Response.json({ok:false,source:"cloudbeds",error:"Cloudbeds turnover plan failed."},{status:503,headers:{"cache-control":"no-store"}})}
}
