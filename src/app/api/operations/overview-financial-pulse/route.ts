import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {getOverviewFinancialPulse} from "@/server/overview-financial-pulse";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"HOUSE_OVERVIEW_VIEW"))return permissionDenied("HOUSE_OVERVIEW_VIEW");
  try{return Response.json(await getOverviewFinancialPulse(user),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Overview financial pulse unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}
