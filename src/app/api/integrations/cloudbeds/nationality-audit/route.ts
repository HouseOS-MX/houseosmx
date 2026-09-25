import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCloudbedsNationalityAudit} from "@/server/cloudbeds-nationality-audit";
import {sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){const user=await sessionUser((await cookies()).get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});if(user.role!=="Owner"||!await userHasPermissionResolved(user,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");try{return Response.json(await getCloudbedsNationalityAudit(),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Nationality audit unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}
