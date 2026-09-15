import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {getManagementAlerts,getSecondaryManagementAlerts} from "@/server/management-alerts";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request){
  const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"HOUSE_OVERVIEW_VIEW"))return permissionDenied("HOUSE_OVERVIEW_VIEW");
  try{return Response.json(await(new URL(request.url).searchParams.get("scope")==="secondary"?getSecondaryManagementAlerts(user):getManagementAlerts(user)),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Management alerts unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}
