import type {ScheduleAssignment} from './tools';
import {responsibilityAppliesOnDate, responsibilityAssignments} from './schedule-responsibilities';
import {scheduleDuration} from './schedule-roster';
import {slotOnDate, type ScheduleTemplateWeek} from './schedule-templates';

// A timed opening is a seat in a dated shift. Only the existing publication
// validator decides whether that opening blocks publication.
export function timedOpenings(snapshot: ScheduleTemplateWeek, date: string, rows: ScheduleAssignment[]) {
  const starts = rows.filter(row => row.date === date && row.status !== 'ARCHIVED');
  const openings = snapshot.slots.flatMap(slot => {
    if (slot.department === 'Activities' || !responsibilityAppliesOnDate(snapshot, slot, date)) return [];
    const {start, end} = slotOnDate(snapshot, slot, date);
    if (scheduleDuration({start, end}) === null) return [];
    const filled = responsibilityAssignments({scheduleAssignments: starts}, snapshot, slot, date).length;
    if (filled >= slot.headcount) return [];
    return [{id: slot.id, department: slot.department, name: slot.name, start, end, remaining: slot.headcount - filled}];
  });
  return openings.sort((a,b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}

export type TimedOpening = ReturnType<typeof timedOpenings>[number];
