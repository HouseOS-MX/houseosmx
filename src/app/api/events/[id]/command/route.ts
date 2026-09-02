import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getEventCommand} from "@/server/event-command";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");const {id}=await params;const command=await getEventCommand(id);if(!command)return Response.json({error:"Event not found."},{status:404});return Response.json({ok:true,...command},{headers:{"cache-control":"no-store"}})}
