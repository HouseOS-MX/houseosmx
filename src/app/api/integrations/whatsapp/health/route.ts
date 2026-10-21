import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {whatsappConfigurationStatus} from "@/server/whatsapp-cloud";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"INTEGRATION_HEALTH_VIEW"))return permissionDenied("INTEGRATION_HEALTH_VIEW");return Response.json({ok:true,provider:"META_WHATSAPP_CLOUD_API",groupCapability:"REQUIRES_META_ACCOUNT_CHECK",...whatsappConfigurationStatus()},{headers:{"cache-control":"no-store"}})}
