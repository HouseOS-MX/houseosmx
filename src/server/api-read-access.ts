import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import type {Permission} from "@/config/access/permissions";
import {providerUnavailableResponse} from "@/server/provider-errors";

/** Deny before any upstream call; resolved permission includes property access. */
export async function requireReadPermission(permission:Permission){
 try{
 const user=await sessionUser((await cookies()).get("houseos_session")?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 return await userHasPermissionResolved(user,permission)?null:permissionDenied(permission);
 }catch(error){return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");}
}
