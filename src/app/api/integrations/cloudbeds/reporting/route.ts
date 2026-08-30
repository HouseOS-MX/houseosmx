import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsReporting} from "@/server/cloudbeds-sync";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
const validDate=(v:string|null)=>Boolean(v&&/^\d{4}-\d{2}-\d{2}$/.test(v));
export async function GET(request:Request){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});if(!await userHasPermissionResolved(user,"FINANCIAL_HISTORY"))return permissionDenied("FINANCIAL_HISTORY");const date=new URL(request.url).searchParams.get("date");if(!validDate(date))return Response.json({ok:false,error:"A YYYY-MM-DD service date is required."},{status:400,headers:{"cache-control":"no-store"}});const result=await getCanonicalCloudbedsReporting(date!);return Response.json({ok:true,reporting:result.data,sync:result.sync},{headers:{"cache-control":"no-store"}})}
