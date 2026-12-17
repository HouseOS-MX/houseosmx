import {describe,expect,it} from 'vitest';
import {checklistForActivity,linkPublishedActivities} from '@/domain/activity-publication';
import type {CalendarEvent, StandardTemplateDefinition, ToolsState} from '@/domain/tools';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';

const standard={
 id:'std',version:2,status:'PUBLISHED',area:'Activities',
 activityDefinition:{title:'Singing',activityKey:'singing',start:'18:00',end:'23:00',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],
  departmentWork:[
   {id:'a',department:'Bar',task:'Prepare',phase:'BEFORE',scheduledAt:'2026-09-22T18:00',status:'DONE',observation:'old'},
   {id:'b',department:'Activities',task:'Host',phase:'DURING',scheduledAt:'2026-09-23T20:00',status:'BLOCKED',blockedReason:'old',dependencyIds:['a']},
   {id:'c',department:'Activities',task:'Debrief',phase:'AFTER',scheduledAt:'2026-09-24T11:00',status:'OPEN'}
  ]}
} as unknown as StandardTemplateDefinition;
const event={id:'replacement',date:'2026-12-17',type:'ACTIVITY',status:'PUBLISHED',activityStandardId:'std',activityStandardVersion:2,start:'19:30',title:'New name',owner:'Local lead'} as CalendarEvent;
const source={calendarEvents:[{...event,status:'DRAFT'}],standards:[{...standard,id:'later',version:3},standard],eventPlans:[],people:[],scheduleAssignments:[]} as unknown as ToolsState;
const submitted={...source,calendarEvents:[event]};
describe('Publishing a rescheduled Activity',()=>{
 it('generates one fresh checklist, moves deadlines and preserves the exact saved version and calendar overrides',()=>{
  const saved=linkPublishedActivities(source,submitted);
  expect(saved.calendarEvents[0]).toEqual(event);
  const plan=saved.eventPlans[0];
  expect(plan).toMatchObject({eventId:event.id,status:'PUBLISHED',activityStandardVersion:2,performance:{}});
  expect(plan.departmentWork!.map(r=>r.scheduledAt)).toEqual(['2026-12-16T18:00','2026-12-17T20:00','2026-12-18T11:00']);
  expect(plan.departmentWork!.every(r=>r.status==='OPEN'&&!r.observation&&!r.blockedReason)).toBe(true);
  expect(plan.departmentWork![1].dependencyIds).toEqual([plan.departmentWork![0].id]);
  expect(linkPublishedActivities(saved,saved)).toBe(saved);
  expect(submitted.eventPlans).toHaveLength(0);
  const actor={id:'e',userCode:'01',displayName:'Manager'};
  const profile={id:'p',label:'Edit',mode:'USER' as const,properties:['8335835769864192'],permissions:['EVENT_EDIT','EVENT_PUBLISH'] as ('EVENT_EDIT'|'EVENT_PUBLISH')[]};
  expect(sharedToolsDenial(source,saved,profile,actor)).toBeNull();
  expect(sharedToolsDenial(source,saved,{...profile,permissions:['EVENT_EDIT']},actor)).toMatch(/EVENT_PUBLISH/);
 });
 it('does not replace existing work, debriefs or results or touch the cancelled original',()=>{
  const plan=checklistForActivity(event,[standard]);
  plan.departmentWork![0].status='DONE';
  const original={...event,id:'original',status:'ARCHIVED' as const};
  const history={...plan,id:'old',eventId:'original',debrief:{notes:'retained'},performance:{participants:17}} as unknown as typeof plan;
  const before={...source,calendarEvents:[...source.calendarEvents,original],eventPlans:[history]} as ToolsState;
  const next={...before,calendarEvents:[event,original]};
  const saved=linkPublishedActivities(before,next);
  expect(saved.eventPlans).toHaveLength(2);
  expect(saved.eventPlans[0]).toBe(history);
  expect(saved.eventPlans[1].debrief).toBeUndefined();
  expect(saved.eventPlans[1].departmentWork![0].status).toBe('OPEN');
  const existing={...next,eventPlans:[history,plan]};
  expect(linkPublishedActivities({...before,eventPlans:existing.eventPlans},existing)).toBe(existing);
 });
 it('leaves drafts, unrelated saves, events and recurring commands alone',()=>{
  expect(linkPublishedActivities(source,source)).toBe(source);
  expect(linkPublishedActivities(submitted,submitted)).toBe(submitted);
  expect(linkPublishedActivities(source,{...submitted,calendarEvents:[{...event,type:'EVENT'},{...event,recurrenceSeriesId:'series'}]}).eventPlans).toEqual([]);
 });
 it('rejects stale versions and conflicting IDs without silently publishing',()=>{
  expect(()=>linkPublishedActivities({...source,standards:[]},submitted)).toThrow(/unavailable/);
  expect(()=>linkPublishedActivities(source,{...submitted,eventPlans:[{...checklistForActivity(event,[standard]),eventId:'other'}]})).toThrow(/conflicts/);
 });
 it('retains both weekly template blocks on one date and shifts overnight follow-up only once',()=>{
  const def=structuredClone(standard);
  const work=def.activityDefinition!.departmentWork;
  work[0].scheduledAt='2026-09-23T17:00';
  work.push({...work[1],id:'d',scheduledAt:'2026-09-30T21:00'},{...work[2],id:'e',scheduledAt:'2026-10-01T10:00'});
  expect(checklistForActivity(event,[def]).departmentWork!.map(r=>r.scheduledAt)).toEqual(['2026-12-17T17:00','2026-12-17T20:00','2026-12-18T11:00','2026-12-17T21:00','2026-12-18T10:00']);
  work[3].scheduledAt='2026-09-29T21:00';
  expect(()=>checklistForActivity(event,[def])).toThrow(/conflicting/);
 });
});
