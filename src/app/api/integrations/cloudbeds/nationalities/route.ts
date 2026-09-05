import {authorizeApi} from "@/server/api-authorization";
import {getCanonicalCloudbedsNationalities} from "@/server/cloudbeds-sync";

export const runtime="nodejs";
export const dynamic="force-dynamic";


export async function GET(){
 const access=await authorizeApi(["HOUSE_OVERVIEW_VIEW","GUEST_HISTORY_VIEW","BAR_VIEW","FRONT_DESK_VIEW"]);if(access.response)return access.response;

  
  try{
    const result=await getCanonicalCloudbedsNationalities();
    return Response.json({ok:true,source:"cloudbeds",basis:"PROFILE_COUNTRY_WITH_NATIONALITY_FALLBACK",date:result.data.date,asOf:result.data.asOf,nationalities:result.data.nationalities,nationalityDiagnostics:result.data.diagnostics,sync:result.sync},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Guest country data unavailable."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
