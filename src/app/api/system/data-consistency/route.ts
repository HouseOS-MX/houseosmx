import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getDataConsistencyReport} from "@/server/data-consistency";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");try{return Response.json(await getDataConsistencyReport(),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Data consistency verification unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}
