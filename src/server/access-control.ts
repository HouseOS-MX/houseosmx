import {listUsers,type StoredUser} from "@/server/house-store";
import type {UiRole} from "@/domain/types";
import {masterAccessProfile,rolePermissionDraft,hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from "@/config/access/permissions";
import {getUserAccessAssignment} from "@/server/access-assignments";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export function isUiRole(value:string):value is UiRole{return Object.prototype.hasOwnProperty.call(rolePermissionDraft,value)}

export function accessProfileForUser(user:StoredUser):AccessProfile|null{
  if(!isUiRole(user.role))return null;
  return{id:`role-${user.role.toLowerCase().replaceAll(" ","-")}`,label:`${user.role} default`,mode:"ROLE",permissions:rolePermissionDraft[user.role],properties:[PROPERTY_ID]};
}

async function isBootstrapMaster(user:StoredUser){
  const users=await listUsers();
  const first=[...users].sort((a,b)=>a.createdAt.localeCompare(b.createdAt))[0];
  return Boolean(first&&first.id===user.id);
}

export async function resolvedAccessProfileForUser(user:StoredUser):Promise<AccessProfile|null>{
  const base=accessProfileForUser(user);if(!base)return null;
  const assignment=await getUserAccessAssignment(user.id);
  if(assignment){
    const permissions=assignment.permissions==="ROLE_DEFAULT"?base.permissions:assignment.permissions;
    return{id:`user-${user.id}`,label:`${user.displayName} access`,mode:"USER",permissions,properties:assignment.properties};
  }
  // The first authenticated House OS account is the permanent bootstrap/master
  // administrator. This preserves unrestricted build/owner access without
  // granting every General Manager master privileges.
  if(await isBootstrapMaster(user))return masterAccessProfile;
  return base;
}

export function userHasPermission(user:StoredUser,permission:Permission){const profile=accessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission))}
export async function userHasPermissionResolved(user:StoredUser,permission:Permission,propertyId=PROPERTY_ID){const profile=await resolvedAccessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission)&&hasPropertyAccess(profile,propertyId))}
export function permissionDenied(permission:Permission){return Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403,headers:{"cache-control":"no-store"}})}
