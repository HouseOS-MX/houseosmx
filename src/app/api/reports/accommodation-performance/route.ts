import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {getOverviewAccommodationPerformance} from "@/server/accommodation-performance";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"OWNER_FINANCIAL_PULSE"))return permissionDenied("OWNER_FINANCIAL_PULSE");
 try{return Response.json(await getOverviewAccommodationPerformance(),{headers:{"cache-control":"no-store"}});}
 catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Accommodation category evidence unavailable."},{status:502,headers:{"cache-control":"no-store"}});}
}
