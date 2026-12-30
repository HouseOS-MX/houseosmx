import { sections, observations } from "./house-manager-checklist";

export type DayFields = Record<string, string>;
export type FieldChange = { id: string; before: string; after: string };
export type DayView = { fields: DayFields; updatedAt: string | null; updatedBy: string | null };
export const checkIds = sections.flatMap(section => section.checks.map(check => check.id));
// Keep saved entries and edits from already-open tabs valid. Only active IDs count toward progress.
const storedChecks = new Set([...checkIds, "bar-activity-1"]);
const notes = new Set([...observations.map(note => note.id), ...sections.map(section => section.gapId)]);

export function isOperatingDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + "T12:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function validField(id: string, value: unknown): value is string {
  if (storedChecks.has(id)) return value === "" || value === "yes";
  return notes.has(id) && typeof value === "string" && value.length <= 12000;
}

export function validChanges(input: unknown): input is FieldChange[] {
  return Array.isArray(input) && input.length > 0 && input.length <= storedChecks.size + notes.size
    && new Set(input.map(change => change?.id)).size === input.length
    && input.every(change => change && validField(change.id, change.before) && validField(change.id, change.after));
}

export function validFields(input: unknown): input is DayFields {
  return !!input && typeof input === "object" && !Array.isArray(input)
    && Object.entries(input).every(([id, value]) => validField(id, value));
}

// Repeated saves are harmless. Edits to different checks or observations can be merged.
export function mergeDay(fields: DayFields, changes: FieldChange[]) {
  const next = { ...fields };
  for (const { id, before, after } of changes) {
    const current = fields[id] ?? "";
    if (current !== before && current !== after) return null;
    if (after) next[id] = after;
    else delete next[id];
  }
  return next;
}
