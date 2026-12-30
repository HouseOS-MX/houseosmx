import {revisionDates} from '@/domain/event-builder-revision-dates';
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

function datedEdit(){
 const {state,series,standard,definition}=fixture();
 Object.assign(series,{weekday:1,startDate:'2026-11-09',endDate:'2027-01-11'});
 const row=(id:string,scheduledAt:string,phase:Work['phase'],stage?:Work['stage']):Work=>({
  id,sourceActionId:id,phase,stage,scheduledAt,department:'Activities',owner:'Activities',task:id,status:'OPEN'
 });
 definition.departmentWork=[
  row('prep','2026-10-01T13:00','BEFORE','prep'),row('desk','2026-10-02T14:00','DURING','flight'),
  row('start','2026-10-02T20:00','DURING','live'),row('round','2026-10-09T20:00','BEFORE'),
  row('photos','2026-10-02T11:00','BEFORE'),row('report','2026-10-03T11:00','AFTER','after')
 ];
 const old=saveRecurringSeries(state,series,clock).state;
 const newer=structuredClone(standard);
 newer.id='next-standard';newer.version++;
 const rows=newer.activityDefinition!.departmentWork;
 Object.assign(rows[3],{phase:'DURING',stage:'live',scheduledAt:'2027-01-04T20:00'});
 Object.assign(rows[4],{stage:'flight',scheduledAt:'2027-01-04T11:00'});
 old.standards.push(newer);
 return {old,newer,series};
}

describe('saved weekly revision with an occurrence date among template dates',()=>{
 it('shows the same deadlines on both dated previews, upgrade, reapply and server validation without editing either Standard',()=>{
  const {old,newer,series}=datedEdit(),before=structuredClone(old);
  const next=upgradeRecurringSeriesStandard(old,series.id,newer.id,'Owner',clock).state;
  expect(next.standards).toEqual(before.standards);
  expect(old).toEqual(before);
  expect(next.eventPlans).toHaveLength(2);
  for(const [i,plan] of next.eventPlans.entries()){
   const event=next.calendarEvents.find(e=>e.id===plan.eventId)!;
   const days=i?['10','11','12']:['03','04','05'];
   const expected=[days[0]+'T13:00',days[1]+'T14:00',days[1]+'T20:00',days[1]+'T20:00',days[1]+'T11:00',days[2]+'T11:00'].map(t=>'2027-01-'+t);
   const draft={...plan,departmentWork:newer.activityDefinition!.departmentWork};
   const dates=revisionDates(event,newer.activityDefinition,old,newer)!;
   const shown=dates.display(draft);
   expect(shown.departmentWork!.map(w=>w.scheduledAt)).toEqual(expected);
   expect(dates.restore(shown)).toEqual(draft);
   expect(plan.departmentWork!.map(w=>w.scheduledAt)).toEqual(expected);
   expect(appliedActivityPlan(next,event,newer,plan)).toEqual(plan);
  }
  expect(sharedToolsDenial(old,next,owner,actor)).toBeNull();
 });
 it('preserves the mapping through a cloned version only while the audit trail is intact',()=>{
  const {old,newer,series}=datedEdit();
  const clone=structuredClone(newer);
  clone.id='clone';clone.version++;
  const upgraded=upgradeRecurringSeriesStandard(old,series.id,newer.id,'Owner',clock).state;
  upgraded.standards.push(clone);
  const next=upgradeRecurringSeriesStandard(upgraded,series.id,clone.id,'Owner',clock).state;
  expect(next.eventPlans[1].departmentWork![1].scheduledAt).toBe('2027-01-11T14:00');
  upgraded.standards=upgraded.standards.filter(s=>s.id!==newer.id);
  expect(()=>upgradeRecurringSeriesStandard(upgraded,series.id,clone.id,'Owner',clock)).toThrow(/conflicting DURING/);
 });
 it.each(['skip','move'])('keeps later weekly dates usable after a subsequent %s',action=>{
  const {old,newer,series}=datedEdit();
  const state=upgradeRecurringSeriesStandard(old,series.id,newer.id,'Owner',clock).state;
  const input={...state.activityRecurrenceSeries![0],endDate:'2027-01-18'};
  if(action==='skip')input.skippedDates=['2027-01-04'];
  else Object.assign(state.calendarEvents[0],{date:'2027-01-05',recurrenceOverride:true});
  const changed=saveRecurringSeries(state,input,clock).state;
  const extended=saveRecurringSeries(changed,{...input,endDate:'2027-01-25'},clock).state;
  expect(extended.eventPlans.at(-1)!.departmentWork![3].scheduledAt).toBe('2027-01-25T20:00');
  const second=extended.eventPlans[1];
  expect(appliedActivityPlan(extended,extended.calendarEvents[1],newer,second)).toEqual(second);
  expect(extended.calendarEvents[0]).toEqual(changed.calendarEvents[0]);
 });
 it.each(['no history','archived','other week','outside hours','other time','override','other series','other task','different phase','regular prep','ambiguous baseline','extra live day'])('keeps blocking unproven mixed days (%s)',reason=>{
  const {old,newer,series}=datedEdit(),prior=old.standards[0].activityDefinition!.departmentWork;
  const selected=old.calendarEvents.find(e=>e.date==='2027-01-04')!;
  const rows=newer.activityDefinition!.departmentWork;
  if(reason==='no history')old.standards.shift();
  if(reason==='archived')selected.status='ARCHIVED';
  if(reason==='other week')prior[3].scheduledAt='2026-10-16T20:00';
  if(reason==='outside hours'){rows[3].scheduledAt='2027-01-04T04:00';prior[3].scheduledAt='2026-10-09T04:00'}
  if(reason==='other time')prior[3].scheduledAt='2026-10-09T21:00';
  if(reason==='override')selected.recurrenceOverride=true;
  if(reason==='other series')selected.recurrenceSeriesId='unrelated';
  if(reason==='other task')rows[3].sourceActionId='other';
  if(reason==='different phase')prior[3].phase='AFTER';
  if(reason==='regular prep')prior[3].scheduledAt='2026-10-01T20:00';
  if(reason==='ambiguous baseline')prior[2].scheduledAt='2026-10-03T20:00';
  if(reason==='extra live day')rows[2].scheduledAt='2026-10-03T20:00';
  const before=structuredClone(old);
  expect(()=>upgradeRecurringSeriesStandard(old,series.id,newer.id,'Owner',clock)).toThrow(/conflicting DURING/);
  expect(old).toEqual(before);
 });
});
