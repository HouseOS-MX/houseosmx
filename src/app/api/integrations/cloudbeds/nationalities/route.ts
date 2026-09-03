import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCanonicalCloudbedsNationalities} from "@/server/cloudbeds-sync";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  try{
    const result=await getCanonicalCloudbedsNationalities();
    return Response.json({ok:true,source:"cloudbeds",basis:"PROFILE_COUNTRY_WITH_NATIONALITY_FALLBACK",date:result.data.date,asOf:result.data.asOf,nationalities:result.data.nationalities,nationalityDiagnostics:result.data.diagnostics,sync:result.sync},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Guest country data unavailable."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
