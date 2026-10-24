import type {Permission} from "@/config/access/permissions";

/** Keep broad legacy gates working while House OS migrates to action-level capabilities. */
export function expandPermissionCompatibility(input:Permission[]){
  const permissions=new Set<Permission>(input);
  const has=(...items:Permission[])=>items.some(item=>permissions.has(item));
  if(has("HOUSE_OVERVIEW_VIEW","LIVING_HOUSE_VIEW","MAINTENANCE_VIEW"))permissions.add("OPERATIONS_VIEW");
  // Existing Bar access includes the game; game-only access never implies Bar authority.
  if(has("BAR_VIEW"))permissions.add("BAR_GAME_VIEW");
  if(has("TODAY_CONTEXT_VIEW"))permissions.add("DAILY_BRIEFING");
  if(has("SCHEDULE_OWN_VIEW","HANDOVER_VIEW","HOUSEKEEPING_VIEW","BAR_VIEW","FRONT_DESK_VIEW","MAINTENANCE_VIEW"))permissions.add("SHIFT_EXECUTION");
  if(has("FRONT_DESK_VIEW","GUEST_CASE_VIEW","GUEST_HISTORY_VIEW","IN_HOUSE_GUEST_VIEW"))permissions.add("GUEST_VIEW");
  // Read/request capabilities must never imply money transition authority.
  if(has("SYSTEM_AUDIT_VIEW","INTEGRATION_HEALTH_VIEW","STANDARDS_VIEW"))permissions.add("SYSTEM_MEMORY");
  if([...permissions].some(item=>item.startsWith("TOOLS_")))permissions.add("TOOLS");
  if([...permissions].some(item=>item.startsWith("USER_")))permissions.add("USER_ADMIN");
  return [...permissions];
}
