import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {recreateCalendarBrief,recreationConflicts,recreationDuplicates,recreationDenial,savedRecreation} from '@/domain/calendar-recreation';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {adoptionDates,adoptionInput,adoptionState} from './fixtures/calendar-adoption';
const profile={id:'editor',label:'Editor',mode:'USER' as const,permissions:['EVENT_EDIT'] as const,properties:['8335835769864192']},actor={id:'editor',displayName:'Editor',userCode:'81'};
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-22T18:00:00Z'));});
afterEach(()=>vi.useRealTimers());
describe('published Event planning adoption and occurrence identity',()=>{
 it.each(adoptionDates)('%s adopts 19 actions onto %s without changing the Event or existing links',(_date,id)=>{
  const before=adoptionState(),target=before.calendarEvents.find(e=>e.id===id)!,snapshot=structuredClone(before),input=adoptionInput(target),after=recreateCalendarBrief(before,input).state;
  expect(before).toEqual(snapshot);expect(after.calendarEvents).toEqual(before.calendarEvents);
  for(const key of ['standards','activityRecurrenceSeries','scheduleAssignments','marketingItems'] as const)expect(after[key]).toEqual(before[key]);
  expect(after.eventPlans[0]).toEqual(before.eventPlans[0]);expect(after.eventPlans).toHaveLength(2);
  const plan=after.eventPlans[1];expect(plan).toMatchObject({eventId:id,status:'DRAFT',recreatedFrom:{eventId:'special-dia-de-muertos-2026',eventPlanId:'plan-special-dia-de-muertos-2026'}});
  expect(plan.departmentWork).toHaveLength(19);expect(new Set(plan.departmentWork!.map(a=>a.id)).size).toBe(19);
  expect(plan.departmentWork!.every(a=>a.status==='OPEN'&&!a.evidence&&!a.observation&&!a.blockedReason&&!a.humanAttribution)).toBe(true);
  expect(plan.departmentWork![1].dependencyIds).toEqual([plan.departmentWork![0].id]);
  expect(plan).not.toHaveProperty('debrief');expect(plan.performance).toEqual({capacity:100,ticketPrice:50});expect(plan.successMeasures![0].actual).toBeUndefined();
  expect(recreationDenial(before,after)).toBeNull();expect(sharedToolsDenial(before,after,profile as never,actor)).toBeNull();
  expect(savedRecreation(after,input)).toBe(id);
 });
 it('permits a distinct new Event alongside a published party and recurring Activity after overlap review',()=>{
  const before=adoptionState(),target=before.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input={...adoptionInput(target),targetId:undefined,createdId:'separate-event',title:'Different cooking workshop',start:'19:00',end:'20:00',location:'Kitchen',reviewedConflictIds:[target.id,'distinct-recurring']};
  expect(recreationDuplicates(before,input)).toEqual([]);expect(recreationConflicts(before,input).map(e=>e.id)).toEqual([target.id,'distinct-recurring']);
  const after=recreateCalendarBrief(before,input).state;expect(after.calendarEvents).toHaveLength(before.calendarEvents.length+1);expect(after.calendarEvents.slice(0,before.calendarEvents.length)).toEqual(before.calendarEvents);
  expect(sharedToolsDenial(before,after,{...profile,permissions:['EVENT_EDIT','EVENT_CREATE']} as never,actor)).toBeNull();
 });
 it('does not require overlap acknowledgement for separately scheduled same-date work',()=>{
  const before=adoptionState(),target=before.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input={...adoptionInput(target),targetId:undefined,createdId:'early-event',title:'Early workshop',start:'08:00',end:'09:00',location:'Kitchen',reviewedConflictIds:[]};
  expect(recreationConflicts(before,input)).toEqual([]);expect(()=>recreateCalendarBrief(before,input)).not.toThrow();
 });
 it('blocks exact occurrence duplicates, including an original Event rather than only recreated records',()=>{
  const before=adoptionState(),target=before.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input={...adoptionInput(target),targetId:undefined};
  expect(recreationDuplicates(before,input).map(e=>e.id)).toEqual([target.id]);expect(()=>recreateCalendarBrief(before,input)).toThrow(/intended occurrence/);
 });
 it('rejects missing review and stale conflict acknowledgements',()=>{
  const before=adoptionState(),target=before.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input=adoptionInput(target);
  expect(()=>recreateCalendarBrief(before,{...input,planningReviewed:false})).toThrow(/Review responsibilities/);
  expect(()=>recreateCalendarBrief(before,{...input,reviewedConflictIds:[]})).toThrow(/overlapping/);
 });
 it('never overwrites another plan, publishes, changes a calendar row, or alters linked operations',()=>{
  const before=adoptionState(),target=before.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input=adoptionInput(target),after=recreateCalendarBrief(before,input).state;
  expect(()=>recreateCalendarBrief(after,{...input,createdId:'another-attempt'})).toThrow(/already has an EventPlan/);
  for(const mutate of [(s:typeof after)=>{s.calendarEvents.find(e=>e.id===target.id)!.start='21:00'},(s:typeof after)=>{s.eventPlans[1].status='PUBLISHED'},(s:typeof after)=>{s.scheduleAssignments[0].person='Changed'},(s:typeof after)=>{s.eventPlans[0].notes='Changed source'},(s:typeof after)=>{s.eventPlans[1].performance!.participants=99}]){
   const changed=structuredClone(after);mutate(changed);expect(recreationDenial(before,changed)).toBeTruthy();
  }
  expect(sharedToolsDenial(before,after,{...profile,permissions:[]} as never,actor)).toMatch(/EVENT_EDIT/);
 });
 it('recovers exact attempts without overwriting later authorized edits and refuses receipt tampering',()=>{
  const before=adoptionState(),target=before.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input=adoptionInput(target),after=recreateCalendarBrief(before,input).state;
  after.eventPlans[1].notes='Later legitimate planning edit';expect(savedRecreation(after,input)).toBe(target.id);expect(savedRecreation(after,{...input,createdId:'different-attempt'})).toBeNull();
  const tampered=structuredClone(after);tampered.eventPlans[1].recreationReview!.requestId='changed';expect(recreationDenial(after,tampered)).toMatch(/immutable/);
 });
});
