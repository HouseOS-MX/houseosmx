import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {readOverviewParrotYesterday} from "@/server/overview-parrot-yesterday";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  if(!await userHasPermissionResolved(user,"BAR_SALES_VIEW"))return permissionDenied("BAR_SALES_VIEW");
  try{return Response.json(await readOverviewParrotYesterday(),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Parrot yesterday snapshot unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}
