import {describe,expect,it} from 'vitest';
import {eventRoleLabels,eventRoleMatch,resolveEventRole} from '@/domain/event-role-schedule';
import type {CalendarEvent,EventDepartmentWork,EventPlan,RosterPerson,ScheduleAssignment} from '@/domain/tools';
import {readEventRoleSchedule} from '@/domain/event-role-projection';

const date='2026-12-31',week='2026-12-28';
const event:CalendarEvent={id:'nye',title:'New Year',type:'EVENT',date,start:'20:00',end:'02:00',owner:'Event Lead',location:'Bar',status:'PUBLISHED',guestFacing:true};
const task=(owner:string,changes:Partial<EventDepartmentWork>={}):EventDepartmentWork=>({
 id:'action',task:'Check tickets',status:'OPEN',owner,department:'Front Desk',...changes
});
const plan=(...departmentWork:EventDepartmentWork[]):EventPlan=>({
 id:'plan',eventId:event.id,departmentWork,status:'PUBLISHED',guestPromise:'',intention:'',contingencies:[],dependencies:[],contentCapture:[],closeConditions:[],notes:''
});
const person=(id:string):RosterPerson=>({id,name:'Name '+id,phone:'private phone',authUserId:'auth user',userCode:'private user code',active:true,functions:['Bar'],primaryFunction:'Bar'});
const shift=(personId:string,patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({
 id:'private shift '+personId,personId,person:'Old name',status:'PUBLISHED',location:'Apapacho',date,function:'Activities',
 position:event.title,activityId:event.id,start:'19:00',end:'02:00',...patch
});
const front=(personId:string,patch:Partial<ScheduleAssignment>={})=>shift(personId,{function:'Front Desk',activityId:undefined,position:'Reception',...patch});
const source=(...scheduleAssignments:ScheduleAssignment[])=>({
 calendarEvents:[event],people:['A','B','C'].map(person),scheduleAssignments,schedulePublications:{[week]:{weekStart:week,status:'PUBLISHED' as const}}
});

describe('Published schedule owners for a dated event',()=>{
 it('reflects published changes, leaves role text and explicit names alone and returns only relevant names',()=>{
  const state=source(shift('A'),front('B'),front('C',{function:'Bar'}));
  const brief=plan(task(' Front   desk '),task('Activities',{id:'setup',scheduledAt:'2026-12-30T12:00'}));
  const before=structuredClone({state,brief,event});
  const first=readEventRoleSchedule(event,brief,state);
  expect(resolveEventRole(first,event.owner)).toBe('Name A · Event Lead');
  expect(resolveEventRole(first,'event LEADS','setup')).toBe('Name A · Event Lead');
  expect(resolveEventRole(first,'Activities','setup')).toBe('Name A · Event Lead');
  expect(resolveEventRole(first,'Activities lead','setup')).toBe('Name A · Event Lead');
  expect(resolveEventRole(first,'Front Desk','action')).toBe('Name B · Front Desk');
  expect(resolveEventRole(first,'Kassia','action')).toBe('Kassia');
  expect(resolveEventRole(first,'Operations','action')).toBe('Operations');
  expect(eventRoleMatch(first,'Operations')).toBeUndefined();
  expect(resolveEventRole(first,'')).toBe('Unassigned');
  expect(JSON.stringify(first)).not.toMatch(/private|auth user|Old name|Name C|personId|scheduleAssignments/);
  expect({state,brief,event}).toEqual(before);
  const updated=readEventRoleSchedule(event,brief,source(shift('C'),front('A')));
  expect(resolveEventRole(updated,event.owner)).toBe('Name C · Event Lead');
  expect(resolveEventRole(updated,'Front Desk','action')).toBe('Name A · Front Desk');
 });
 it('respects manual lead identity, even when the scheduled person is different',()=>{
  const state=source(shift('A'));
  const scheduled=readEventRoleSchedule({...event,owner:'Alex',eventLeadPersonId:'C'},plan(task('Event Lead')),state);
  expect(resolveEventRole(scheduled,'Event Lead','action')).toBe('Name C · Event Lead');
  expect(resolveEventRole(scheduled,'Alex')).toBe('Alex');
  expect(eventRoleMatch(readEventRoleSchedule({...event,eventLeadPersonId:'unknown'},undefined,state),'Event Lead')?.name).toBeUndefined();
 });
 it('prefers a published occurrence assignment even when its shift begins after opening',()=>{
  const scoped=source(shift('A',{start:'21:45'}),shift('B',{activityId:'other'}),shift('C',{position:'Host',activityId:undefined}));
  expect(resolveEventRole(readEventRoleSchedule(event,undefined,scoped),'Event Lead')).toBe('Name A · Event Lead');
  expect(resolveEventRole(readEventRoleSchedule(event,undefined,source(shift('A',{start:'16:00',end:'20:00'}))),'Event Lead')).toContain('check schedule');
 });
 it('resolves a unique legacy title or generic activity host only when unambiguous',()=>{
  const legacy=source(shift('A',{activityId:undefined}));
  expect(resolveEventRole(readEventRoleSchedule(event,undefined,legacy),'Event Lead')).toBe('Name A · Event Lead');
  legacy.calendarEvents.push({...event,id:'another'});
  expect(eventRoleMatch(readEventRoleSchedule(event,undefined,legacy),'Event Lead')?.name).toBeUndefined();
  const host=source(shift('B',{activityId:undefined,position:'Host'}));
  expect(resolveEventRole(readEventRoleSchedule(event,undefined,host),'Event Lead')).toBe('Name B · Event Lead');
  const unrelated=source(shift('A',{activityId:'other'}),shift('B',{position:'Different event',activityId:undefined}));
  expect(resolveEventRole(readEventRoleSchedule(event,undefined,unrelated),'Event Lead')).toBe('Event Lead · check schedule');
 });
 it('never carries a linked assignment across a moved date or a prior recurrence',()=>{
  const moved={...event,date:'2027-01-01'};
  expect(resolveEventRole(readEventRoleSchedule(moved,undefined,source(shift('A'))),'Event Lead')).toBe('Event Lead · check schedule');
  expect(resolveEventRole(readEventRoleSchedule(moved,undefined,source(shift('A'),shift('B',{date:moved.date}))),'Event Lead')).toBe('Name B · Event Lead');
 });
 it('does not select one of several different people, or expose a draft, stale or inactive identity',()=>{
  const ambiguous=readEventRoleSchedule(event,plan(task('Front Desk')),source(front('B'),front('A'),front('C',{status:'DRAFT'})));
  expect(resolveEventRole(ambiguous,'Front Desk','action')).toBe('Front Desk · confirm owner (Name A, Name B)');
  expect(eventRoleMatch(ambiguous,'Front Desk','action')?.name).toBeUndefined();
  const state=source(shift('A'));
  const readLead=()=>eventRoleMatch(readEventRoleSchedule(event,undefined,state),'Event Lead');
  state.people[0].active=false;
  expect(readLead()?.name).toBeUndefined();
  state.people[0].active=true;
  state.scheduleAssignments[0].status='DRAFT';
  expect(readLead()?.state).toBe('unfilled');
  state.scheduleAssignments[0].status='PUBLISHED';
  const draft={...state,schedulePublications:{[week]:{weekStart:week,status:'DRAFT' as const}}};
  expect(eventRoleMatch(readEventRoleSchedule(event,undefined,draft),'Event Lead')?.state).toBe('unfilled');
  expect(resolveEventRole(undefined,'Front Desk')).toContain('schedule unavailable');
 });
 it('uses the action time in Mexico City, handles overnight and day-before prep, and excludes the ending minute',()=>{
  const state=source(front('A',{date:'2026-12-30',start:'10:00',end:'14:00'}),front('B',{start:'16:00',end:'21:00'}),front('C',{start:'21:00',end:'05:00',endDate:'2027-01-01'}));
  const times=['2026-12-30T13:59','2026-12-31T20:59','2026-12-31T21:00','2027-01-01T04:59','2027-01-01T05:00','2026-12-31T25:00'];
  const brief=plan(...times.map(scheduledAt=>task('Front Desk',{id:scheduledAt,scheduledAt})),task('Front Desk',{daysBefore:1}));
  const schedule=readEventRoleSchedule(event,brief,state);
  expect(times.map(t=>eventRoleMatch(schedule,'Front Desk',t)?.name)).toEqual(['Name A','Name B','Name C','Name C',undefined,undefined]);
  expect(eventRoleMatch(schedule,'Front Desk','action')?.name).toBeUndefined();
 });
 it('checks the published week of the shift when Sunday night carries into Monday',()=>{
  const monday={...event,owner:'Front Desk',date:'2027-01-04',start:'00:30',end:'02:00'};
  const state=source(front('B',{date:'2027-01-03',start:'21:00',end:'05:00'}));
  const schedule=readEventRoleSchedule(monday,undefined,{...state,schedulePublications:{
   ...state.schedulePublications,'2027-01-04':{weekStart:'2027-01-04',status:'DRAFT'}
  }});
  expect(resolveEventRole(schedule,'Front Desk')).toBe('Name B · Front Desk');
 });
 it('supports other roster departments and workstream leads, excluding unrelated or optional work',()=>{
  const state=source(front('A',{function:'Bar'}),front('B',{function:'Cleaning'}),front('C',{function:'Night'}));
  const schedule=readEventRoleSchedule(event,plan(task('Bar',{workstreamOwner:'Housekeeping'}),task('Night',{id:'extra',executionRequired:false})),state);
  expect(resolveEventRole(schedule,'Bar','action')).toBe('Name A · Bar');
  expect(resolveEventRole(schedule,'Housekeeping','action')).toBe('Name B · Cleaning');
  expect(JSON.stringify(schedule)).not.toContain('Name C');
  expect(eventRoleLabels).toContain('Maintenance');
  expect(eventRoleLabels).not.toContain('Operations');
 });
});
