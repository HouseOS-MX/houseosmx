import {canReadBedInspections} from '@/domain/bed-inspection-report';
import {routePermission,hasPermission,hasPropertyAccess,type Permission,type AccessProfile} from "@/config/access/permissions";
import {canReadMoneyData} from '@/domain/money-data-access';
import {canReadBarPerformance} from '@/domain/bar-performance-access';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';

/**
 * Production page permissions that were added after the original navigation
 * scaffold. Keeping these routes explicit prevents a deep link from falling
 * back to the broad /operations permission merely because its module was added
 * later.
 */
export const productionRoutePermission:Record<string,Permission>={
  "/operations/people":"HOUSE_MANAGER_DAILY",
  "/operations/volunteers":"HOUSE_OVERVIEW_VIEW",
  "/operations/ops":"OPERATIONS_VIEW",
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
  "/tools/commissioning-reset":"SYSTEM_CONFIG_EDIT",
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

/** Shared effective-profile predicate for links and manually entered module routes. */
export function canAccessProductionPath(profile:AccessProfile|null,pathname:string,propertyId='8335835769864192'){
 if(!profile||!hasPropertyAccess(profile,propertyId))return false;
 // Operational feeds used inside Front Desk do not grant separate modules.
 if(profile.frontDeskOnly){
  const path=pathname.replace(/\/+$/,'');
  return path==='/app'?hasPermission(profile,'FRONT_DESK_VIEW'):
   (path==='/operations/guest-care'||path==='/operations/guest-care/verification')?hasPermission(profile,'GUEST_CASE_VIEW'):
   path==='/tools/maintenance'&&hasPermission(profile,'MAINTENANCE_CREATE');
 }
 if(pathname==='/tools/reports/bed-inspections'||pathname.startsWith('/tools/reports/bed-inspections/'))return canReadBedInspections(profile);
 if(pathname==='/tools/reports/house-scorecard'||pathname.startsWith('/tools/reports/house-scorecard/'))return canReadHouseScorecard(profile);
 if(pathname==='/tools/reports/bar-performance'||pathname.startsWith('/tools/reports/bar-performance/'))return canReadBarPerformance(profile);
 const module=pathname.split('/').slice(0,3).join('/');
 const narrow:Record<string,readonly Permission[]>={
  '/operations/people':['HOUSE_MANAGER_DAILY','HOUSE_OVERVIEW_VIEW'],
  '/tools/schedule':['TOOLS_SCHEDULE','SCHEDULE_OWN_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_PROPERTY_VIEW'],
  '/tools/training':['TRAINING_ASSIGNED_VIEW','TRAINING_COMPLETE','TRAINING_OWN_COMPETENCY_VIEW','TRAINING_TEAM_COMPETENCY_VIEW','TRAINING_ASSIGN','TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY','TRAINING_CREATE','TRAINING_EDIT'],
  '/tools/maintenance':['MAINTENANCE_VIEW','MAINTENANCE_CREATE','MAINTENANCE_ASSIGN','MAINTENANCE_VERIFY','MAINTENANCE_HISTORY_VIEW'],
  '/tools/events':['TOOLS_EVENT_BUILDER','EVENT_CREATE','EVENT_EDIT'],
 };
 if(narrow[module])return narrow[module].some(permission=>hasPermission(profile,permission));
 const permission=permissionForProductionPath(pathname);
 return !permission||(permission==='MONEY_CONTROL'?canReadMoneyData(profile):hasPermission(profile,permission));
}
