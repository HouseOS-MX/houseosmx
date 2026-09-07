import {authorizeApi} from "@/server/api-authorization";
import {getCloudbedsTurnoverPlan} from "@/server/cloudbeds-turnover-plan";

export const runtime="nodejs";
export const dynamic="force-dynamic";


export async function GET(){
 const access=await authorizeApi(["HOUSE_OVERVIEW_VIEW","HOUSEKEEPING_VIEW","LIVING_HOUSE_VIEW","FRONT_DESK_VIEW"]);if(access.response)return access.response;

 
 try{return Response.json(await getCloudbedsTurnoverPlan(),{status:200,headers:{"cache-control":"no-store"}})}
 catch(error){return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Cloudbeds turnover plan failed."},{status:502,headers:{"cache-control":"no-store"}})}
}
