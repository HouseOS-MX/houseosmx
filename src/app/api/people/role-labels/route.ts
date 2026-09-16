import {cookies} from "next/headers";
import {getSharedDocument,listAllUsers,sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {listUserAccessAssignments} from "@/server/access-assignments";
import {projectPersonRoles} from "@/domain/person-role-label";
import type {ToolsState} from "@/domain/tools";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){
 const user=await sessionUser((await cookies()).get("houseos_session")?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"USER_VIEW")&&!await userHasPermissionResolved(user,"MAINTENANCE_ASSIGN"))return permissionDenied("MAINTENANCE_ASSIGN");
 try{
  const [doc,users,assignments]=await Promise.all([getSharedDocument("tools"),listAllUsers(),listUserAccessAssignments()]);
  const people=(doc?.state as Partial<ToolsState>|null)?.people;
  if(!Array.isArray(people))throw new Error("Roster unavailable");
  return Response.json({ok:true,roles:projectPersonRoles(people,users,assignments)},{headers:{"cache-control":"no-store"}});
 }catch{return Response.json({ok:false,error:"Access-role labels unavailable."},{status:503,headers:{"cache-control":"no-store"}});}
}
