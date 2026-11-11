import type {ToolFunction, ToolsState} from "./tools";
import {operatingResponsibilities, operatingScheduleCutover, operatingScheduleId, unconfiguredBarResponsibilities} from "@/config/operations/schedule-responsibilities";
import {addScheduleDays, monday, scheduleFunctions, scheduleWeekDates, weekStartForDate} from "./schedule-roster";
import {personEligibleForSlot, schedulePropertyId, templateEqual, templateSlotError, type ScheduleTemplateSlot} from "./schedule-templates";

/** Append-only configuration history; revisions are internal, never a manager workflow. */
export interface ScheduleResponsibilityDefinition {
  id: string;
  responsibilityId: string;
  propertyId: string;
  revision: number;
  effectiveFrom: string;
  oneDay: boolean;
  active: boolean;
  slot: ScheduleTemplateSlot;
  /** Effective-dated planned binding; instantiated only by explicit week Apply. */
  recurringPersonId?: string;
}
export interface ResponsibilityInput {
  dailyHours?: true;
  weekdayHours?: ScheduleTemplateSlot['weekdayHours'];
  recurringPersonId?: string;
  responsibilityId?: string;
  expectedRevision?: number;
  department: ToolFunction;
  name: string;
  start: string;
  end: string;
  /** Bar may use one or two existing canonical positions. */
  headcount?: number;
  weekdays: number[];
  effectiveFrom: string;
  oneDay: boolean;
  active: boolean;
}
export type DefinitionState = Partial<Pick<ToolsState, "scheduleResponsibilityDefinitions" | "scheduleTemplateWeeks" | "scheduleAssignments" | "schedulePublications">>;

export function responsibilityHistory(state: DefinitionState): ScheduleResponsibilityDefinition[] {
  return [...operatingResponsibilities.map(slot => ({id: `${slot.id}@1`, responsibilityId: slot.id,
    propertyId: schedulePropertyId, revision: 1, effectiveFrom: operatingScheduleCutover,
    oneDay: false, active: true, slot: structuredClone(slot)})),
    ...unconfiguredBarResponsibilities.map(slot => ({id: `${slot.id}@1`, responsibilityId: slot.id,
      propertyId: schedulePropertyId, revision: 1, effectiveFrom: operatingScheduleCutover,
      oneDay: false, active: false, slot: structuredClone(slot)})), ...(state.scheduleResponsibilityDefinitions ?? [])];
}
export function latestResponsibilities(state: DefinitionState): ScheduleResponsibilityDefinition[] {
  const latest = new Map<string, ScheduleResponsibilityDefinition>();
  for (const definition of responsibilityHistory(state)) latest.set(definition.responsibilityId, definition);
  return [...latest.values()];
}
export function isUnconfiguredBarResponsibility(row: ScheduleResponsibilityDefinition): boolean {
  return unconfiguredBarResponsibilities.some(slot => slot.id === row.responsibilityId) &&
    !row.active && row.slot.start === "" && row.slot.end === "" && row.slot.weekdays.length === 0;
}
/** An exact existing name wins; never duplicate a manager's independently saved column. */
export function pendingBarResponsibilities(state: DefinitionState): ScheduleResponsibilityDefinition[] {
  const latest = latestResponsibilities(state);
  return latest.filter(row => isUnconfiguredBarResponsibility(row) && !latest.some(other =>
    other.responsibilityId !== row.responsibilityId && other.slot.department === "Bar" &&
    other.slot.name.trim().toLowerCase() === row.slot.name.toLowerCase()));
}
export function responsibilitySlotsForWeek(state: DefinitionState, weekStart: string): ScheduleTemplateSlot[] {
  const latest = new Map<string, ScheduleResponsibilityDefinition>();
  for (const definition of responsibilityHistory(state)) {
    if (definition.oneDay ? scheduleWeekDates(weekStart).includes(definition.effectiveFrom) : definition.effectiveFrom <= weekStart)
      latest.set(definition.responsibilityId, definition);
  }
  return [...latest.values()].filter(row => row.active).map(row => structuredClone(row.slot));
}
/** Existing planned occurrences and shared weeks keep their saved operating truth. */
export function earliestResponsibilityWeek(state: DefinitionState, responsibilityId?: string): string {
  let earliest = addScheduleDays(monday(), 7);
  const prior = latestResponsibilities(state).find(row => row.responsibilityId === responsibilityId);
  if (prior && !prior.oneDay && prior.effectiveFrom > earliest) earliest = prior.effectiveFrom;
  const protectedWeeks = new Set(Object.entries(state.schedulePublications ?? {}).filter(([,row]) => row.status === "PUBLISHED").map(([week]) => week));
  for (const snapshot of state.scheduleTemplateWeeks ?? []) if (snapshot.published) protectedWeeks.add(snapshot.weekStart);
  if (prior) for (const assignment of state.scheduleAssignments ?? []) {
    if (assignment.location !== "Apapacho" || assignment.function !== prior.slot.department) continue;
    const linked = assignment.templateSlotId === responsibilityId;
    const named = responsibilityHistory(state).some(row => row.responsibilityId === responsibilityId && row.slot.name === assignment.position);
    const legacy = operatingResponsibilities.some(slot => slot.id === responsibilityId && ["Shift", "Reception"].includes(assignment.position) && slot.start === assignment.start && slot.end === assignment.end);
    if (linked || named || legacy) protectedWeeks.add(weekStartForDate(assignment.date));
  }
  for (const week of protectedWeeks) if (week >= earliest) earliest = addScheduleDays(week, 7);
  return earliest;
}
export function saveResponsibilityDefinition(state: ToolsState, input: ResponsibilityInput, nextId: () => string, developmentAmendments = false): ToolsState {
  const history = responsibilityHistory(state), prior = latestResponsibilities(state).find(row => row.responsibilityId === input.responsibilityId);
  if (input.responsibilityId && !prior) throw new Error("Responsibility changed. Refresh before saving.");
  if (prior && (input.expectedRevision !== prior.revision || prior.slot.department !== input.department || prior.oneDay !== input.oneDay))
    throw new Error("Responsibility changed. Refresh before saving; department and recurrence cannot be transferred.");
  if (typeof input.oneDay !== "boolean" || typeof input.active !== "boolean" || !scheduleFunctions.includes(input.department)) throw new Error("Choose an existing department and valid responsibility.");
  if (input.dailyHours !== undefined && (input.dailyHours !== true || input.department !== "Cleaning" || input.oneDay || input.start !== "" || input.end !== "")) throw new Error("Daily hours are available only for reusable Cleaning positions without recurring times.");
  if (prior && prior.slot.dailyHours !== input.dailyHours) throw new Error("A position's daily-hours policy cannot be changed. Preserve its existing history.");
  const newDailyPosition = !prior && input.dailyHours === true;
  const newManagementPosition = developmentAmendments && !prior && input.department === "Management" && !input.oneDay && input.active && input.effectiveFrom === monday();
  const week = weekStartForDate(input.effectiveFrom);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom) || !scheduleWeekDates(week).includes(input.effectiveFrom)) throw new Error("Choose a valid effective date.");
  if (input.oneDay) {
    const today = new Intl.DateTimeFormat("en-CA", {timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date());
    if (input.effectiveFrom < today || prior && input.effectiveFrom !== prior.effectiveFrom) throw new Error("One-day responsibilities must retain their date and cannot change past work.");
    if (prior && (state.scheduleAssignments ?? []).some(row => row.templateSlotId === prior.responsibilityId)) throw new Error("Remove or edit this day's assignments before changing its responsibility.");
  } else if (week !== input.effectiveFrom || input.effectiveFrom < (newDailyPosition || newManagementPosition ? monday() : earliestResponsibilityWeek(state, prior?.responsibilityId))) {
    throw new Error(`Choose a Monday on or after ${earliestResponsibilityWeek(state, prior?.responsibilityId)}. Already scheduled weeks keep their saved definitions.`);
  }
  const responsibilityId = prior?.responsibilityId ?? nextId();
  if (!prior && (!/^RSP-[a-zA-Z0-9-]+$/.test(responsibilityId) || history.some(row => row.responsibilityId === responsibilityId) || !input.active)) throw new Error("Use a new active responsibility ID.");
  const previousHeadcount = prior?.slot.headcount ?? 1, headcount = input.headcount ?? previousHeadcount;
  if (headcount !== previousHeadcount && (input.department !== "Bar" || ![1,2].includes(headcount)))
    throw new Error("Bar responsibilities can use one or two positions. Other departments retain their existing position count.");
  const slot: ScheduleTemplateSlot = {...(prior?.slot ?? {id: responsibilityId, department: input.department, headcount: 1,
    eligibleFunctions: [input.department], required: false, severity: "INFORM", order: Math.max(-1, ...history.map(row => row.slot.order)) + 1}),
    name: input.name.trim(), start: input.start, end: input.end, headcount,
    weekdays: input.oneDay ? [new Date(`${input.effectiveFrom}T12:00:00Z`).getUTCDay()] : [...input.weekdays].sort((a,b) => a-b), archived: false,
    ...(input.dailyHours ? {dailyHours:true as const} : {}),
    ...(input.weekdayHours !== undefined ? {weekdayHours:structuredClone(input.weekdayHours)} : prior?.slot.weekdayHours ? {weekdayHours:undefined} : {})};
  const invalid = templateSlotError(slot); if (invalid) throw new Error(invalid);
  if (input.recurringPersonId !== undefined) {
    const people=state.people.filter(person=>person.id===input.recurringPersonId);
    if(input.department!=="Management"||input.oneDay||!input.recurringPersonId||people.length!==1||!personEligibleForSlot(people[0],slot))throw new Error("Repeating staffing requires one active eligible Management Person.");
  }
  const revision = (prior?.revision ?? 0) + 1;
  const definition: ScheduleResponsibilityDefinition = {id: `${responsibilityId}@${revision}`, responsibilityId, propertyId: schedulePropertyId,
    revision, effectiveFrom: input.effectiveFrom, oneDay: input.oneDay, active: input.active, slot,
    ...(input.recurringPersonId !== undefined ? {recurringPersonId:input.recurringPersonId} : {})};
  const next = {...state, scheduleResponsibilityDefinitions: [...(state.scheduleResponsibilityDefinitions ?? []), definition]};
  // Reject duplicates throughout the effective timeline, including already scheduled future changes.
  const boundaries = new Set([week, ...responsibilityHistory(next).map(row => weekStartForDate(row.effectiveFrom))]);
  for (const boundary of boundaries) {
    const names = responsibilitySlotsForWeek(next, boundary).map(row => `${row.department}:${row.name.toLowerCase()}`);
    if (new Set(names).size !== names.length) throw new Error("Responsibility names must be distinct within their department.");
  }
  return {...next, scheduleTemplateWeeks: state.scheduleTemplateWeeks?.map(snapshot => {
    if (snapshot.templateId !== operatingScheduleId || snapshot.weekStart < week || input.oneDay && snapshot.weekStart !== week) return snapshot;
    const slots = responsibilitySlotsForWeek(next, snapshot.weekStart);
    if ((newDailyPosition || newManagementPosition) && !templateEqual(snapshot.slots, responsibilitySlotsForWeek(state, snapshot.weekStart))) throw new Error("Saved week definitions differ from the current setup. Review the existing week before adding a position; nothing was changed.");
    const validKeys = new Set(slots.flatMap(slot => scheduleWeekDates(snapshot.weekStart).filter(date => slot.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay())).map(date => `${slot.id}:${date}`)));
    return {...snapshot, slots, overrides: Object.fromEntries(Object.entries(snapshot.overrides).filter(([key]) => validKeys.has(key)))};
  })};
}
