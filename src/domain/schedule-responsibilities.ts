import type {RosterPerson, ScheduleAssignment, ToolsState} from "./tools";
import {operatingResponsibilities, operatingScheduleCutover, operatingScheduleId} from "@/config/operations/schedule-responsibilities";
import {canonicalScheduleAssignment, scheduleDuration, scheduleEditedState, scheduleWeekDates, validateScheduleCandidate, weekStartForDate} from "./schedule-roster";
import {slotDayKey, slotOnDate, templateEqual, templateSlotAssignment, templateWeekFor, type ScheduleTemplateSlot, type ScheduleTemplateWeek} from "./schedule-templates";

export function operatingWeek(state: Pick<ToolsState, "scheduleTemplateWeeks"> & Partial<Pick<ToolsState, "schedulePublications">>, weekStart: string, propertyId = "8335835769864192"): ScheduleTemplateWeek {
  const previous = templateWeekFor(state, weekStart, propertyId);
  if (previous?.templateId === operatingScheduleId) return previous;
  return {
    id: previous && !previous.published ? previous.id : `OPERATING-${propertyId}-${weekStart}`,
    propertyId, weekStart, templateId: operatingScheduleId, templateVersion: 1,
    templateName: "Apapacho operating schedule", slots: structuredClone([...operatingResponsibilities]),
    overrides: {}, published: state.schedulePublications?.[weekStart]?.status === "PUBLISHED",
  };
}

/** Server-checkable background configuration, never a client-defined staffing policy. */
export function isOperatingWeek(snapshot: ScheduleTemplateWeek): boolean {
  return snapshot.templateId === operatingScheduleId && snapshot.templateVersion === 1 &&
    snapshot.propertyId === "8335835769864192" && snapshot.weekStart >= operatingScheduleCutover &&
    snapshot.templateName === "Apapacho operating schedule" && templateEqual(snapshot.slots, operatingResponsibilities);
}

export function ensureOperatingWeek(state: ToolsState, weekStart: string): ToolsState {
  if (weekStart < operatingScheduleCutover || weekStartForDate(weekStart) !== weekStart || !scheduleWeekDates(weekStart).length)
    throw new Error("Historical weeks remain unchanged. Choose a current or future operating week.");
  const prior = templateWeekFor(state, weekStart);
  if (prior?.templateId === operatingScheduleId) return state;
  if (prior?.published) throw new Error("This published responsibility definition is preserved. Edit its existing assignments instead.");
  const snapshot = operatingWeek(state, weekStart);
  return {...state, scheduleTemplateWeeks: [...(state.scheduleTemplateWeeks ?? []).filter(row => row.id !== prior?.id), snapshot],
    scheduleAssignments: state.scheduleAssignments.map(row => row.templateWeekId === prior?.id && prior
      ? {...row, templateWeekId: undefined, templateSlotId: undefined, templateSeat: undefined} : row)};
}

/** Legacy rows project into the same board without rewriting their historical fields. */
export function responsibilityAssignments(state: Pick<ToolsState, "scheduleAssignments">, snapshot: ScheduleTemplateWeek, slot: ScheduleTemplateSlot, date: string) {
  const time = slotOnDate(snapshot, slot, date);
  return state.scheduleAssignments.filter(row => row.date === date && (
    row.templateWeekId === snapshot.id && row.templateSlotId === slot.id ||
    !row.templateWeekId && row.function === slot.department &&
      (row.position === slot.name || ["Shift", "Reception"].includes(row.position)) &&
      row.start === time.start && row.end === time.end
  ));
}

/** Display the same responsibility used by coverage, without changing a legacy record. */
export function assignmentResponsibilityName(state: Pick<ToolsState, "scheduleAssignments" | "scheduleTemplateWeeks">, row: ScheduleAssignment): string {
  if (row.date >= operatingScheduleCutover) {
    const snapshot = operatingWeek(state, weekStartForDate(row.date));
    const slot = snapshot.slots.find(slot => responsibilityAssignments(state, snapshot, slot, row.date).some(value => value.id === row.id));
    if (slot) return slot.name;
  }
  return ["Shift", "Reception"].includes(row.position) ? "Recorded duty" : row.position;
}

export function draftOperatingWeek(state: ToolsState, weekStart: string): ToolsState {
  return scheduleEditedState(state, state.scheduleAssignments, new Set([weekStart]));
}

export function responsibilityEligibility(state: ToolsState, slot: ScheduleTemplateSlot, date: string, start: string, end: string, person: RosterPerson, rowId?: string): string | null {
  if (!person.active) return "Inactive";
  if (!person.functions.includes(slot.department) || !slot.eligibleFunctions.some(fn => person.functions.includes(fn))) return `Requires ${slot.department} function`;
  const candidate = canonicalScheduleAssignment({id: rowId ?? "NEW", date, function: slot.department, position: slot.name,
    person: person.name, personId: person.id, start, end, location: "Apapacho", status: "DRAFT" as const});
  return validateScheduleCandidate(state.scheduleAssignments, state.people, weekStartForDate(date), candidate)[0]?.message ?? null;
}

/** Definition and canonical shift are persisted together by the existing Tools commit. */
export function assignResponsibility(state: ToolsState, weekStart: string, slotId: string, date: string, personId: string, nextId: () => string, rowId?: string): ToolsState {
  const next = ensureOperatingWeek(state, weekStart), snapshot = templateWeekFor(next, weekStart)!;
  const slot = snapshot.slots.find(row => row.id === slotId && !row.archived);
  if (!slot || !scheduleWeekDates(weekStart).includes(date)) throw new Error("Responsibility is unavailable for this date.");
  const rows = responsibilityAssignments(next, snapshot, slot, date);
  const previous = rowId ? rows.find(row => row.id === rowId) : undefined;
  if (rowId && !previous) throw new Error("Assignment changed. Refresh before replacing it.");
  if (!previous && rows.length >= slot.headcount) throw new Error("This responsibility already has its required person. Replace or remove that assignment.");
  const canonical = {...templateSlotAssignment(next, snapshot.id, slot.id, date, previous?.templateSeat ?? 0, personId), id: previous?.id ?? nextId()};
  const issues = validateScheduleCandidate(next.scheduleAssignments, next.people, weekStart, canonical);
  if (issues.length) throw new Error(issues.map(issue => issue.message).join("\n"));
  return draftOperatingWeek({...next, scheduleAssignments: previous
    ? next.scheduleAssignments.map(row => row.id === previous.id ? canonical : row)
    : [...next.scheduleAssignments, canonical]}, weekStart);
}

export function changeResponsibilityTimes(state: ToolsState, weekStart: string, slotId: string, date: string, start: string, end: string): ToolsState {
  const next = ensureOperatingWeek(state, weekStart), snapshot = templateWeekFor(next, weekStart)!;
  // Convert only the edited current occurrence, so its time override has canonical linkage.
  const slot = snapshot.slots.find(row => row.id === slotId);
  if (!slot || !scheduleWeekDates(weekStart).includes(date) || scheduleDuration({start,end})===null) throw new Error("Choose valid occurrence times and date.");
  const matched = responsibilityAssignments(next, snapshot, slot, date);
  const linked = {...next, scheduleAssignments: next.scheduleAssignments.map(row => matched.some(value => value.id === row.id)
    ? {...row, position: slot.name, templateWeekId: snapshot.id, templateSlotId: slot.id, templateSeat: matched.findIndex(value => value.id === row.id)} : row)};
  const assignments=linked.scheduleAssignments.map(row=>matched.some(value=>value.id===row.id)?canonicalScheduleAssignment({...row,start,end}):row);
  for(const row of assignments.filter(row=>matched.some(value=>value.id===row.id))){
    const errors=validateScheduleCandidate(assignments,next.people,weekStart,row);
    if(errors.length)throw new Error(errors.map(issue=>issue.message).join("\n"));
  }
  const changed={...linked,scheduleTemplateWeeks:linked.scheduleTemplateWeeks!.map(row=>row.id===snapshot.id
    ?{...row,overrides:{...row.overrides,[slotDayKey(slotId,date)]:{start,end}}}:row)};
  return scheduleEditedState(changed,assignments,new Set([weekStart]));
}
