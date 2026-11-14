import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsManagement} from "@/server/cloudbeds-management";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});if(!await userHasPermissionResolved(user,"OWNER_FINANCIAL_HEALTH"))return permissionDenied("OWNER_FINANCIAL_HEALTH");try{const result=await getCanonicalCloudbedsManagement(false);return Response.json({...result.data,sync:result.sync},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Management financial view unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}
