import {permissionForPath as legacyPermissionForPath,type Permission} from "@/config/access/permissions";

/**
 * Production page permissions that were added after the original navigation
 * scaffold. Keeping these routes explicit prevents a deep link from falling
 * back to the broad /operations permission merely because its module was added
 * later.
 */
export const productionRoutePermission:Record<string,Permission>={
  "/operations/automation":"OPERATIONS_VIEW",
  "/operations/capacity":"FRONT_DESK_VIEW",
  "/operations/cloudbeds":"CLOUDBEDS_INTEGRATION_VIEW",
  "/operations/inventory":"BAR_STOCK_VIEW",
  "/operations/requirements":"OPERATIONS_VIEW",
  "/operations/senses":"OPERATIONS_VIEW",
  "/operations/signals":"OPERATIONS_VIEW",
  "/operations/three-s":"OPERATIONS_VIEW",
  "/tools/access":"USER_VIEW",
  "/tools/people":"USER_VIEW",
};

const supplementalPermissionForPath=(pathname:string)=>{
  const exact=productionRoutePermission[pathname];
  if(exact)return exact;
  const match=Object.entries(productionRoutePermission)
    .sort((a,b)=>b[0].length-a[0].length)
    .find(([path])=>pathname.startsWith(`${path}/`));
  return match?.[1]??null;
};

/** Canonical page-level permission resolver used by desktop, mobile and direct routes. */
export function permissionForProductionPath(pathname:string):Permission|null{
  return supplementalPermissionForPath(pathname)||legacyPermissionForPath(pathname);
}
