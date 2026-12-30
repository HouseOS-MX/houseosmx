import {describe,it,expect} from 'vitest';
import {buildEventDaySheet} from '@/domain/event-day-sheet';
import {occurrenceWork} from '@/domain/weekly-action-dates';
import {eventStage,openingBlockers} from '@/domain/event-board';
import {deriveWave2Consequences} from '@/domain/wave2';
import {partnerTimeline} from '@/domain/event-partner-timeline';
import {calendarMoves} from '@/server/calendar-moves';
import {scoreProgramming} from '@/domain/house-score-programming';
import type {CalendarEvent,EventDepartmentWork as Work,EventPlan,ToolsState} from '@/domain/tools';

const e:CalendarEvent={id:'ACT-sample-2026-12-30',title:'Weekly music',type:'ACTIVITY',date:'2026-12-30',start:'18:00',end:'23:00',location:'Terrace',owner:'Activities',status:'PUBLISHED',guestFacing:true,recurrenceSeriesId:'sample',recurrenceDate:'2026-12-30'};
function item(key:string,scheduledAt:string,phase:Work['phase']='DURING'):Work{
 return {id:'work-'+e.id+'-'+key,sourceActionId:key,department:'Activities',task:key,scheduledAt,phase,status:'OPEN'};
}
function fixture():EventPlan{
 return {id:'test-plan',eventId:e.id,status:'PUBLISHED',guestPromise:'',intention:'',contingencies:[],dependencies:[],contentCapture:[],closeConditions:[],notes:'',
 departmentWork:[
  item('prep','2026-11-17T10:00','BEFORE'), item('check','2026-11-18T17:30','BEFORE'),
  item('sing','2026-11-18T18:30'), item('host','2026-11-25T21:00'),
  item('close','2026-11-18T00:00','AFTER'),item('report','2026-11-26T11:00','AFTER')
 ]};
}
const view=(w:Work[])=>occurrenceWork(e,w).map(a=>a.scheduledAt);
const expected=['2026-12-29T10:00','2026-12-30T17:30','2026-12-30T18:30','2026-12-30T21:00','2026-12-31T00:00','2026-12-31T11:00'];
describe('existing recurring checklist dates',()=>{
 it('groups weekly copies by service night and preserves every original action and deadline',()=>{
  const p=fixture(),raw=structuredClone(p);
  const sheet=buildEventDaySheet(e,p,new Date('2026-12-30T16:00Z'));
  expect(sheet.rows.map(r=>r.scheduledAt)).toEqual(expected);
  expect(sheet.rows.slice(1).every(r=>r.presentationState==='UPCOMING')).toBe(true);
  expect(sheet.rows.map(r=>eventStage(e,r.action))).toEqual(['prep','flight','live','live','live','after']);
  expect(openingBlockers(e,p).map(r=>r.task)).toEqual(['prep','check']);
  expect(partnerTimeline(e,p).rows.map(r=>r.at)).toEqual(expected);
  const reminders=deriveWave2Consequences({events:[e],eventPlans:[p],marketingItems:[],standards:[],today:e.date}).filter(r=>r.kind==='DEPARTMENT_WORK');
  expect(reminders.filter(r=>r.status==='OVERDUE').map(r=>r.label)).toEqual(['prep']);
  expect(reminders.filter(r=>r.status==='DUE')).toHaveLength(3);
  expect(scoreProgramming(e.date,new Date('2026-12-31T05:05Z'),{calendarEvents:[e],eventPlans:[p],checks:{},readiness:{}}).find(r=>r.key==='execution')?.detail).toContain('0/5');
  expect(p).toEqual(raw);
 });
 it('leaves checkmarks, owner, evidence, blockers and dependency links intact',()=>{
  const w=fixture().departmentWork!;
  Object.assign(w[2],{status:'DONE',observation:'saved',observedAt:'2026-12-31T00:40Z',owner:'Sample'});
  Object.assign(w[3],{dependencyIds:[w[2].id],blockedReason:'power',status:'BLOCKED'});
  const copy=occurrenceWork(e,w);
  expect(copy).toEqual(w.map((r,i)=>({...r,scheduledAt:expected[i]})));
  expect(occurrenceWork(e,copy)).toEqual(copy);
 });
 it('protects standalone, overridden, unrelated and ambiguous timing',()=>{
  const w=fixture().departmentWork!;
  for(const event of [{...e,recurrenceOverride:true},{...e,type:'EVENT' as const},{...e,recurrenceDate:'2026-12-31'}])
   expect(occurrenceWork(event,w)).toBe(w);
  w.push({...w[1],id:'custom',scheduledAt:'2026-11-18T10:00'},{...w[2],id:'excluded',executionRequired:false},item('custom-date','2026-11-01T11:00','BEFORE'));
  expect(occurrenceWork(e,w).slice(-3)).toEqual(w.slice(-3));
  w[3].scheduledAt='2026-11-26T21:00';
  expect(occurrenceWork(e,w)).toBe(w);
  w[3].scheduledAt='bad';
  expect(occurrenceWork(e,w)).toBe(w);
 });
 it('preserves real preparation against an already aligned date',()=>{
  const w=[item('early','2026-12-23T09:00','BEFORE'),item('sing','2026-12-30T18:15')];
  expect(view(w)).toEqual(w.map(a=>a.scheduledAt));
 });
 it('resolves after-midnight execution and shifts one upcoming occurrence exactly once',()=>{
  const p=fixture(),w=p.departmentWork!;
  const night={...e,end:'02:00'};
  expect(occurrenceWork(night,[w[2],item('encore','2026-11-19T01:45')])[1].scheduledAt).toEqual('2026-12-31T01:45');
  const moved=calendarMoves({calendarEvents:[e],eventPlans:[p]} as ToolsState,[{id:e.id,from:e.date,to:'2026-12-31'}],{} as never,'2026-12-27T15:00');
  const rows=moved.eventPlans[0].departmentWork!;
  expect(rows[5].scheduledAt).toBe('2027-01-01T11:00');
  expect(occurrenceWork(moved.calendarEvents[0],rows)).toBe(rows);
  expect(w[5].scheduledAt).toBe('2026-11-26T11:00');
 });
});
