import type {RosterPerson, ScheduleAssignment, ToolsState} from "./tools";
import {operatingResponsibilities, operatingScheduleCutover, operatingScheduleId} from "@/config/operations/schedule-responsibilities";
import {canonicalScheduleAssignment, scheduleDuration, scheduleEditedState, scheduleWeekDates, validateScheduleCandidate, weekStartForDate} from "./schedule-roster";
import {housekeepingRole, scheduledSlotDay, slotDayKey, slotOnDate, templateEqual, templateSlotAssignment, templateWeekFor, type ScheduleTemplateSlot, type ScheduleTemplateWeek} from "./schedule-templates";
import {saveResponsibilityDefinition,pendingBarResponsibilities,responsibilitySlotsForWeek, type DefinitionState} from "./schedule-responsibility-definitions";
import {positionName,occurrenceName,scheduleColumns} from './schedule-columns';

export function operatingWeek(state: DefinitionState, weekStart: string, propertyId = "8335835769864192"): ScheduleTemplateWeek {
  const previous = templateWeekFor(state, weekStart, propertyId);
  if (previous?.templateId === operatingScheduleId) return previous;
  return {
    id: previous && !previous.published ? previous.id : `OPERATING-${propertyId}-${weekStart}`,
    propertyId, weekStart, templateId: operatingScheduleId, templateVersion: 1,
    templateName: "Apapacho operating schedule", slots: responsibilitySlotsForWeek(state, weekStart),
    overrides: {}, published: state.schedulePublications?.[weekStart]?.status === "PUBLISHED",
  };
}

/** Server-checkable background configuration, never a client-defined staffing policy. */
export function isOperatingWeek(snapshot: ScheduleTemplateWeek, state: DefinitionState = {}): boolean {
  return snapshot.templateId === operatingScheduleId && snapshot.templateVersion === 1 &&
    snapshot.propertyId === "8335835769864192" && snapshot.weekStart >= operatingScheduleCutover &&
    snapshot.templateName === "Apapacho operating schedule" && templateEqual(snapshot.slots, responsibilitySlotsForWeek(state, snapshot.weekStart));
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

export function responsibilityAppliesOnDate(snapshot: ScheduleTemplateWeek, slot: ScheduleTemplateSlot, date: string): boolean {
  return !slot.archived && scheduleWeekDates(snapshot.weekStart).includes(date) &&
    scheduledSlotDay(snapshot,slot,date);
}

/** Match defined operating truth only; an assignment cannot introduce a responsibility. */
export function responsibilityForAssignment(snapshot: ScheduleTemplateWeek, row: Omit<ScheduleAssignment, "id">): ScheduleTemplateSlot | undefined {
  if (row.location !== (snapshot.propertyId === "8335835769864192" ? "Apapacho" : snapshot.propertyId)) return undefined;
  if (!scheduleWeekDates(snapshot.weekStart).includes(row.date)) return undefined;
  return snapshot.slots.find(slot => {
    if (slot.archived || row.function !== slot.department || !scheduledSlotDay(snapshot,slot,row.date)) return false;
    if (row.templateWeekId) return row.templateWeekId === snapshot.id && row.templateSlotId === slot.id;
    const time = slotOnDate(snapshot, slot, row.date);
    const approvedLegacyAlias = snapshot.templateId === operatingScheduleId &&
      operatingResponsibilities.some(approved => approved.id === slot.id && approved.department === slot.department) &&
      ["Shift", "Reception"].includes(row.position);
    return (row.position === slot.name || approvedLegacyAlias) && row.start === time.start && row.end === time.end;
  });
}

/** Exact legacy matches project without rewriting their stored historical fields. */
export function responsibilityAssignments(state: Pick<ToolsState, "scheduleAssignments">, snapshot: ScheduleTemplateWeek, slot: ScheduleTemplateSlot, date: string) {
  return state.scheduleAssignments.filter(row => row.date === date && responsibilityForAssignment(snapshot, row)?.id === slot.id);
}

/** No fallback label for unmapped rows in the current operating schedule. */
export function assignmentResponsibilityName(state: DefinitionState, row: ScheduleAssignment): string | null {
  if (row.date < operatingScheduleCutover) return null;
  return responsibilityForAssignment(operatingWeek(state, weekStartForDate(row.date)), row)?.name ?? null;
}

export function draftOperatingWeek(state: ToolsState, weekStart: string, previous=state.scheduleAssignments): ToolsState {
  return scheduleEditedState({...state,scheduleAssignments:previous}, state.scheduleAssignments, new Set([weekStart]),true);
}

export function responsibilityEligibility(state: ToolsState, slot: ScheduleTemplateSlot, date: string, start: string, end: string, person: RosterPerson, rowId?: string): string | null {
  if (!person.active) return "Inactive";
  if (slot.dailyHours && !housekeepingRole(person)) return "Requires a Housekeeping or Night work profile.";
  if (slot.eligibleStaffType && person.staffType !== slot.eligibleStaffType) return `Requires ${slot.eligibleStaffType.toLowerCase()}`;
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
  const occupied = new Set(rows.map((row,index) => row.templateSeat ?? index));
  const seat = previous ? previous.templateSeat ?? rows.findIndex(row => row.id === previous.id)
    : Array.from({length:slot.headcount},(_,index) => index).find(index => !occupied.has(index));
  if (seat === undefined) throw new Error("This responsibility already has its required people.");
  const canonical = {...templateSlotAssignment(next, snapshot.id, slot.id, date, seat, personId), id: previous?.id ?? nextId()};
  const issues = validateScheduleCandidate(next.scheduleAssignments, next.people, weekStart, canonical);
  if (issues.length) throw new Error(issues.map(issue => issue.message).join("\n"));
  return draftOperatingWeek({...next, scheduleAssignments: previous
    ? next.scheduleAssignments.map(row => row.id === previous.id ? canonical : row)
    : [...next.scheduleAssignments, canonical]}, weekStart,state.scheduleAssignments);
}

// Display-only entry points. Persist just the dated position once a shift is saved.
export function emptyDepartmentSlots(snapshot: ScheduleTemplateWeek): ScheduleTemplateSlot[] {
  return (["Maintenance","Night"] as const)
    .filter(department=>!snapshot.slots.some(slot=>!slot.archived&&slot.department===department))
    .map(department=>({id:"EMPTY-"+department,department,name:department,order:snapshot.slots.length,
      eligibleFunctions:[department],required:false,severity:"INFORM",archived:false,
      headcount:1,start:"",end:"",weekdays:[]}));
}

export function addDatedShift(state: ToolsState, weekStart: string, slotId: string, date: string, start: string, end: string, personId: string, nextId: () => string, nextPositionId?: () => string): ToolsState {
  const snapshot = operatingWeek(state, weekStart);
  const source = snapshot.slots.find(row => row.id === slotId && !row.archived)
    ?? pendingBarResponsibilities(state).find(row=>row.responsibilityId===slotId)?.slot
    ?? emptyDepartmentSlots(snapshot).find(slot=>slot.id===slotId);
  const datedSource = state.scheduleResponsibilityDefinitions?.find(row=>row.responsibilityId===slotId && row.oneDay);
  if (!source || source.department === "Activities" || !scheduleWeekDates(weekStart).includes(date))
    throw new Error("Choose an existing position in this week.");
  const slot = source;
  if (datedSource || !slot.weekdays.length) {
    if (!nextPositionId || !isOperatingWeek(snapshot,state) || responsibilityAppliesOnDate(snapshot,slot,date))
      throw new Error("Review the current position and date before adding a shift.");
    const name=datedSource?positionName(slot,datedSource.effectiveFrom):slot.name;
    const existing=scheduleColumns(snapshot.slots.filter(s=>!s.archived).map(s=>({key:s.id,slot:s,name:s.name,department:s.department})),state);
    if(existing.some(column=>column.department===slot.department&&column.name===name&&column.byDate?.has(date)))
      throw new Error("This shift already exists. Reopen the day to assign it.");
    const id=nextPositionId();
    const prepared=saveResponsibilityDefinition(state,{department:slot.department,name:occurrenceName(name,date),
      effectiveFrom:date,start,end,weekdays:[],oneDay:true,active:true,headcount:slot.headcount},()=>id);
    return assignResponsibility(prepared,weekStart,id,date,personId,nextId);
  }
  if (responsibilityAppliesOnDate(snapshot,slot,date))
    throw new Error("This shift is already scheduled. Reopen the day to assign it.");
  const dated = changeResponsibilityTimes(state,weekStart,slotId,date,start,end);
  if (responsibilityAssignments(dated,operatingWeek(dated,weekStart),slot,date).length)
    throw new Error("A saved shift matches these hours. Review existing assignments first.");
  return assignResponsibility(dated,weekStart,slotId,date,personId,nextId);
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
  return scheduleEditedState({...changed,scheduleAssignments:state.scheduleAssignments},assignments,new Set([weekStart]),true);
}
