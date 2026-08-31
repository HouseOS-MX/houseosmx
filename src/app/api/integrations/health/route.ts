import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getIntegrationHealth} from "@/server/integration-health";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");try{return Response.json(await getIntegrationHealth(),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Integration health unavailable."},{status:502})}}
