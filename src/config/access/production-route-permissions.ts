import {routePermission,type Permission} from "@/config/access/permissions";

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
  "/operations/integrations/nationality-evidence":"NATIONALITY_EVIDENCE_AUDIT_VIEW",
  "/operations/inventory":"BAR_STOCK_VIEW",
  "/operations/physics":"PHYSICS_VIEW",
  "/operations/requirements":"OPERATIONS_VIEW",
  "/operations/senses":"OPERATIONS_VIEW",
  "/operations/signals":"OPERATIONS_VIEW",
  "/operations/three-s":"OPERATIONS_VIEW",
  "/tools/access":"USER_VIEW",
  "/tools/people":"USER_VIEW",
};

const allProductionRoutePermissions:Record<string,Permission>={...routePermission,...productionRoutePermission};

/**
 * Canonical page-level permission resolver used by desktop, mobile and direct
 * routes. Exact matches always win; otherwise the longest matching route prefix
 * wins across both the legacy and supplemental registries. This prevents a
 * broad module permission from masking a stricter nested route.
 */
export function permissionForProductionPath(pathname:string):Permission|null{
  const exact=allProductionRoutePermissions[pathname];
  if(exact)return exact;
  const match=Object.entries(allProductionRoutePermissions)
    .sort((a,b)=>b[0].length-a[0].length)
    .find(([path])=>pathname.startsWith(`${path}/`));
  return match?.[1]??null;
}
