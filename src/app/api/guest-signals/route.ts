import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {listGuestSignals,setGuestSignalStatus,type GuestSignalStatus} from "@/server/guest-signals";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
async function auth(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return{error:Response.json({ok:false,error:"Authentication required."},{status:401})};if(!await userHasPermissionResolved(user,"GUEST_CASE_VIEW"))return{error:permissionDenied("GUEST_CASE_VIEW")};return{user};}
export async function GET(){const access=await auth();if("error" in access)return access.error;try{return Response.json(await listGuestSignals(),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest signal inbox unavailable."},{status:502})}}
async function patchHandler(request:Request){const access=await auth();if("error" in access)return access.error;try{const body=await request.json() as {id?:string;status?:GuestSignalStatus};if(!body.id||!body.status||!["NEW","TRIAGED","IGNORED"].includes(body.status))return Response.json({ok:false,error:"Valid signal id and status are required."},{status:400});return Response.json(await setGuestSignalStatus(body.id,body.status,access.user.displayName||access.user.userCode||"House OS user"),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Could not update guest signal."},{status:500})}}

export const PATCH=withHumanAttribution(patchHandler);
