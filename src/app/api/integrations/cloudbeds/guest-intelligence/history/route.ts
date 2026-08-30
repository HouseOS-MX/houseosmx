import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCloudbedsGuestStayHistory} from "@/server/cloudbeds-guest-intelligence";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(request:Request){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});if(!await userHasPermissionResolved(user,"GUEST_SENSITIVE_DATA"))return permissionDenied("GUEST_SENSITIVE_DATA");const guestID=new URL(request.url).searchParams.get("guestID")?.trim();if(!guestID)return Response.json({ok:false,error:"guestID is required."},{status:400,headers:{"cache-control":"no-store"}});try{return Response.json(await getCloudbedsGuestStayHistory(guestID),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest stay history unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}
