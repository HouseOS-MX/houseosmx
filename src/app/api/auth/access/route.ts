import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});return Response.json({ok:true,user,profile:await resolvedAccessProfileForUser(user)},{headers:{"cache-control":"no-store"}})}
