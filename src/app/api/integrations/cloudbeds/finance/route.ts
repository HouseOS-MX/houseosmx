import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});if(!await userHasPermissionResolved(user,"OWNER_FINANCIAL_PULSE"))return permissionDenied("OWNER_FINANCIAL_PULSE");try{return Response.json(await getCloudbedsFinancialPulse(),{status:200,headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Cloudbeds financial pulse failed."},{status:502,headers:{"cache-control":"no-store"}})}}
