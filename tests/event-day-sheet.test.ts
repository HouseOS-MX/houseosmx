import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {EventDaySheet} from '@/components/EventDaySheet';
import {buildEventDaySheet,eventLocalBounds,mexicoCityMinute} from '@/domain/event-day-sheet';
import {rolePermissions} from '@/config/access/permissions';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';

const event:CalendarEvent={id:'event-day',title:'Synthetic operating night',type:'EVENT',date:'2026-09-20',start:'19:00',end:'23:45',location:'Rooftop',owner:'Event Lead',status:'PUBLISHED',guestFacing:true};
it('moves only the 23:00 last-call announcements, including legacy spelling, without editing the saved plan',()=>{
 const date='2026-12-21',scheduledAt=date+'T23:00';
 const base:EventDepartmentWork={id:'announce',task:'Announce last round, last rink call, after party location and details through the megaphone',department:'Activities',phase:'AFTER',status:'OPEN',scheduledAt};
 const plan={departmentWork:[base,{...base,id:'bar',department:'Bar' as const,task:'Last call announced and service stopped at agreed time'},
  {...base,id:'reset',task:'Reset tables'},{...base,id:'custom',scheduledAt:date+'T23:20'}]};
 const sheet=(time:string)=>buildEventDaySheet({...event,date},plan,new Date(date+'T'+time+':00-06:00'));
 expect(sheet('23:30').next.map(r=>r.scheduledAt)).toEqual([date+'T23:40',date+'T23:40']);
 expect(sheet('23:40').now.map(r=>r.action.id)).toEqual(['announce','bar']);
 expect(sheet('23:30').rows.map(r=>r.action.id)).toEqual(['reset','custom','announce','bar']);
 expect(base.scheduledAt).toBe(scheduledAt);
 const old={...base,scheduledAt:event.date+'T23:00'};
 expect(buildEventDaySheet(event,{departmentWork:[old]}).rows[0].scheduledAt).toBe(old.scheduledAt);
});
it('shows the occurrence date for open recurring last calls copied from a different night only',()=>{
 const date='2026-12-23',occurrence={...event,date,recurrenceSeriesId:'weekly',recurrenceDate:date};
 const inherited:EventDepartmentWork={id:'announce',department:'Activities',phase:'AFTER',status:'OPEN',scheduledAt:'2026-11-11T23:00',task:'Announce last round, last rink call, after party location and details through the megaphone'};
 const bar:EventDepartmentWork={...inherited,id:'bar',department:'Bar',phase:'DURING',scheduledAt:'2027-02-12T23:00',task:'Last call announced with microphone, Service stopped at agreed time'};
 const untouched:EventDepartmentWork[]=[{...inherited,id:'other',task:'Clear glasses'},{...bar,id:'custom',scheduledAt:'2026-11-11T23:20'},{...bar,id:'done',status:'DONE'}];
 const plan={departmentWork:[inherited,bar,...untouched]},saved=JSON.stringify(plan);
 const clock=new Date(date+'T23:35:00-06:00');
 const sheet=buildEventDaySheet(occurrence,plan,clock);
 expect(sheet.next.map(row=>[row.action.id,row.scheduledAt])).toEqual([['announce',date+'T23:40'],['bar',date+'T23:40']]);
 for(const item of untouched)expect(sheet.rows.find(row=>row.action.id===item.id)?.scheduledAt).toBe(item.scheduledAt);
 expect(JSON.stringify(plan)).toBe(saved);
 for(const other of [{...event,date},{...occurrence,recurrenceDate:'2026-12-24'},{...occurrence,date:'2026-12-09',recurrenceDate:'2026-12-09'}]){
  expect(buildEventDaySheet(other,{departmentWork:[inherited]},clock).rows[0].scheduledAt).toBe(inherited.scheduledAt);
 }
});
const actions:EventDepartmentWork[]=[
 {id:'setup',department:'Operations',task:'Open event floor',owner:'Alex',status:'DONE',phase:'BEFORE',scheduledAt:'2026-09-20T18:30',evidence:'Opening photo'},
 {id:'overdue',department:'Bar',task:'Confirm opening stock',owner:'Sam',status:'OPEN',phase:'BEFORE',scheduledAt:'2026-09-20T19:00'},
 {id:'now',department:'Activities',task:'Run guest welcome',owner:'Riva',workstream:'Guest arrival',workstreamOwner:'Event Lead',status:'OPEN',phase:'DURING',scheduledAt:'2026-09-20T21:00'},
 {id:'blocked',department:'Marketing',task:'Publish live recap',owner:'Jo',status:'OPEN',phase:'DURING',scheduledAt:'2026-09-20T22:00',dependencyIds:['now']},
 {id:'later',department:'Security',task:'Prepare quiet-hours handover',owner:'Night Lead',status:'OPEN',phase:'DURING',scheduledAt:'2026-09-20T22:30'},
 {id:'unassigned',department:'Cleaning',task:'Check bathroom recovery',status:'OPEN',phase:'DURING',scheduledAt:'2026-09-20T22:45'},
 {id:'close',department:'Operations',task:'Reset rooftop',owner:'Closing Lead',status:'OPEN',phase:'AFTER',scheduledAt:'2026-09-20T23:30'},
 {id:'unscheduled',department:'Management',task:'Confirm supplier follow-up',status:'OPEN',phase:'AFTER'},
];
const plan:EventPlan={id:'plan-day',eventId:event.id,status:'PUBLISHED',intention:'Operate safely',guestPromise:'A hosted event',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:actions,performance:{participants:35,notes:'Results stay separate'},successMeasures:[{id:'target',name:'Attendance',unit:'guests',target:40,actual:35,explanation:'Result explanation'}]};
const clock=new Date('2026-09-21T03:30:00.000Z'); // 21:30 in America/Mexico_City

describe('Event Command Day Sheet',()=>{
 it('orders scheduled actions chronologically',()=>expect(buildEventDaySheet(event,plan,clock).rows.map(row=>row.action.id)).toEqual(['setup','overdue','now','blocked','later','unassigned','close']));
 it('uses the Mexico City operating minute',()=>expect(mexicoCityMinute(clock)).toBe('2026-09-20T21:30'));
 it('selects the latest due actionable slot as NOW',()=>expect(buildEventDaySheet(event,plan,clock).now.map(row=>row.action.id)).toEqual(['now']));
 it('selects the earliest future slot as NEXT even when its dependency is unfinished',()=>expect(buildEventDaySheet(event,plan,clock).next.map(row=>[row.action.id,row.presentationState])).toEqual([['blocked','BLOCKED']]));
 it('keeps completed past work completed',()=>expect(buildEventDaySheet(event,plan,clock).rows.find(row=>row.action.id==='setup')?.presentationState).toBe('COMPLETED'));
 it('keeps older unfinished work visible as overdue',()=>expect(buildEventDaySheet(event,plan,clock).rows.find(row=>row.action.id==='overdue')?.presentationState).toBe('OVERDUE'));
 it('derives blocked presentation from an unfinished canonical dependency without rewriting status',()=>{const row=buildEventDaySheet(event,plan,clock).rows.find(item=>item.action.id==='blocked');expect(row?.presentationState).toBe('BLOCKED');expect(row?.action.status).toBe('OPEN');expect(row?.unresolvedDependencies.map(item=>item.id)).toEqual(['now'])});
 it('preserves unassigned ownership truthfully',()=>expect(renderToStaticMarkup(createElement(EventDaySheet,{event,plan,now:clock}))).toContain('Unassigned'));
 it('keeps unscheduled actions in a separate timing-required section',()=>{const model=buildEventDaySheet(event,plan,clock);expect(model.unscheduled.map(row=>row.action.id)).toEqual(['unscheduled']);expect(renderToStaticMarkup(createElement(EventDaySheet,{event,plan,now:clock}))).toContain('Unscheduled / timing required')});
 it('projects canonical status changes without creating another action',()=>{const changed={...plan,departmentWork:actions.map(row=>row.id==='now'?{...row,status:'DONE' as const}:row)};expect(changed.departmentWork).toHaveLength(actions.length);expect(buildEventDaySheet(event,changed,clock).rows.find(row=>row.action.id==='now')?.presentationState).toBe('COMPLETED')});
 it('handles an event and action sequence crossing midnight',()=>{const overnight={...event,start:'20:00',end:'01:00'};const overnightPlan={...plan,departmentWork:[{...actions[0],id:'midnight',task:'Midnight check',status:'OPEN' as const,scheduledAt:'2026-09-21T00:15'},{...actions[1],id:'after',task:'Final reset',scheduledAt:'2026-09-21T00:45'}]};const model=buildEventDaySheet(overnight,overnightPlan,new Date('2026-09-21T06:30:00.000Z'));expect(eventLocalBounds(overnight)).toEqual({start:'2026-09-20T20:00',end:'2026-09-21T01:00'});expect(model.now[0].action.id).toBe('midnight');expect(model.next[0].action.id).toBe('after')});
 it('survives canonical serialization for refresh and re-login',()=>expect(buildEventDaySheet(event,JSON.parse(JSON.stringify(plan)),clock)).toEqual(buildEventDaySheet(event,plan,clock)));
 it('preserves Owner and GM update authority while Reception remains view only',()=>{for(const role of ['Owner','General Manager'] as const){expect(rolePermissions[role]).toContain('EVENT_EDIT');expect(rolePermissions[role]).toContain('EVENT_PUBLISH')}expect(rolePermissions.Reception).toContain('EVENTS_VIEW');expect(rolePermissions.Reception).not.toContain('EVENT_EDIT')});
 it('does not duplicate targets, actuals, results or debrief in the Day Sheet',()=>{const value=renderToStaticMarkup(createElement(EventDaySheet,{event,plan,now:clock}));for(const text of ['Attendance','Result explanation','Results stay separate'])expect(value).not.toContain(text)});
 it('renders from the occurrence actions pinned on the canonical plan without mutation',()=>{const before=JSON.stringify(plan),value=renderToStaticMarkup(createElement(EventDaySheet,{event,plan,now:clock}));expect(value).toContain('Run guest welcome');expect(JSON.stringify(plan)).toBe(before)});
 it('keeps status controls absent for view-only operators',()=>{const value=renderToStaticMarkup(createElement(EventDaySheet,{event,plan,now:clock,canUpdate:false}));expect(value).not.toContain('<select');expect(value).toContain('OPEN')});
});
