import {describe,it,expect} from 'vitest';
import {calendarMoves,moveChecks} from '@/server/calendar-moves';
import {briefingKey,eventStage,openingBlockers,canMove,shiftDay} from '@/domain/event-board';
import {programmingScope,programmingCheckKeys} from '@/domain/frontdesk-programming';
import {reconcileDeskChecks,timedProgramming,visibleProgramming,completionTime} from '@/domain/preflight-timing';
import {scoreProgramming} from '@/domain/house-score-programming';
import type {CalendarEvent,ToolsState} from '@/domain/tools';
import type {SharedDocument} from '@/server/house-store';

const now='2026-12-28T15:00',a='2026-12-31',b='2027-01-01';
const actor={actorUserId:'user',actorUserCode:'01',actorRole:'Owner',actorName:'Demo'};
const create=(id:string,date:string)=>({id,date,type:'ACTIVITY',owner:'Lead',title:id,start:'20:00',end:'02:00',recurrenceSeriesId:id+'-weekly',recurrenceDate:date,status:'PUBLISHED'} as CalendarEvent);
const state={calendarEvents:[create('one',a),create('two',b),create('next','2027-01-07')],eventPlans:[{eventId:'one',id:'plan',departmentWork:[
 {id:'prepare',scheduledAt:'2026-12-30T16:30',status:'DONE',observation:'Saved'},
 {id:'brief',phase:'BEFORE',status:'OPEN'},
 {id:'reset',scheduledAt:'2027-01-01T01:45',phase:'AFTER',status:'OPEN'}]}],
 marketingItems:[{id:'marketing',eventId:'one',due:'2026-12-30',stage:'BRIEF'},{id:'before',eventId:'two',due:'2026-12-10',stage:'PUBLISHED'}]} as unknown as ToolsState;
const moves=[{id:'one',from:a,to:b},{id:'two',from:b,to:a}];
describe('House Calendar · move occurrences together',()=>{
 it('keeps identity, recurrence origin, evidence and overnight offsets',()=>{
  const changed=calendarMoves(state,moves,actor,now);
  expect(changed.calendarEvents.map(e=>e.date)).toEqual([b,a,'2027-01-07']);
  expect(changed.calendarEvents[0]).toMatchObject({id:'one',recurrenceDate:a,recurrenceOverride:true,owner:'Lead'});
  expect(changed.calendarEvents[2]).toBe(state.calendarEvents[2]);
  expect(changed.eventPlans[0].departmentWork![0]).toMatchObject({status:'DONE',scheduledAt:'2026-12-31T16:30',observation:'Saved'});
  expect(changed.eventPlans[0].departmentWork![2].scheduledAt).toBe('2027-01-02T01:45');
  expect(changed.marketingItems.map(m=>m.due)).toEqual(['2026-12-31','2026-12-10']);
  expect(state.calendarEvents[0].date).toBe(a);
 });
 it('rejects stale, invalid, repeated, already started, archived and unplaceable changes before mutation',()=>{
  for(const list of [[moves[0],moves[0]],[{...moves[0],from:b}],[{...moves[0],to:'park'}],[{...moves[0],to:'2027-02-29'}],[{...moves[0],to:'2026-12-12'}]])expect(()=>calendarMoves(state,list,actor,now)).toThrow();
  expect(()=>calendarMoves(state,moves,actor,a+'T20:01')).toThrow();
  expect(canMove({...state.calendarEvents[0],status:'ARCHIVED'},now)).toBe(false);
  expect(shiftDay(a,1)).toBe(b);
 });
 it('carries the five dated checks and briefing, keeps the original completion timestamp, and scores only on the new day',()=>{
  const at=new Date('2026-12-31T19:00:00-06:00');
  const checks=Object.fromEntries(programmingCheckKeys.map(k=>['one:'+k,true]));
  const saved=timedProgramming(programmingScope(a),{},undefined,checks,state.calendarEvents,at);
  const old={...saved,[briefingKey]:{one:{teams:{Bar:{by:'Demo'}}}}};
  const docs=new Map([[programmingScope(a),{state:old,revision:6} as SharedDocument],[programmingScope(b),{state:{'two:brief':true,'other:owner':true},revision:3} as SharedDocument]]);
  const [before,after]=moveChecks(moves,docs,state);
  if(!("state" in before && "state" in after))throw Error("Expected both dates to change");
  expect(before.expectedRevision).toBe(6);expect(after.expectedRevision).toBe(3);
  expect(visibleProgramming(before.state)).toEqual({'two:brief':true});
  expect(visibleProgramming(after.state)).toEqual({...checks,'other:owner':true});
  expect(completionTime(after.state!,'one',undefined,Date.parse(b+'T20:00-06:00'))).toBe(at.toISOString());
  expect(after.state![briefingKey]).toEqual(old[briefingKey]);
  const data={...calendarMoves(state,moves,actor,now),checks:after.state!,readiness:{}};
  expect(scoreProgramming(b,new Date('2027-01-02T03:00Z'),data)[0].credit).toBe(1);
  expect(scoreProgramming(a,new Date('2027-01-02T03:00Z'),{...data,checks:before.state!})[0].detail).not.toContain('one ·');
 });
 it('separates preparation, preflight and overnight closeout without writing new historical actions',()=>{
  const e=state.calendarEvents[0],p=state.eventPlans[0];
  expect(p.departmentWork!.map(row=>eventStage(e,row))).toEqual(['prep','flight','live']);
  expect(openingBlockers(e,p).map(t=>t.id)).toEqual(['brief']);
  expect(eventStage(e,{...p.departmentWork![1],stage:'prep'})).toBe('prep');
 });
});

it('freezes the last known legacy timestamp for both the moved and unrelated event',()=>{
 const updatedAt='2026-12-30T14:00:00Z';
 const checks=Object.fromEntries(['one','other'].flatMap(id=>programmingCheckKeys.map(k=>[id+':'+k,true])));
 const docs=new Map([[programmingScope(a),{state:checks,updatedAt,revision:6} as SharedDocument]]);
 const [from,to]=moveChecks([moves[0]],docs,{...state,calendarEvents:[...state.calendarEvents,create('other',a)]});
 if(!('state' in from && 'state' in to))throw Error('Both dates must change');
 expect(completionTime(from.state!,'other',undefined,Date.parse(a+'T20:00-06:00'))).toBe(updatedAt);
 expect(completionTime(to.state!,'one',undefined,Date.parse(b+'T20:00-06:00'))).toBe(updatedAt);
});
it('prevents a conflicting Front Desk override and reopens a prior Go on a changed check',()=>{
 const checks=Object.fromEntries(programmingCheckKeys.map(k=>['one:'+k,true]));
 const prior=(value:string)=>({[briefingKey]:{one:{decision:{value},teams:{'Front Desk':{by:'Demo'}}}}});
 expect(reconcileDeskChecks(prior('NO GO'),checks)).toBe(false);
 const saved:Record<string,unknown>={...checks,'one:brief':false};
 expect(reconcileDeskChecks(prior('GO'),saved)).toBe(true);
 expect(saved[briefingKey]).toEqual({one:{teams:{}}});
});

it('separates saved day-after work from overnight resets and never charges it to opening or event-night execution',()=>{
 const e=state.calendarEvents[0];
 const action=state.eventPlans[0].departmentWork![2];
 const reset={...action,scheduledAt:b+'T02:00',task:'Close',status:'DONE' as const};
 const feedback={...action,id:'feedback',stage:'live' as const,scheduledAt:b+'T13:00',task:'Collect feedback',status:'BLOCKED' as const};
 const plan={...state.eventPlans[0],departmentWork:[reset,feedback]};
 expect(eventStage(e,reset)).toBe('live');
 expect(eventStage(e,{...reset,scheduledAt:b+'T06:59'})).toBe('live');
 expect(eventStage(e,{...reset,scheduledAt:b+'T07:00'})).toBe('after');
 expect(eventStage({...e,endDate:'2027-01-02'},feedback)).toBe('live');
 expect(eventStage(e,feedback)).toBe('after');
 expect(eventStage(e,{...feedback,scheduledAt:undefined,stage:'after'})).toBe('after');
 expect(openingBlockers(e,plan)).toEqual([]);
 const data={calendarEvents:[e],eventPlans:[plan],checks:{},readiness:{}};
 expect(scoreProgramming(a,new Date(b+'T03:00:00-06:00'),data)[1]).toMatchObject({credit:1,detail:'1/1 required tasks done'});
 expect(feedback.stage).toBe('live');
});
