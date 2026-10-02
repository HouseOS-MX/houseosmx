import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCountryContextGaps} from "@/server/country-context-gaps";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
export async function GET(){
 const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");
 try{return Response.json(await getCountryContextGaps(),{headers:{"cache-control":"no-store"}})}
 catch{return Response.json({ok:false,error:"COUNTRY CONTEXT DETAIL UNAVAILABLE · Current canonical guest detail could not be refreshed."},{status:502,headers:{"cache-control":"no-store"}})}
}
