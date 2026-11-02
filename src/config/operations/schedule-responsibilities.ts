import type {ScheduleTemplateSlot} from "@/domain/schedule-templates";

// Approved operating responsibilities. Existing historical rosters are not policy.
export const operatingScheduleCutover = "2026-09-28";
export const operatingScheduleId = "APAPACHO-OPERATING-RESPONSIBILITIES";
export const operatingResponsibilities: readonly ScheduleTemplateSlot[] = [
  ["FD-STAFF-AM", "FD Staff AM", "07:00", "14:00"],
  ["FD-VOLUNTEER-AM", "FD Volunteer AM", "11:00", "16:00"],
  ["FD-STAFF-PM", "FD Staff PM", "14:00", "21:00"],
  ["FD-VOLUNTEER-PM", "FD Volunteer PM", "16:00", "21:00"],
].map(([id, name, start, end], order) => ({
  id, name, start, end, order, department: "Front Desk",
  weekdays: [0, 1, 2, 3, 4, 5, 6], headcount: 1,
  eligibleFunctions: ["Front Desk"], required: true, severity: "BLOCK", archived: false,
  // Staff/Volunteer is context in this phase; missing classification is not exclusion.
}));

// Available to configure, not recurring coverage. No days, times or shifts exist yet.
export const unconfiguredBarResponsibilities: readonly ScheduleTemplateSlot[] = [
  ["RSP-BAR-OPENING-COVERAGE", "Bar opening coverage"],
  ["RSP-BAR-VOLUNTEER-COVERAGE", "Bar volunteer coverage"],
].map(([id, name], index) => ({
  id, name, department: "Bar", start: "", end: "", weekdays: [], headcount: 1,
  eligibleFunctions: ["Bar"], required: false, severity: "INFORM", archived: false,
  order: operatingResponsibilities.length + index,
}));
