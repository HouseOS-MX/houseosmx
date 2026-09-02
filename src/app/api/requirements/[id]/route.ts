import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getRequirementDetail} from "@/server/requirement-engine";
import {listOperationalEvents} from "@/server/binding-store";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");const {id}=await params;const requirement=await getRequirementDetail(id);if(!requirement)return Response.json({error:"Requirement not found."},{status:404});const events=await listOperationalEvents({requirementId:id,limit:250});return Response.json({ok:true,requirement,events},{headers:{"cache-control":"no-store"}})}
