import type {StoredUser} from "@/server/house-store";
import type {UiRole} from "@/domain/types";
import {masterAccessProfile,rolePermissionDraft,hasPermission,type AccessProfile,type Permission} from "@/config/access/permissions";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

export function isUiRole(value:string):value is UiRole{return Object.prototype.hasOwnProperty.call(rolePermissionDraft,value)}

export function accessProfileForUser(user:StoredUser):AccessProfile|null{
  if(!isUiRole(user.role))return null;
  // During the build stage, authenticated Owner accounts are the master profile.
  // Individual master bindings can replace this once the user hierarchy is approved.
  if(user.role==="Owner")return masterAccessProfile;
  return{id:`role-${user.role.toLowerCase().replaceAll(" ","-")}`,label:`${user.role} default`,mode:"ROLE",permissions:rolePermissionDraft[user.role],properties:[PROPERTY_ID]};
}

export function userHasPermission(user:StoredUser,permission:Permission){const profile=accessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission))}

export function permissionDenied(permission:Permission){return Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403,headers:{"cache-control":"no-store"}})}
