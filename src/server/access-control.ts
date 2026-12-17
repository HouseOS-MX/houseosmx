import {measureActionPhase} from "@/server/action-timing";
import type {StoredUser} from "@/server/house-store";
import {rolePermissions,hasPermission,hasPropertyAccess,type AccessProfile,type Permission,type Position} from "@/config/access/permissions";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";
import {getUserAccessAssignment,type UserAccessAssignment} from "@/server/access-assignments";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export function isPosition(value:string):value is Position{return Object.prototype.hasOwnProperty.call(rolePermissions,value)}
export function accessProfileForUser(user:StoredUser):AccessProfile|null{if(!isPosition(user.role))return null;return{id:`role-${user.role.toLowerCase().replaceAll(" ","-")}`,label:`${user.role} default`,mode:"ROLE",permissions:expandPermissionCompatibility(rolePermissions[user.role]),properties:user.role==="Owner"?"ALL":[PROPERTY_ID]};}
async function resolvedAccessProfileForUserUntimed(user:StoredUser):Promise<AccessProfile|null>{if(!isPosition(user.role))return null;return accessWithAssignment(user,await getUserAccessAssignment(user.id));}
export function accessWithAssignment(user:StoredUser,assignment:UserAccessAssignment|null):AccessProfile|null{
 const base=accessProfileForUser(user);if(!base)return null;if(!assignment)return base;const permissions=assignment.permissions==="ROLE_DEFAULT"?base.permissions:assignment.permissions==="ALL"?"ALL":expandPermissionCompatibility(assignment.permissions);return{id:`user-${user.id}`,label:`${user.displayName} access`,mode:"USER",permissions,properties:assignment.properties};}
export function userHasPermission(user:StoredUser,permission:Permission){const profile=accessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission))}
export async function userHasPermissionResolved(user:StoredUser,permission:Permission,propertyId=PROPERTY_ID){const profile=await resolvedAccessProfileForUser(user);return Boolean(profile&&hasPermission(profile,permission)&&hasPropertyAccess(profile,propertyId))}
export function permissionDenied(permission:Permission){return Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403,headers:{"cache-control":"no-store"}})}

export async function resolvedAccessProfileForUser(user:StoredUser){return measureActionPhase("authorization",()=>resolvedAccessProfileForUserUntimed(user));}
