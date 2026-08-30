import type {StoredUser} from "@/server/house-store";
import type {UiRole} from "@/domain/types";
import {masterAccessProfile,rolePermissionDraft,hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from "@/config/access/permissions";
import {getUserAccessAssignment} from "@/server/access-assignments";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export function isUiRole(value:string):value is UiRole{return Object.prototype.hasOwnProperty.call(rolePermissionDraft,value)}

export function accessProfileForUser(user:StoredUser):AccessProfile|null{
  if(!isUiRole(user.role))return null;
  const buildMasterMode=process.env.HOUSEOS_BUILD_MASTER_MODE!=="false";
  if(user.role==="Owner"||(buildMasterMode&&user.role==="General Manager"))return masterAccessProfile;
  return{id:`role-${user.role.toLowerCase().replaceAll(" ","-")}`,label:`${user.role} default`,mode:"ROLE",permissions:rolePermissionDraft[user.role],properties:[PROPERTY_ID]};
}

export async function resolvedAccessProfileForUser(user:StoredUser):Promise<AccessProfile|null>{
  const base=accessProfileForUser(user);if(!base||base.permissions==="ALL")return base;
  const assignment=await getUserAccessAssignment(user.id);if(!assignment)return base;
  const permissions=assignment.permissions==="ROLE_DEFAULT"?base.permissions:assignment.permissions;
  return{id:`user-${user.id}`,label:`${user.displayName} access`,mode:"USER",permissions,properties:assignment.properties};
}

export function userHasPermission(user:StoredUser,permission:Permission){const profile=accessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission))}
export async function userHasPermissionResolved(user:StoredUser,permission:Permission,propertyId=PROPERTY_ID){const profile=await resolvedAccessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission)&&hasPropertyAccess(profile,propertyId))}
export function permissionDenied(permission:Permission){return Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403,headers:{"cache-control":"no-store"}})}
