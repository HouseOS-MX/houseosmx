import type {UiRole} from "@/domain/types";
export type Permission="OPERATIONS_VIEW"|"DAILY_BRIEFING"|"HOUSEKEEPING_VIEW"|"SHIFT_EXECUTION"|"GUEST_VIEW"|"GUEST_SENSITIVE_DATA"|"EVENTS_VIEW"|"BAR_VIEW"|"OWNER_FINANCIAL_HEALTH"|"OWNER_FINANCIAL_PULSE"|"FINANCIAL_HISTORY"|"FINANCIAL_EXPORT"|"MONEY_CONTROL"|"SYSTEM_MEMORY"|"TOOLS"|"USER_ADMIN";
export type PropertyScope="ALL"|string[];
export type AccessProfile={id:string;label:string;mode:"MASTER"|"ROLE"|"USER";permissions:Permission[]|"ALL";properties:PropertyScope};
export const masterAccessProfile:AccessProfile={id:"mario-atlas-master",label:"Mario / Atlas master",mode:"MASTER",permissions:"ALL",properties:"ALL"};
export const rolePermissionDraft:Record<UiRole,Permission[]>={Owner:["OPERATIONS_VIEW","DAILY_BRIEFING","HOUSEKEEPING_VIEW","SHIFT_EXECUTION","GUEST_VIEW","GUEST_SENSITIVE_DATA","EVENTS_VIEW","BAR_VIEW","OWNER_FINANCIAL_HEALTH","OWNER_FINANCIAL_PULSE","FINANCIAL_HISTORY","FINANCIAL_EXPORT","MONEY_CONTROL","SYSTEM_MEMORY","TOOLS","USER_ADMIN"],"General Manager":["OPERATIONS_VIEW","DAILY_BRIEFING","HOUSEKEEPING_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW","BAR_VIEW","MONEY_CONTROL","SYSTEM_MEMORY","TOOLS"],Reception:["DAILY_BRIEFING","OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW"],Cleaning:["HOUSEKEEPING_VIEW","SHIFT_EXECUTION"],Bar:["SHIFT_EXECUTION","BAR_VIEW","EVENTS_VIEW"],"Bar Manager":["DAILY_BRIEFING","SHIFT_EXECUTION","BAR_VIEW","EVENTS_VIEW","OPERATIONS_VIEW"],"Night Staff":["DAILY_BRIEFING","OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW"],Maintenance:["OPERATIONS_VIEW","SHIFT_EXECUTION"],Volunteer:["SHIFT_EXECUTION"]};
export function hasPermission(profile:AccessProfile,permission:Permission){return profile.permissions==="ALL"||profile.permissions.includes(permission)}
export function hasPropertyAccess(profile:AccessProfile,propertyId:string){return profile.properties==="ALL"||profile.properties.includes(propertyId)}
export function roleHasPermission(role:UiRole,permission:Permission){return rolePermissionDraft[role].includes(permission)}
// Authorization model: authenticated user -> access profile -> property scope + capability.
// The master profile has unrestricted build-stage access. Role drafts describe intended defaults,
// but final user-level assignments must be approved before route/API enforcement is switched on.
