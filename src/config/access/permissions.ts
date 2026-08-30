import type {UiRole} from "@/domain/types";
export type Permission="OPERATIONS_VIEW"|"DAILY_BRIEFING"|"HOUSEKEEPING_VIEW"|"SHIFT_EXECUTION"|"GUEST_VIEW"|"GUEST_SENSITIVE_DATA"|"EVENTS_VIEW"|"BAR_VIEW"|"OWNER_FINANCIAL_HEALTH"|"OWNER_FINANCIAL_PULSE"|"FINANCIAL_HISTORY"|"FINANCIAL_EXPORT"|"MONEY_CONTROL"|"SYSTEM_MEMORY"|"TOOLS"|"USER_ADMIN";
export const allPermissions:Permission[]=["OPERATIONS_VIEW","DAILY_BRIEFING","HOUSEKEEPING_VIEW","SHIFT_EXECUTION","GUEST_VIEW","GUEST_SENSITIVE_DATA","EVENTS_VIEW","BAR_VIEW","OWNER_FINANCIAL_HEALTH","OWNER_FINANCIAL_PULSE","FINANCIAL_HISTORY","FINANCIAL_EXPORT","MONEY_CONTROL","SYSTEM_MEMORY","TOOLS","USER_ADMIN"];
export type PropertyScope="ALL"|string[];
export type AccessProfile={id:string;label:string;mode:"MASTER"|"ROLE"|"USER";permissions:Permission[]|"ALL";properties:PropertyScope};
export const masterAccessProfile:AccessProfile={id:"bootstrap-master",label:"House OS master",mode:"MASTER",permissions:"ALL",properties:"ALL"};
export const rolePermissions:Record<UiRole,Permission[]>={
  Owner:["OPERATIONS_VIEW","DAILY_BRIEFING","HOUSEKEEPING_VIEW","SHIFT_EXECUTION","GUEST_VIEW","GUEST_SENSITIVE_DATA","EVENTS_VIEW","BAR_VIEW","OWNER_FINANCIAL_HEALTH","OWNER_FINANCIAL_PULSE","FINANCIAL_HISTORY","FINANCIAL_EXPORT","MONEY_CONTROL","SYSTEM_MEMORY","TOOLS","USER_ADMIN"],
  "General Manager":["OPERATIONS_VIEW","DAILY_BRIEFING","HOUSEKEEPING_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW","BAR_VIEW","MONEY_CONTROL","SYSTEM_MEMORY","TOOLS"],
  Reception:["DAILY_BRIEFING","OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW"],
  Cleaning:["HOUSEKEEPING_VIEW","SHIFT_EXECUTION"],
  Bar:["SHIFT_EXECUTION","BAR_VIEW","EVENTS_VIEW"],
  "Bar Manager":["DAILY_BRIEFING","SHIFT_EXECUTION","BAR_VIEW","EVENTS_VIEW","OPERATIONS_VIEW"],
  "Night Staff":["DAILY_BRIEFING","OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW"],
  Maintenance:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  Volunteer:["SHIFT_EXECUTION"],
};
// Backwards-compatible export for older modules; rolePermissions is canonical.
export const rolePermissionDraft=rolePermissions;
export const routePermission:Record<string,Permission>={"/operations/overview":"OPERATIONS_VIEW","/operations/briefing":"DAILY_BRIEFING","/operations/rooms":"OPERATIONS_VIEW","/operations/housekeeping":"HOUSEKEEPING_VIEW","/operations/handover":"SHIFT_EXECUTION","/operations/integrations":"SYSTEM_MEMORY","/operations":"OPERATIONS_VIEW","/app":"SHIFT_EXECUTION","/operations/guest-care":"GUEST_VIEW","/operations/guest-intelligence":"GUEST_VIEW","/operations/events":"EVENTS_VIEW","/operations/bar":"BAR_VIEW","/owner/history":"FINANCIAL_HISTORY","/owner":"OWNER_FINANCIAL_HEALTH","/operations/cloudbeds/finance":"OWNER_FINANCIAL_PULSE","/operations/money":"MONEY_CONTROL","/operations/standards":"SYSTEM_MEMORY","/operations/audit":"SYSTEM_MEMORY","/tools/users":"USER_ADMIN","/tools":"TOOLS"};
export function hasPermission(profile:AccessProfile,permission:Permission){return profile.permissions==="ALL"||profile.permissions.includes(permission)}
export function hasPropertyAccess(profile:AccessProfile,propertyId:string){return profile.properties==="ALL"||profile.properties.includes(propertyId)}
export function roleHasPermission(role:UiRole,permission:Permission){return rolePermissions[role].includes(permission)}
export function permissionForPath(pathname:string){const exact=routePermission[pathname];if(exact)return exact;const match=Object.entries(routePermission).sort((a,b)=>b[0].length-a[0].length).find(([path])=>pathname.startsWith(`${path}/`));return match?.[1]??null}
