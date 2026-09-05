import {authorizeApi} from "@/server/api-authorization";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {reconcileCloudbedsTodaySnapshot} from "@/server/cloudbeds-departures";

export const runtime="nodejs";
export const dynamic="force-dynamic";


export async function GET(){
 const access=await authorizeApi(["HOUSE_OVERVIEW_VIEW","LIVING_HOUSE_VIEW","HOUSEKEEPING_VIEW","FRONT_DESK_VIEW","CLOUDBEDS_INTEGRATION_VIEW"]);if(access.response)return access.response;

  
  try{
    const result=await getCanonicalCloudbedsToday();
    const data=reconcileCloudbedsTodaySnapshot(result.data);
    return Response.json({...data,sync:result.sync},{status:200,headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Cloudbeds snapshot failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}