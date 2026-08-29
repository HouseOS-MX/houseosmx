import type {UiRole} from "@/domain/types";

export type Permission=
  |"OPERATIONS_VIEW"
  |"HOUSEKEEPING_VIEW"
  |"SHIFT_EXECUTION"
  |"GUEST_VIEW"
  |"EVENTS_VIEW"
  |"BAR_VIEW"
  |"OWNER_FINANCIAL_HEALTH"
  |"OWNER_FINANCIAL_PULSE"
  |"MONEY_CONTROL"
  |"SYSTEM_MEMORY"
  |"TOOLS";

export type AccessProfile={
  id:string;
  label:string;
  mode:"MASTER"|"ROLE";
  permissions:Permission[]|"ALL";
};

// Build-stage master profile. Identity binding comes later when user-level
// hierarchy and permissions are finalized.
export const masterAccessProfile:AccessProfile={
  id:"mario-atlas-master",
  label:"Mario / Atlas master",
  mode:"MASTER",
  permissions:"ALL",
};

export const rolePermissionDraft:Record<UiRole,Permission[]>={
  Owner:["OPERATIONS_VIEW","HOUSEKEEPING_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW","BAR_VIEW","OWNER_FINANCIAL_HEALTH","OWNER_FINANCIAL_PULSE","MONEY_CONTROL","SYSTEM_MEMORY","TOOLS"],
  "General Manager":["OPERATIONS_VIEW","HOUSEKEEPING_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW","BAR_VIEW","MONEY_CONTROL","SYSTEM_MEMORY","TOOLS"],
  Reception:["OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW"],
  Cleaning:["HOUSEKEEPING_VIEW","SHIFT_EXECUTION"],
  Bar:["SHIFT_EXECUTION","BAR_VIEW","EVENTS_VIEW"],
  "Bar Manager":["SHIFT_EXECUTION","BAR_VIEW","EVENTS_VIEW","OPERATIONS_VIEW"],
  "Night Staff":["OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW"],
  Maintenance:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  Volunteer:["SHIFT_EXECUTION"],
};

export function hasPermission(profile:AccessProfile,permission:Permission){
  return profile.permissions==="ALL"||profile.permissions.includes(permission);
}

export function roleHasPermission(role:UiRole,permission:Permission){
  return rolePermissionDraft[role].includes(permission);
}

// IMPORTANT: rolePermissionDraft is architecture, not the final authorization
// policy. Route/API enforcement should be bound to authenticated user profiles
// only after the house hierarchy and individual assignments are approved.
