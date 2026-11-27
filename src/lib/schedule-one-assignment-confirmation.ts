import {oneShiftChange, type AssignmentProjection} from '@/domain/schedule-assignment-readback';
import type {ToolsState} from '@/domain/tools';

/** Partial state cannot enter the shared runtime. Rebuild only after the server
 * attests the complete physical write affected exactly this assignment, against
 * the same complete base and scope. A newer source requires a full read. */
export function assignmentReadbackEnvelope(value: unknown, input: {
  body: Record<string, unknown>; before: ToolsState; baseRevision: number;
  latestRevision: number; receipt: Record<string, unknown>; accessHash: string
}) {
  const row = value as AssignmentProjection, candidate = oneShiftChange(input.body),
    c = candidate?.assignment,
    proof = input.receipt.shiftMutation as Record<string, unknown> | undefined;
  if (
    !c || !proof || proof.version !== 1 || proof.id !== c.id ||
    proof.fromRevision !== input.baseRevision || proof.revision !== input.receipt.revision ||
    proof.completeOneShift !== true || input.receipt.revision !== input.baseRevision + 1
  ) throw Error('Complete one-shift mutation is not proven.');
  if (JSON.stringify(proof.hours ?? null) !== JSON.stringify(candidate?.hours ?? null))
    throw Error('The linked hours mutation is not proven.');
  if (
    !row || row.scope !== 'tools:assignment' || row.kind !== 'SCHEDULE_ASSIGNMENT' ||
    row.id !== c.id || row.complete !== true || row.accessHash !== input.accessHash ||
    !Number.isSafeInteger(row.revision) || row.revision < input.baseRevision + 1 ||
    typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt)) ||
    typeof row.updatedBy !== 'string' || !row.state ||
    Object.keys(row.state).join(',') !== 'scheduleAssignments' ||
    !Array.isArray(row.state.scheduleAssignments)
  ) throw Error('Assignment confirmation is incomplete or belongs to another scope.');
  if (
    row.state.scheduleAssignments.length > 1 ||
    row.state.scheduleAssignments.some(r => !r || r.id !== c.id)
  ) throw Error('Assignment confirmation identity is not unique.');
  if (row.revision !== input.receipt.revision || input.latestRevision !== input.baseRevision)
    return null;

  const old = input.before.scheduleAssignments.filter(r => r.id === c.id);
  if (old.length > 1) throw Error('Original assignment identity is not unique.');
  const next = row.state.scheduleAssignments[0],
    assignments = input.before.scheduleAssignments.flatMap(r => r.id === c.id ? next ? [next] : [] : [r]);
  if (!old.length && next) assignments.push(next);
  let weeks = input.before.scheduleTemplateWeeks;
  if (candidate?.hours) {
    const {weekId, key} = candidate.hours,
      found = weeks?.filter(week => week.id === weekId), hours = row.hours;
    if (
      found?.length !== 1 || !hours || hours.weekId !== weekId || hours.key !== key ||
      !next || hours.value.start !== next.start || hours.value.end !== next.end
    ) throw Error('Dated hours readback does not match the shift.');
    weeks = weeks!.map(week => week.id === weekId
      ? {...week, overrides: {...week.overrides, [key]: hours.value}} : week);
  } else if (row.hours) throw Error('Unexpected dated hours in one-row confirmation.');
  return {
    scope: 'tools', revision: row.revision, updatedAt: row.updatedAt, updatedBy: row.updatedBy,
    state: {
      ...input.before, scheduleAssignments: assignments,
      ...(candidate?.hours ? {scheduleTemplateWeeks: weeks} : {})
    }
  };
}
