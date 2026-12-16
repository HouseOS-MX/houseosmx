import {assignResponsibility,isOperatingWeek,operatingWeek} from '@/domain/schedule-responsibilities';
import {weekStartForDate} from '@/domain/schedule-roster';
import {hasPermission, hasPropertyAccess, type AccessProfile, type Permission} from "@/config/access/permissions";
import {latestResponsibilities, saveResponsibilityDefinition, type ScheduleResponsibilityDefinition} from "@/domain/schedule-responsibility-definitions";
import {schedulePropertyId, templateEqual} from "@/domain/schedule-templates";
import type {ToolsState} from "@/domain/tools";

/** Reconstruct one configuration Save; it cannot grant assignment or unrelated document authority. */
export function scheduleResponsibilityDenial(old: Record<string,unknown>, next: Record<string,unknown>, profile: AccessProfile, propertyId = schedulePropertyId, developmentAmendments = false): string | null {
  if (templateEqual(old.scheduleResponsibilityDefinitions, next.scheduleResponsibilityDefinitions)) return null;
  try {
    const before = old as unknown as ToolsState, after = next as unknown as ToolsState;
    const previous = before.scheduleResponsibilityDefinitions ?? [], submitted = after.scheduleResponsibilityDefinitions;
    if (!Array.isArray(submitted) || submitted.length !== previous.length + 1 || !previous.every((row,index) => templateEqual(row, submitted[index])))
      return "Responsibility history cannot be removed or rewritten. Save one change at a time.";
    const definition: ScheduleResponsibilityDefinition = submitted[submitted.length - 1];
    if (propertyId !== schedulePropertyId || definition.propertyId !== propertyId || !hasPropertyAccess(profile, propertyId)) return "Responsibility property access required.";
    const prior = latestResponsibilities(before).find(row => row.responsibilityId === definition.responsibilityId);
    const permissions: Permission[] = definition.oneDay ? ["SHIFT_EDIT", ...(prior ? [definition.active ? "SHIFT_EDIT" as const : "SHIFT_DELETE" as const] : ["SHIFT_CREATE" as const])] : ["SCHEDULE_TEMPLATE_MANAGE"];
    for (const permission of permissions) if (!hasPermission(profile, permission)) return `Permission required: ${permission}.`;
    if(!templateEqual(prior?.recurringPersonId,definition.recurringPersonId)&&!hasPermission(profile,"SHIFT_ASSIGN"))return "Permission required: SHIFT_ASSIGN.";
    const expected = saveResponsibilityDefinition(before, {responsibilityId: prior?.responsibilityId, expectedRevision: prior?.revision,
      department: definition.slot.department, name: definition.slot.name, start: definition.slot.start, end: definition.slot.end,
      headcount: definition.slot.headcount,
      dailyHours: definition.slot.dailyHours,
      weekdayHours: definition.slot.weekdayHours,
      recurringPersonId: definition.recurringPersonId,
      weekdays: definition.slot.weekdays, effectiveFrom: definition.effectiveFrom, oneDay: definition.oneDay, active: definition.active}, () => definition.responsibilityId, developmentAmendments);
    // A blank cell can create one dated position and its first shift in the same commit.
    // Rebuild BOTH from the prior state. The outer gate also checks publication and department access.
    if (!prior && definition.oneDay && definition.active && definition.slot.department!=='Activities'
      && after.scheduleAssignments?.length===before.scheduleAssignments?.length+1) {
      const row=after.scheduleAssignments.at(-1)!;
      if (!hasPermission(profile,'SHIFT_ASSIGN') || !row.personId || !row.id || before.scheduleAssignments.some(item=>item.id===row.id)
        || row.date!==definition.effectiveFrom || row.templateSlotId!==definition.responsibilityId)
        return 'Choose one eligible person for this date.';
      const week=weekStartForDate(row.date);
      if(!isOperatingWeek(operatingWeek(before,week),before))return 'Review the current week before adding a position.';
      const assigned=assignResponsibility(expected,week,definition.responsibilityId,row.date,row.personId,()=>row.id);
      if(!templateEqual(assigned,after))return 'The dated shift cannot change other assignments or responsibilities.';
      return null;
    }
    if (!templateEqual(expected.scheduleResponsibilityDefinitions, submitted) || !templateEqual(expected.scheduleTemplateWeeks, after.scheduleTemplateWeeks)) return "Responsibility Save must match the canonical definition and preserve scheduled weeks.";
    for (const key of new Set([...Object.keys(old), ...Object.keys(next)])) {
      if (!["scheduleResponsibilityDefinitions", "scheduleTemplateWeeks"].includes(key) && !templateEqual(old[key], next[key])) return "Responsibility setup cannot change assignments, publication or unrelated data.";
    }
    return null;
  } catch (error) {return error instanceof Error ? error.message : "Invalid responsibility. Nothing was saved.";}
}
