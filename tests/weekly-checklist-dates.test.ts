import {describe,it,expect} from 'vitest';
import {buildEventDaySheet} from '@/domain/event-day-sheet';
import {briefReviewRules} from '@/domain/brief-review-rules';
import {recurrenceStandard} from './fixtures/recurring-activity';
import {revisionDates} from '@/domain/event-builder-revision-dates';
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


describe('dated recurring Standard revisions',()=>{
 it('checks stage warnings on the dated view and round trips a legacy multi-week draft by action, not position',()=>{
  const draft=fixture(),rows=draft.departmentWork!;
  rows[2].stage='live';rows[5].stage='after';
  const original=structuredClone(draft);
  const source={...recurrenceStandard.activityDefinition!,departmentWork:rows.map(row=>({...row,id:row.sourceActionId!,sourceActionId:undefined}))};
  const dates=revisionDates(e,source)!;
  const warnings=(p:EventPlan)=>briefReviewRules(e,p).filter(item=>item.target==='stage');
  expect(warnings(draft).length).toBeGreaterThan(0);
  const view=dates.display(draft);
  expect(view.departmentWork!.map(row=>row.scheduledAt)).toEqual(expected);
  expect(dates.restore(view)).toEqual(original);
  expect(warnings(view)).toEqual([]);
  view.departmentWork!.reverse();
  const host=view.departmentWork!.find(row=>row.task==='host')!;
  host.stage='prep';
  expect(warnings(view)).toMatchObject([{rowId:host.id,suggestedStage:'live'}]);
  expect(dates.restore(view).departmentWork).toEqual([...rows].reverse().map(row=>row.id===host.id?{...row,stage:'prep'}:row));
  expect(draft).toEqual(original);
 });
 it('round trips midnight unchanged but saves an edited evening close against the actual service day',()=>{
  const plan=fixture(),work=plan.departmentWork!;
  work[4].stage='live';
  const def={...recurrenceStandard.activityDefinition!,departmentWork:work};
  const dates=revisionDates(e,def)!;
  const shown=dates.display(plan);
  expect(shown.departmentWork![4].scheduledAt).toBe('2026-12-31T00:00');
  expect(dates.restore(shown)).toEqual(plan);
  shown.departmentWork![4].scheduledAt='2026-12-30T23:00';
  const saved=dates.restore(shown);
  expect(saved.departmentWork![4].scheduledAt).toBe('2026-11-18T23:00');
  expect(dates.display(saved)).toEqual(shown);
  const next={...e,date:'2027-01-06',recurrenceDate:'2027-01-06'};
  const reopened=revisionDates(next,{...def,departmentWork:saved.departmentWork!})!;
  expect(reopened.display(saved).departmentWork![4].scheduledAt).toBe('2027-01-06T23:00');
  const legacy=structuredClone(saved);
  legacy.departmentWork![4].scheduledAt='2026-11-17T23:00';
  const older=revisionDates(e,{...def,departmentWork:legacy.departmentWork!})!;
  expect(older.display(legacy)).toEqual(shown);
  expect(older.restore(shown)).toEqual(legacy);
  expect(view(legacy.departmentWork!)[4]).toBe('2026-12-30T23:00');
 });
 it('keeps new, formerly untimed and removed actions aligned by identity across weeks',()=>{
  const draft=fixture(),rows=draft.departmentWork!;
  rows.push({...item('untimed',''),scheduledAt:undefined});
  const standard={...recurrenceStandard.activityDefinition!,departmentWork:rows};
  const date='2027-01-06',next={...e,date,recurrenceDate:date};
  const dates=revisionDates(next,standard)!;
  const edited=dates.display(draft),actions=edited.departmentWork!;
  actions.splice(1,1);
  actions.at(-1)!.scheduledAt=date+'T20:10';
  actions.push({...item('new',date+'T20:45'),id:'new',sourceActionId:undefined});
  const saved=dates.restore(edited);
  expect(saved.departmentWork!.slice(-2).map(row=>row.scheduledAt)).toEqual(['2026-11-18T20:10','2026-11-18T20:45']);
  expect(dates.display(saved)).toEqual(edited);
  const other=revisionDates(e,{...standard,departmentWork:saved.departmentWork!})!;
  expect(other.display(saved).departmentWork!.slice(-2).map(row=>row.scheduledAt)).toEqual(['2026-12-30T20:10','2026-12-30T20:45']);
 });
 it('does not infer a mapping from duplicate action or source identities',()=>{
  const rows=fixture().departmentWork!;
  const standard={...recurrenceStandard.activityDefinition!,departmentWork:rows};
  rows[1].id=rows[0].id;
  expect(revisionDates(e,standard)).toBeUndefined();
  rows[1].id='unique';rows[1].sourceActionId=rows[0].sourceActionId;
  expect(revisionDates(e,standard)).toBeUndefined();
 });
 it('honors a recorded source date and avoids projecting ambiguous or independent dates',()=>{
  const plan=fixture(),rows=plan.departmentWork!;
  rows[3].scheduledAt='2026-11-26T20:00';
  const standard={...recurrenceStandard.activityDefinition!,departmentWork:rows};
  expect(revisionDates(e,standard)).toBeUndefined();
  const explicit={...standard,sourceEvent:{eventId:'source',eventPlanId:'source-plan',title:'Music night',date:'2026-11-18'}};
  const dates=revisionDates(e,explicit)!;
  expect(dates.display(plan).departmentWork![3].scheduledAt).toBe('2027-01-07T20:00');
  expect(dates.restore(dates.display(plan))).toEqual(plan);
  expect(revisionDates(undefined,explicit)).toBeUndefined();
  expect(revisionDates({...e,recurrenceOverride:true},explicit)).toBeUndefined();
  expect(revisionDates({...e,type:'EVENT'},explicit)).toBeUndefined();
  expect(revisionDates({...e,recurrenceDate:'2027-01-06'},explicit)).toBeUndefined();
 });
});

it('uses the single template offset even when an outlying prep task becomes live on the chosen night',()=>{
 const plan=fixture(),work=plan.departmentWork=[
  item('desk','2026-10-02T14:00'),item('round','2026-10-09T20:00','BEFORE'),
  item('early','2026-09-18T18:00','BEFORE')
 ];
 const definition={...recurrenceStandard.activityDefinition!,departmentWork:work};
 const monday={...e,date:'2027-01-04',recurrenceDate:'2027-01-04'};
 const dates=revisionDates(monday,definition)!;
 const shown=dates.display(plan);
 expect(shown.departmentWork!.map(r=>r.scheduledAt)).toEqual(['2027-01-04T14:00','2027-01-11T20:00','2026-12-21T18:00']);
 expect(dates.restore(shown)).toEqual(plan);
 Object.assign(shown.departmentWork![1],{scheduledAt:'2027-01-04T20:00',phase:'DURING',stage:'live'});
 const saved=dates.restore(shown);
 expect(saved.departmentWork![1].scheduledAt).toBe('2026-10-02T20:00');
 const reloaded=revisionDates(monday,{...definition,departmentWork:saved.departmentWork!})!;
 expect(reloaded.display(saved)).toEqual(shown);
});
