import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {reconcileCloudbedsTodaySnapshot} from "@/server/cloudbeds-departures";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  try{
    const result=await getCanonicalCloudbedsToday();
    const data=reconcileCloudbedsTodaySnapshot(result.data);
    return Response.json({...data,sync:result.sync},{status:200,headers:{"cache-control":"no-store"}});
  }catch(error){
    return cloudbedsFailureResponse(error,"Cloudbeds snapshot failed.")!;
  }
}

