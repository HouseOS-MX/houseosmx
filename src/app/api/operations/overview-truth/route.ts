import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {RequirementPopulationIncompleteError} from "@/server/binding-store";
import {sessionUser} from "@/server/house-store";
import {getOverviewRequirementTruth} from "@/server/overview-requirement-truth";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"HOUSE_OVERVIEW_VIEW"))return permissionDenied("HOUSE_OVERVIEW_VIEW");
  try{return Response.json(await getOverviewRequirementTruth(),{headers:{"cache-control":"no-store"}});}
  catch(error){
    if(error instanceof RequirementPopulationIncompleteError)return Response.json({ok:false,status:"INCOMPLETE",loadedCount:error.loadedCount,error:"Canonical Requirement population is incomplete."},{status:503,headers:{"cache-control":"no-store"}});
    return Response.json({ok:false,error:error instanceof Error?error.message:"Requirement truth unavailable."},{status:502,headers:{"cache-control":"no-store"}});
  }
}

