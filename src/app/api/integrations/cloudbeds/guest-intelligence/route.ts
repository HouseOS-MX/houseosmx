import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests} from "@/server/cloudbeds-sync";
import {getCloudbedsInHouseNationalitySummary} from "@/server/cloudbeds-nationalities";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});if(!await userHasPermissionResolved(user,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");try{const result=await getCanonicalCloudbedsGuests();const enrichment=await getCloudbedsInHouseNationalitySummary(result.data.guests,result.data.date).catch(()=>null);return Response.json({...result.data,...(enrichment?{nationalities:enrichment.nationalities,nationalityDiagnostics:enrichment.diagnostics}:{}),sync:result.sync},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest intelligence unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}
