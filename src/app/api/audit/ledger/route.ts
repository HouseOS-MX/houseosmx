import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {readAuditLedger} from "@/server/audit-ledger";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){const store=await cookies();const user=await sessionUser(store.get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");const requested=Number(new URL(request.url).searchParams.get("limit")||250);return Response.json(await readAuditLedger(Number.isFinite(requested)?requested:250),{headers:{"cache-control":"no-store"}})}
