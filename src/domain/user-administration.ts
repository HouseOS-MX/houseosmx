import {hasPermission,rolePermissions,type AccessProfile,type Permission,type Position,type PropertyScope} from "@/config/access/permissions";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";

export function effectiveSelection(role:Position,selection:"ALL"|"ROLE_DEFAULT"|Permission[]):"ALL"|Permission[]{
 return selection==="ALL"?"ALL":expandPermissionCompatibility(selection==="ROLE_DEFAULT"?rolePermissions[role]:selection);
}
const includesScope=(actor:PropertyScope,target:PropertyScope)=>actor==="ALL"||(target!=="ALL"&&target.every(id=>actor.includes(id)));
const includesPermissions=(actor:AccessProfile,target:"ALL"|Permission[])=>actor.permissions==="ALL"||(target!=="ALL"&&target.every(permission=>hasPermission(actor,permission)));
/** Inspect the effective grant, not its JSON spelling. ROLE_DEFAULT and arrays
 * can carry exactly the same authority as the literal ALL selection. */
export function userAdministrationBoundary(actor:AccessProfile,target:AccessProfile|null,next:{permissions:"ALL"|Permission[];properties:PropertyScope}):string|null{
 if(!includesScope(actor.properties,next.properties)||(target&&!includesScope(actor.properties,target.properties)))return "Property scope cannot be expanded beyond the acting administrator's scope.";
 if(hasPermission(actor,"USER_FULL_ACCESS_GRANT"))return null;
 if(target&&(!includesPermissions(actor,target.permissions)||!includesScope(actor.properties,target.properties)))return "An administrator may not modify or reset a more privileged account.";
 if(!includesPermissions(actor,next.permissions))return "This selection grants permissions the acting administrator does not hold.";
 if(!includesScope(actor.properties,next.properties))return "This selection grants property access outside the acting administrator's scope.";
 return null;
}
