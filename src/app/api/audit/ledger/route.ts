import {listOperationalEvents} from "@/server/binding-store";
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {readAuditLedger} from "@/server/audit-ledger";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){const store=await cookies();const user=await sessionUser(store.get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");const requested=Number(new URL(request.url).searchParams.get("limit")||250);const limit=Math.max(1,Math.min(300,Number.isFinite(requested)?Math.floor(requested):250));const [ledger,events]=await Promise.all([readAuditLedger(limit),listOperationalEvents({limit})]);const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";const operationalEvents=events.filter(event=>event.propertyId===propertyId).map(({id,occurredAt,eventType,source,entityType,entityId,actor})=>({id,occurredAt,eventType,source,entityType,entityId,actor}));return Response.json({...ledger,operationalEvents},{headers:{"cache-control":"no-store"}})}
