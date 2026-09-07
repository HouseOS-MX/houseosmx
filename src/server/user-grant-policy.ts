import {hasPermission,rolePermissions,type AccessProfile,type Permission,type Position,type PropertyScope} from "@/config/access/permissions";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";

type Assignment={role:Position;permissions:"ROLE_DEFAULT"|"ALL"|Permission[];properties:PropertyScope};
export function effectiveGrantPermissions(grant:Assignment){return grant.permissions==="ALL"?"ALL" as const:expandPermissionCompatibility(grant.permissions==="ROLE_DEFAULT"?rolePermissions[grant.role]:grant.permissions);}
const privileged=(grant:Assignment)=>{const permissions=effectiveGrantPermissions(grant);return permissions==="ALL"||permissions.includes("USER_FULL_ACCESS_GRANT");};

/** Evaluate effective authority, including ROLE_DEFAULT, before any identity write. */
export function userGrantDenial(actor:AccessProfile|null,next:Assignment,previous?:Assignment):string|null{
 if(!actor)return"Resolved access is required.";
 if((privileged(next)||(previous&&privileged(previous)))&&!hasPermission(actor,"USER_FULL_ACCESS_GRANT"))return"Permission required: USER_FULL_ACCESS_GRANT.";
 if(next.properties==="ALL"&&actor.properties!=="ALL")return"Cannot grant properties outside your own property scope.";
 if(next.properties!=="ALL"&&actor.properties!=="ALL"&&next.properties.some(id=>!actor.properties.includes(id)))return"Cannot grant properties outside your own property scope.";
 const permissions=effectiveGrantPermissions(next);
 if(actor.permissions!=="ALL"&&(permissions==="ALL"||permissions.some(permission=>!hasPermission(actor,permission))))return"Cannot grant permissions outside your own authority.";
 return null;
}
