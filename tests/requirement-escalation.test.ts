import {afterEach,describe,expect,it,vi} from 'vitest';
import {evaluateRequirementEscalation} from '@/server/requirement-engine';
import {summarizeOverviewRequirements} from '@/domain/overview-house-condition';
import {row} from './helpers/current-demand-fixture';
import type {Requirement} from '@/domain/requirement';

const due='2026-11-23T21:00:00.000Z';
const service=():Requirement=>({...row('synthetic-service'),deadline:due,policy:{...row('').policy,escalationPolicy:[{afterMinutes:0,level:'ATTENTION',notify:['Cleaning']},{afterMinutes:30,level:'MANAGER',notify:['Management']}] }});
afterEach(()=>vi.useRealTimers());
describe('published escalation deadlines',()=>{
 it.each(['2026-11-23T13:10:23.091Z','2026-11-23T20:59:59.999Z'])('does not escalate a zero-minute policy before its deadline at %s',at=>{
  vi.useFakeTimers();vi.setSystemTime(new Date(at));const r=service(),before=JSON.stringify(r);
  expect(evaluateRequirementEscalation(r,true)).toMatchObject({level:'NONE',notify:[],overdueMinutes:0,acknowledged:true});
  expect(JSON.stringify(r)).toBe(before);
 });
 it.each([['2026-11-23T21:00:00.000Z','ATTENTION',0],['2026-11-23T21:29:59.999Z','ATTENTION',29],['2026-11-23T21:30:00.000Z','MANAGER',30]] as const)('keeps the original escalation boundary at %s',(at,level,minutes)=>{
  vi.useFakeTimers();vi.setSystemTime(new Date(at));expect(evaluateRequirementEscalation(service())).toMatchObject({level,overdueMinutes:minutes});
 });
 it('respects an explicit Mexico City offset and next-day midnight',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-24T05:59:59.999Z'));
  expect(evaluateRequirementEscalation({...service(),deadline:'2026-11-24T00:00:00-06:00'}).level).toBe('NONE');
  vi.setSystemTime(new Date('2026-11-24T06:00:00.000Z'));
  expect(evaluateRequirementEscalation({...service(),deadline:'2026-11-24T00:00:00-06:00'}).level).toBe('ATTENTION');
 });
 it('preserves the existing Mexico City interpretation of legacy clock-only deadlines',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-23T20:59:59Z'));
  expect(evaluateRequirementEscalation({...service(),deadline:'15:00'}).level).toBe('NONE');
  vi.setSystemTime(new Date(due));
  expect(evaluateRequirementEscalation({...service(),deadline:'15:00'}).level).toBe('ATTENTION');
 });
 it('does not remove an independently high-priority risk while its deadline is still ahead',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-23T13:10:23Z'));
  const r={...service(),priority:'HIGH' as const},decision=evaluateRequirementEscalation(r);
  expect(decision.level).toBe('NONE');
  expect(summarizeOverviewRequirements([{priority:r.priority,status:r.status,policySource:r.policy.source,escalated:decision.level!=='NONE',overdue:false,creationIncomplete:false,deadlineIncomplete:false}]).atRisk).toBe(1);
 });
 it('keeps the existing nonnegative readout when a future deadline has no escalation policy',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-23T13:10:23Z'));
  const r=service();r.policy.escalationPolicy=[];
  expect(evaluateRequirementEscalation(r)).toMatchObject({level:'NONE',reason:'No published escalation policy',overdueMinutes:0});
 });
 it.each(['VERIFIED','CANCELLED','SUPERSEDED'] as const)('leaves %s outcomes un-escalated',status=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-24T06:00:00Z'));
  expect(evaluateRequirementEscalation({...service(),status}).level).toBe('NONE');
 });
 it('keeps missing and unresolved deadlines explicitly unavailable',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date(due));
  expect(evaluateRequirementEscalation({...service(),deadline:undefined})).toMatchObject({level:'NONE',overdueMinutes:null});
  const r=service();r.policy={...r.policy,deadlineIssue:{code:'AMBIGUOUS_HISTORICAL_DEADLINE',status:'UNRESOLVED',sourceRef:r.sourceRef,rawDeadline:'unknown'}};
  expect(evaluateRequirementEscalation(r)).toMatchObject({level:'NONE',overdueMinutes:null});
 });
});
