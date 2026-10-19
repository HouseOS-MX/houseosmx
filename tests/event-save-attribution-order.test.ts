import {describe,expect,it} from 'vitest';
import {preserveHumanAttribution} from '@/server/human-attribution-writer';
import {executionPlanError} from '@/domain/event-execution-plan';
import type {EventPlan} from '@/domain/tools';

const actor={actorUserId:'local-original',actorName:'Local original actor',actorUserCode:'81',actorRole:'General Manager'};
const action={id:'local-action',task:'Historical excluded action',status:'OPEN' as const,department:'Activities' as const,humanAttribution:{updated:actor},executionRequired:false};
const previous:EventPlan={id:'local-plan',eventId:'local-event',status:'PUBLISHED',intention:'Original',guestPromise:'Original',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:[action]};

describe('Event save attribution preservation at the JSONB boundary',()=>{
 it('keeps unchanged JSONB-ordered rows serialized identically without mutating their history',()=>{
  const before=JSON.stringify(previous),saved=preserveHumanAttribution(previous,structuredClone(previous)) as EventPlan;
  expect(JSON.stringify(saved)).toBe(before);expect(JSON.stringify(previous)).toBe(before);
  expect(executionPlanError({...saved,intention:'Unrelated new intention'},previous)).toBeNull();
 });
 it('restores omitted provenance in canonical order and discards forged replacement provenance',()=>{
  const submitted=structuredClone(previous);delete submitted.departmentWork![0].humanAttribution;
  const restored=preserveHumanAttribution(previous,submitted) as EventPlan;
  expect(JSON.stringify(restored)).toBe(JSON.stringify(previous));
  const forged=structuredClone(previous);forged.departmentWork![0].humanAttribution={updated:{...actor,actorUserId:'forged-actor'}};
  expect(JSON.stringify(preserveHumanAttribution(previous,forged))).toBe(JSON.stringify(previous));
 });
 it('still rejects genuine edits to an unexplained exclusion and accepts an explicit reason',()=>{
  const edited={...previous,departmentWork:[{...action,task:'Genuinely changed excluded action'}]};
  const protectedEdit=preserveHumanAttribution(previous,edited) as EventPlan;
  expect(executionPlanError(protectedEdit,previous)).toBe('Non-execution actions require an explicit exclusion reason.');
  const explained={...edited,departmentWork:[{...edited.departmentWork[0],executionExclusionReason:'Explicit synthetic operating exclusion'}]};
  expect(executionPlanError(preserveHumanAttribution(previous,explained) as EventPlan,previous)).toBeNull();
  expect(previous.departmentWork![0]).toEqual(action);
 });
 it('does not restore deleted operational fields or alter new values while protecting only captured actors',()=>{
  const submitted={...previous,notes:'Genuine new notes',departmentWork:[{...action,task:'New outcome',executionExclusionReason:'Explicit synthetic reason'}]};
  delete (submitted.departmentWork[0] as Partial<typeof action>).status;
  const saved=preserveHumanAttribution(previous,submitted) as EventPlan;
  expect(saved.notes).toBe('Genuine new notes');expect(saved.departmentWork![0].task).toBe('New outcome');
  expect(saved.departmentWork![0].status).toBeUndefined();expect(saved.departmentWork![0].humanAttribution).toEqual(action.humanAttribution);
  expect(executionPlanError(saved,previous)).toBe('Invalid action department or status.');
 });
});
