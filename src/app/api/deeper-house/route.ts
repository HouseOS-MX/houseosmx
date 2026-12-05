import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getDeeperHouseReadModel,getDeeperHouseRiskCount} from "@/server/deeper-house";
import {RequirementPopulationIncompleteError} from "@/server/binding-store";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}

export async function GET(request?:Request){
  const user=await actor();
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");
  try{const countOnly=request&&new URL(request.url).searchParams.get("view")==="risk-count";
  return Response.json(countOnly?await getDeeperHouseRiskCount():await getDeeperHouseReadModel(),{headers:{"cache-control":"no-store"}})}
  catch(error){
    console.error("Deeper House read model failed",error);
    if(error instanceof RequirementPopulationIncompleteError)return Response.json({ok:false,status:"INCOMPLETE",loadedCount:error.loadedCount,error:"Canonical Requirement population is incomplete. Totals are unavailable until the complete read succeeds."},{status:503,headers:{"cache-control":"no-store"}});
    return Response.json({ok:false,error:"House intelligence temporarily unavailable."},{status:503,headers:{"cache-control":"no-store"}});
  }
}
