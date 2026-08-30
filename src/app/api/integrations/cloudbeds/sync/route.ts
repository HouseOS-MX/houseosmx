import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {cloudbedsSyncStatus,syncCloudbedsAll} from "@/server/cloudbeds-sync";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}
export async function GET(){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");return Response.json(await cloudbedsSyncStatus(),{headers:{"cache-control":"no-store"}})}
export async function POST(){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");try{return Response.json(await syncCloudbedsAll(true),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Cloudbeds synchronization failed."},{status:502,headers:{"cache-control":"no-store"}})}}
