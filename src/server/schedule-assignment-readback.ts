import {createHash} from 'node:crypto';
import {readSharedDocumentFields, type StoredUser} from './house-store';
import {toolsActorScope} from './scoped-tools-access';
import {hasPropertyAccess, type AccessProfile} from '@/config/access/permissions';
import {scheduleAccessIdentity, type AssignmentProjection} from '@/domain/schedule-assignment-readback';
import {templateEqual} from '@/domain/schedule-templates';
import {weekStartForDate} from '@/domain/schedule-roster';
import type {ToolsState} from '@/domain/tools';

const headers = {'cache-control': 'no-store'};
/** One atomic field projection; no full Tools/rollover/provider read. All source
 * assignments are inspected for true absence/duplicates before returning one. */
export async function readScheduleAssignment(
  id: string, access: {user: StoredUser; profile: AccessProfile}, templateWeek?: string
) {
  if (!id || id.length > 200 || templateWeek !== undefined && (!templateWeek || templateWeek.length > 200))
    return Response.json({error: 'Choose one valid assignment.'}, {status: 400, headers});
  if (
    (process.env.CLOUDBEDS_PROPERTY_ID || '8335835769864192') !== '8335835769864192' ||
    !hasPropertyAccess(access.profile, '8335835769864192')
  ) return Response.json({error: 'Property access required.'}, {status: 403, headers});

  const doc = await readSharedDocumentFields('tools', [
    'people', 'scheduleAssignments', ...(templateWeek ? ['scheduleTemplateWeeks'] : [])
  ]), state = doc?.state as ToolsState | undefined;
  if (
    !doc || !Number.isSafeInteger(doc.revision) || doc.revision < 1 || !state ||
    !Array.isArray(state.people) || !Array.isArray(state.scheduleAssignments) ||
    typeof doc.updatedAt !== 'string' || !Number.isFinite(Date.parse(doc.updatedAt)) ||
    typeof doc.updatedBy !== 'string'
  ) return Response.json({error: 'Complete saved Schedule evidence is unavailable.'}, {status: 503, headers});
  if (state.scheduleAssignments.some(row => !row || typeof row.id !== 'string' || !row.id))
    return Response.json({error: 'Saved assignment identities are incomplete.'}, {status: 409, headers});
  const rows = state.scheduleAssignments.filter(row => row.id === id);
  if (rows.length > 1)
    return Response.json({error: 'Saved assignment identity is not unique.'}, {status: 409, headers});
  if (
    rows[0] && !toolsActorScope(state, access.profile, access.user)
      .schedule(rows[0] as unknown as Record<string, unknown>)
  ) return Response.json({error: 'Assignment is outside current Schedule access.'}, {status: 403, headers});

  let hours: AssignmentProjection['hours'];
  if (templateWeek) {
    const row = rows[0], weeks = state.scheduleTemplateWeeks?.filter(week => week.id === templateWeek),
      week = weeks?.[0], slots = week?.slots.filter(slot => slot.id === row?.templateSlotId),
      key = row?.templateSlotId + ':' + row?.date, value = week?.overrides?.[key];
    if (
      !row || row.templateWeekId !== templateWeek || weeks?.length !== 1 || !week ||
      week.weekStart !== weekStartForDate(row.date) || slots?.length !== 1 ||
      slots[0].department !== row.function || !value ||
      !templateEqual(value, {start: row.start, end: row.end})
    ) return Response.json({error: 'The linked dated hours are not uniquely confirmed.'}, {status: 409, headers});
    hours = {weekId: templateWeek, key, value};
  }
  const result: AssignmentProjection = {
    scope: 'tools:assignment', kind: 'SCHEDULE_ASSIGNMENT', id, complete: true,
    revision: doc.revision, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy,
    accessHash: createHash('sha256').update(scheduleAccessIdentity(access.user, access.profile)).digest('hex'),
    state: {scheduleAssignments: rows}, ...(hours ? {hours} : {})
  };
  return Response.json(result, {headers});
}
