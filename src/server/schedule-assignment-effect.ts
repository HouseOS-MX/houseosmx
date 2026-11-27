import {isDeepStrictEqual as equal} from 'node:util';
import type {ToolsState} from '@/domain/tools';
import type {OneShiftChange} from '@/domain/schedule-assignment-readback';

/** Final physical before/after, after server attribution/preservation. Immutable
 * unrelated references compare in O(1); never stringify/traverse Event plans. */
export function onlyShiftEffect(before: unknown, after: unknown, candidate: OneShiftChange): boolean {
  const a = before as ToolsState, b = after as ToolsState, id = candidate.assignment.id;
  if (!a || !b || !Array.isArray(a.scheduleAssignments) || !Array.isArray(b.scheduleAssignments))
    return false;
  const allowed = ['scheduleAssignments', ...(candidate.hours ? ['scheduleTemplateWeeks'] : [])];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (!allowed.includes(key) && !equal(a[key as keyof ToolsState], b[key as keyof ToolsState]))
      return false;
  for (const rows of [a.scheduleAssignments, b.scheduleAssignments])
    if (
      rows.some(row => !row || typeof row.id !== 'string' || !row.id) ||
      new Set(rows.map(row => row.id)).size !== rows.length
    ) return false;

  const old = a.scheduleAssignments.filter(row => row.id === id),
    next = b.scheduleAssignments.filter(row => row.id === id);
  if (
    equal(old, next) ||
    !equal(
      a.scheduleAssignments.filter(row => row.id !== id),
      b.scheduleAssignments.filter(row => row.id !== id)
    )
  ) return false;
  if (!candidate.hours) return true;

  const {weekId, key} = candidate.hours,
    prior = a.scheduleTemplateWeeks?.filter(row => row.id === weekId),
    saved = b.scheduleTemplateWeeks?.filter(row => row.id === weekId),
    p = prior?.[0], n = saved?.[0], row = next[0], was = old[0];
  if (
    prior?.length !== 1 || saved?.length !== 1 || !p || !n || !row || !was ||
    row.templateWeekId !== weekId || key !== row.templateSlotId + ':' + row.date ||
    ['personId', 'date', 'function', 'location', 'activityId']
      .some(k => !equal(was[k as keyof typeof was], row[k as keyof typeof row]))
  ) return false;
  if (
    !equal(
      a.scheduleTemplateWeeks?.filter(row => row.id !== weekId),
      b.scheduleTemplateWeeks?.filter(row => row.id !== weekId)
    ) || !equal({...p, overrides: undefined}, {...n, overrides: undefined})
  ) return false;

  const without = (v: Record<string, unknown> | undefined) =>
    Object.fromEntries(Object.entries(v ?? {}).filter(([k]) => k !== key));
  return equal(without(p.overrides), without(n.overrides)) &&
    !equal(p.overrides?.[key], n.overrides?.[key]) &&
    equal(n.overrides?.[key], {start: row.start, end: row.end});
}
