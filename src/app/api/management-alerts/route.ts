import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {readManagementAlerts} from "@/server/management-alert-store";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_AUDIT_VIEW"))return permissionDenied("SYSTEM_AUDIT_VIEW");const limit=Number(new URL(request.url).searchParams.get("limit")||100);return Response.json(await readManagementAlerts(Number.isFinite(limit)?limit:100),{headers:{"cache-control":"no-store"}})}
