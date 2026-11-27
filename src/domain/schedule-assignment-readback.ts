import type {ScheduleChange} from './schedule-write';
import type {ScheduleAssignment} from './tools';
import type {AccessProfile} from '@/config/access/permissions';
import {templateEqual} from './schedule-templates';

type Hours = {weekId: string; key: string};
export type OneShiftChange = {assignment: ScheduleChange; hours?: Hours};
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};

/** One assignment, optionally its one linked dated hours override. No arbitrary
 * template/publication/week changes or multi-seat edits qualify. */
export function oneShiftChange(body: Record<string, unknown>): OneShiftChange | null {
  if (
    body.mode !== 'EDIT' || !Array.isArray(body.changes) ||
    body.changes.length < 1 || body.changes.length > 2
  ) return null;

  const rows = body.changes.filter((c: ScheduleChange) => c?.key === 'scheduleAssignments'),
    weeks = body.changes.filter((c: ScheduleChange) => c?.key === 'scheduleTemplateWeeks');
  if (rows.length !== 1 || rows.length + weeks.length !== body.changes.length) return null;
  const c = rows[0] as ScheduleChange;
  if (
    typeof c.id !== 'string' || !c.id || c.id.length > 200 ||
    !('before' in c) || !('next' in c)
  ) return null;
  for (const row of [c.before, c.next])
    if (row !== null && record(row).id !== c.id) return null;
  if (c.before === null && c.next === null) return null;
  if (
    c.before !== null && c.next !== null &&
    ['personId', 'date', 'function', 'activityId', 'templateWeekId', 'templateSlotId', 'templateSeat', 'status']
      .some(k => !templateEqual(record(c.before)[k], record(c.next)[k]))
  ) return null;
  if (!weeks.length) return {assignment: c};

  const a = record(c.before), b = record(c.next), w = weeks[0] as ScheduleChange,
    old = record(w.before), next = record(w.next);
  if (
    !Object.keys(a).length || !Object.keys(b).length ||
    typeof b.templateWeekId !== 'string' || b.templateWeekId !== w.id ||
    old.id !== w.id || next.id !== w.id ||
    typeof b.templateSlotId !== 'string' || typeof b.date !== 'string' ||
    ['personId', 'date', 'function', 'location', 'activityId'].some(k => !templateEqual(a[k], b[k]))
  ) return null;

  const key = b.templateSlotId + ':' + b.date,
    prior = record(old.overrides), after = record(next.overrides);
  if (
    !templateEqual({...old, overrides: undefined}, {...next, overrides: undefined}) ||
    !templateEqual(
      Object.fromEntries(Object.entries(prior).filter(([k]) => k !== key)),
      Object.fromEntries(Object.entries(after).filter(([k]) => k !== key))
    )
  ) return null;
  if (
    !templateEqual(after[key], {start: b.start, end: b.end}) ||
    templateEqual(prior[key], after[key])
  ) return null;
  return {assignment: c, hours: {weekId: w.id, key}};
}

export type ShiftMutation = {
  version: 1; id: string; fromRevision: number; revision: number;
  completeOneShift: true; hours?: Hours
};
export type AssignmentProjection = {
  scope: 'tools:assignment'; kind: 'SCHEDULE_ASSIGNMENT'; id: string; complete: true;
  revision: number; updatedAt: string; updatedBy: string; accessHash: string;
  state: {scheduleAssignments: ScheduleAssignment[]};
  hours?: Hours & {value: {start: string; end: string}}
};

export function scheduleAccessIdentity(
  user: {id: string; role: string},
  profile: Pick<AccessProfile, 'properties' | 'permissions'>
) {
  const list = (v: string[] | 'ALL') => v === 'ALL' ? 'ALL' : [...new Set(v)].sort();
  return JSON.stringify([
    '8335835769864192', user.id, user.role, list(profile.properties), list(profile.permissions)
  ]);
}

export async function scheduleAccessHash(identity: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
