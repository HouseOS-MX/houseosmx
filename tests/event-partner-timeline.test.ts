import {describe,expect,it} from 'vitest';
import {partnerTeamChoices,partnerTimeline} from '@/domain/event-partner-timeline';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';

const event:CalendarEvent={id:'internal-event',title:'New Year’s Eve',date:'2026-12-31',type:'EVENT',location:'Terrace',start:'20:00',end:'03:00',owner:'Internal manager',eventLeadPersonId:'private-id',status:'PUBLISHED',guestFacing:true};
const plan:EventPlan={id:'internal-plan',eventId:event.id,status:'PUBLISHED',notes:'Internal plans',intention:'Private intention',guestPromise:'Guest welcome',dependencies:['Secret dependency'],contingencies:['Secret contingency'],contentCapture:[],closeConditions:[],successMeasures:[{id:'finance',name:'Private target',target:123000,unit:'MXN',explanation:'Internal only'}]};
const bar:EventDepartmentWork={id:'bar',task:'Set up bar',department:'Bar',status:'OPEN',scheduledAt:'2026-12-31T14:00'};

describe('Partner timeline',()=>{
 it('exposes only the reviewed fields and a selection key, without changing the saved plan',()=>{
  const existing:EventPlan={...plan,departmentWork:[{...bar,sourceActionId:'source-id',workstream:'Private instructions',workstreamOwner:'Private manager',owner:'Private person',note:'Staff only',evidence:'Private file',observation:'Staff observation',observedBy:'Internal reviewer',status:'BLOCKED',blockedReason:'Private issue',supportingDepartments:['Security']}]};
  const saved=JSON.stringify(existing);
  expect(partnerTimeline(event,existing)).toStrictEqual({
   title:'New Year’s Eve',date:'2026-12-31',location:'Terrace',
   rows:[{id:'bar',team:'Bar',at:'2026-12-31T14:00',task:'Set up bar'}]
  });
  expect(JSON.stringify(existing)).toBe(saved);
 });
 it('follows the dated Day Sheet from prep to next morning, applies last-call timing and leaves untimed tasks last',()=>{
  const existing:EventPlan={...plan,departmentWork:[
   {...bar,id:'no-time',task:'Confirm pickup',scheduledAt:undefined},
   {...bar,id:'close',task:'Pack up',scheduledAt:'2027-01-01T03:00',status:'DONE'},
   {...bar,id:'call',phase:'DURING',task:'Last call announced and service stopped at agreed time',scheduledAt:'2026-12-31T23:00'},
   {...bar,id:'host',department:'Operations',owner:'Event lead',task:'Toast',scheduledAt:'2026-12-31T23:35'},
   {...bar,id:'hidden',executionRequired:false,task:'Internal only'},
   bar,
   {...bar,id:'prep',department:'Activities',task:'Prepare signs',scheduledAt:'2026-12-30T21:00'},
  ]};
  expect(partnerTimeline(event,existing).rows.map(r=>[r.id,r.team,r.at])).toEqual([
   ['prep','Event Lead','2026-12-30T21:00'],
   ['bar','Bar','2026-12-31T14:00'],
   ['host','Event Lead','2026-12-31T23:35'],
   ['call','Bar','2026-12-31T23:40'],
   ['close','Bar','2027-01-01T03:00'],
   ['no-time','Bar',undefined],
  ]);
 });
 it('substitutes a generic team for nonstandard department labels and omits unrelated work',()=>{
  const legacy={...plan,departmentWork:[{...bar,department:'Private contact' as EventDepartmentWork['department'],workstream:'Staff contacts'}]};
  expect(partnerTimeline(event,legacy).rows[0].team).toBe('Event team');
  expect(partnerTimeline(event,{...legacy,eventId:'other'}).rows).toEqual([]);
  expect(partnerTimeline(event,plan).rows).toEqual([]);
 });
});

describe('Partner team filters',()=>{
 it('includes shared tasks once for each relevant team, including content capture and legacy leads',()=>{
  const existing:EventPlan={...plan,departmentWork:[
   {...bar,workstream:'Photography',supportingDepartments:['Bar','Security','Security','Activities']},
   {...bar,id:'lead',department:'Operations',owner:'Event Lead',supportingDepartments:['Activities','Bar']},
   {...bar,id:'hidden',executionRequired:false,supportingDepartments:['Front Desk']},
  ]};
  const choices=partnerTeamChoices(existing);
  expect(Object.fromEntries(choices.map(c=>[c.team,c.ids]))).toEqual({
   'Event Lead':['bar','lead'],Bar:['bar','lead'],Security:['bar'],'Content creators / photographers':['bar'],
  });
  expect(choices).toHaveLength(4);
  expect(partnerTimeline(event,existing).rows.map(r=>r.id)).toEqual(['bar','lead']);
 });
 it('keeps unrecognized primary work accessible without leaking custom team or workstream labels',()=>{
  const unknown='Private contact' as EventDepartmentWork['department'];
  const choices=partnerTeamChoices({...plan,departmentWork:[{...bar,department:unknown,supportingDepartments:[unknown,'Front Desk'],workstream:'Private details'}]});
  expect(choices).toEqual([{team:'Front Desk',ids:['bar']},{team:'Event team',ids:['bar']}]);
  expect(partnerTeamChoices(plan)).toEqual([]);
 });
});
