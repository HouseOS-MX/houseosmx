import {describe,expect,it} from 'vitest';
import {appliedActivityPlan,generateRecurringActivities,mexicoCityClock,recurringPlanDates,saveRecurringSeries,upgradeRecurringSeriesStandard} from '@/domain/activity-recurrence';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import type {EventDepartmentWork as Work} from '@/domain/tools';
import {recurrenceSeries,recurrenceState} from './fixtures/recurring-activity';

const clock=mexicoCityClock(new Date('2026-12-30T15:00Z'));
const owner={id:'test-owner',label:'Test owner',mode:'USER',permissions:'ALL',properties:'ALL'} as const;
const actor={id:'test-owner',displayName:'Test owner',userCode:'81'};
function fixture(){
 const state=recurrenceState(),standard=state.standards[0],definition=standard.activityDefinition!;
 const series={...recurrenceSeries(),weekday:3,startDate:'2026-11-18',endDate:'2027-01-06'};
 const row=(id:string,phase:Work['phase'],scheduledAt?:string):Work=>({
  id,sourceActionId:id,phase,scheduledAt,department:'Activities',owner:'Activities',task:id,status:'OPEN',
 });
 definition.successMeasures=[];
 definition.departmentWork=[
  row('prepare','BEFORE','2026-11-17T15:30'),row('check','BEFORE','2026-11-25T17:30'),
  row('host','DURING','2026-11-18T20:15'),{...row('music','DURING','2026-11-25T21:00'),dependencyIds:['host']},
  row('close','AFTER','2026-11-18T23:30'),row('reset','AFTER','2026-11-25T00:00'),
  row('review','AFTER','2026-11-19T09:00'),row('follow-up','AFTER','2026-11-26T12:00'),row('untimed','BEFORE'),
 ];
 return {state,standard,definition,series};
}

describe('weekly checklists built from multiple copies of a service night',()=>{
 it('dates each week independently, with a fresh checklist, dependency IDs and an overnight close',()=>{
  const {state,series}=fixture(),before=structuredClone(state);
  const next=saveRecurringSeries(state,series,clock).state;
  expect(state).toEqual(before);
  expect(next.eventPlans).toHaveLength(2);
  const [first,second]=next.eventPlans.map(p=>p.departmentWork!);
  expect(first.map(w=>w.scheduledAt)).toEqual(['2026-12-29T15:30','2026-12-30T17:30','2026-12-30T20:15','2026-12-30T21:00',
   '2026-12-30T23:30','2026-12-31T00:00','2026-12-31T09:00','2026-12-31T12:00',undefined]);
  expect(second.map(w=>w.scheduledAt)).toEqual(['2027-01-05T15:30','2027-01-06T17:30','2027-01-06T20:15','2027-01-06T21:00',
   '2027-01-06T23:30','2027-01-07T00:00','2027-01-07T09:00','2027-01-07T12:00',undefined]);
  expect(second[3].dependencyIds).toEqual([second[2].id]);
  expect(second[2].id).not.toBe(first[2].id);
  first[2].status='DONE';first[2].observation='Completed on the first night';
  expect(second[2].status).toBe('OPEN');
  const baseline=structuredClone(next);
  const refreshed=generateRecurringActivities(next,series.id,mexicoCityClock(new Date('2027-01-05T15:00Z')));
  expect(refreshed.created).toBe(0);
  expect(refreshed.state.eventPlans).toEqual(baseline.eventPlans);
 });
 it('upgrades a legacy midnight reset edited to closing time without shifting the close back a night',()=>{
  const {state,series,standard,definition}=fixture();
  const reset=definition.departmentWork[5];
  reset.scheduledAt='2026-11-18T00:00';
  const next=saveRecurringSeries(state,series,clock).state;
  const newer=structuredClone(standard);
  newer.id='standard-v7';newer.version=7;
  Object.assign(newer.activityDefinition!.departmentWork[5],{stage:'live',scheduledAt:'2026-11-17T23:00'});
  next.standards.push(newer);
  const prior=next.eventPlans[0];
  prior.departmentWork![5].observation='Earlier result';
  prior.departmentWork![5].status='DONE';
  const original=structuredClone(next);
  const upgraded=upgradeRecurringSeriesStandard(next,series.id,newer.id,'Owner',mexicoCityClock(new Date('2026-12-31T07:00Z'))).state;
  expect(upgraded.eventPlans[0]).toEqual(original.eventPlans[0]);
  expect(upgraded.eventPlans[1].departmentWork![5]).toMatchObject({scheduledAt:'2027-01-06T23:00',status:'OPEN',stage:'live'});
  expect(upgraded.eventPlans[1].departmentWork![0].scheduledAt).toBe('2027-01-05T15:30');
  expect(upgraded.eventPlans[1].departmentWork![7].scheduledAt).toBe('2027-01-07T12:00');
  expect(next).toEqual(original);
 });
 it.each([
  {stage:'after',scheduledAt:'2026-11-17T23:00'},
  {stage:'live',scheduledAt:'2026-11-17T11:00'},
  {stage:'live',scheduledAt:'2026-11-16T23:00'},
  {stage:'live',scheduledAt:'2026-11-17T23:00',daysBefore:1},
 ] as const)('refuses unanchored follow-up work %j',change=>{
  const {state,series,definition}=fixture();
  Object.assign(definition.departmentWork[5],change);
  expect(()=>saveRecurringSeries(state,series,clock)).toThrow(/reset/);
 });
 it('reapplies the pinned Standard with the same dated rows, keeping existing observations',()=>{
  const {state,series,standard}=fixture(),next=saveRecurringSeries(state,series,clock).state;
  const plan=next.eventPlans[0],event=next.calendarEvents[0];
  plan.departmentWork![1].status='BLOCKED';plan.departmentWork![1].blockedReason='Waiting';
  const before=structuredClone(next);
  expect(appliedActivityPlan(next,event,standard,plan)).toEqual(plan);
  const moved={...event,date:'2026-12-31',recurrenceOverride:true};
  const after=appliedActivityPlan(next,moved,standard,plan).departmentWork!;
  expect(after[1]).toMatchObject({status:'BLOCKED',blockedReason:'Waiting',scheduledAt:'2026-12-31T17:30'});
  expect(after[5].scheduledAt).toBe('2027-01-01T00:00');
  expect(next).toEqual(before);
  expect(()=>appliedActivityPlan({...next,activityRecurrenceSeries:[]},event,standard,plan)).toThrow(/series/);
 });
 it('retains the server check for exact legacy inheritance and rejects forged times',()=>{
  const {state,definition,series}=fixture();
  definition.departmentWork.push({id:'legacy',task:'Reference',department:'Activities',executionRequired:false,status:'OPEN'});
  const next=saveRecurringSeries(state,series,clock).state;
  expect(sharedToolsDenial(state,next,owner,actor)).toBeNull();
  next.eventPlans[0].departmentWork![1].scheduledAt='2026-11-25T17:30';
  expect(sharedToolsDenial(state,next,owner,actor)).not.toBeNull();
 });
 it('keeps explicit source authority even across multiple weekly dates',()=>{
  const {state,definition,series,standard}=fixture();
  definition.sourceEvent={eventId:'original',eventPlanId:'original-plan',title:'Original',date:'2026-11-18'};
  expect(recurringPlanDates(series,standard,'2026-12-30').referenceDate).toBe('2026-11-18');
  expect(saveRecurringSeries(state,series,clock).state.eventPlans[0].departmentWork![3].scheduledAt).toBe('2027-01-06T21:00');
 });
 it.each([[3,'2026-11-26T21:00'],[6,'2026-11-21T09:00']] as const)('refuses conflicting or unanchored dates on action %s', (index,time)=>{
  const {state,definition,series}=fixture();
  definition.departmentWork[index].scheduledAt=time;
  const before=structuredClone(state);
  expect(()=>saveRecurringSeries(state,series,clock)).toThrow(index===3?/conflicting DURING/:/review/);
  expect(state).toEqual(before);
 });
});
