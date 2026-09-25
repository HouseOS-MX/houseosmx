import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {getThreeSOverview} from "@/server/three-s-read";

export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){const user=await sessionUser((await cookies()).get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");try{return Response.json({ok:true,data:await getThreeSOverview()},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Three-S truth unavailable."},{status:503,headers:{"cache-control":"no-store"}})}}
