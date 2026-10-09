import {authorizeDataAccess,unavailableDataResponse} from '@/server/data-access';
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {reconcileCloudbedsTodaySnapshot} from "@/server/cloudbeds-departures";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(){
  const auth=await authorizeDataAccess(["FRONT_DESK_VIEW","LIVING_HOUSE_VIEW","HOUSE_OVERVIEW_VIEW","GUEST_CASE_VIEW"]);if('response' in auth)return auth.response;
  try{
    const result=await getCanonicalCloudbedsToday();
    const data=reconcileCloudbedsTodaySnapshot(result.data);
    return Response.json({...data,sync:result.sync},{status:200,headers:{"cache-control":"no-store"}});
  }catch(error){
    return unavailableDataResponse(cloudbedsFailureResponse(error,"Cloudbeds snapshot failed.")!);
  }
}

