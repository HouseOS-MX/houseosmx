import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {buildEventDaySheet} from '@/domain/event-day-sheet';
import {EventDaySheet} from '@/components/EventDaySheet';
import {EventOpening,type useOpening} from '@/components/EventOpening';
import {actionForTeam,actionTeam,briefTeams,captureTeam,currentBrief,type BriefRecord} from '@/domain/event-board';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';

const event:CalendarEvent={id:'show',title:'Concert',type:'EVENT',date:'2026-12-31',start:'20:00',end:'02:00',location:'Bar',owner:'Management',status:'PUBLISHED',guestFacing:true};
const lead:EventDepartmentWork={id:'one',department:'Operations',owner:'Event lead',task:'Welcome the band',status:'OPEN'};
const ops:EventDepartmentWork={id:'two',department:'Operations',owner:'Sam',task:'Test backup power',status:'DONE'};
const plan:EventPlan={id:'p',eventId:event.id,status:'PUBLISHED',intention:'Concert',guestPromise:'Live music',successMeasures:[],dependencies:[],contingencies:[],contentCapture:['Stage before doors','Final bow'],closeConditions:[],notes:'',departmentWork:[lead,ops]};
const stamp={by:'Host',at:'2026-12-31T12:00Z',note:'Walk the stage'};
function markup(record:BriefRecord={},allow=true){
 const opening:ReturnType<typeof useOpening>={value:{eventId:event.id,date:event.date,revision:1,record,checks:{details:true,owner:true,brief:true,'guest-impact':true,readiness:false},canWrite:allow,schedule:{matches:[{role:'Event Lead',state:'assigned',name:'Jo'}]}},submit:async()=>false,busy:false,error:'',notice:'',reload:()=>{}};
 return renderToStaticMarkup(<EventOpening event={event} plan={plan} today={event.date} missing={false} opening={opening} sheet={buildEventDaySheet(event,plan,new Date(event.date+'T12:00Z'))}/>);
}
describe('Team briefings',()=>{
 it('runs each team list in Day Sheet order from prep through midnight, with undated work last',()=>{
  const bar:EventDepartmentWork={id:'untimed',department:'Bar',task:'Contact supplier',owner:'Ben',status:'OPEN'};
  const departmentWork:EventDepartmentWork[]=[
   bar,
   {...bar,id:'reset',scheduledAt:'2027-01-01T01:30',task:'Reset bar',status:'DONE'},
   {...bar,id:'call',scheduledAt:'2026-12-31T23:00',task:'Last call announced with microphone, service stopped at agreed time',phase:'DURING'},
   {...bar,id:'spare',scheduledAt:'2026-12-31T16:00',task:'Set up second bar'},
   {...bar,id:'b',scheduledAt:'2026-12-31T13:00',task:'Check glassware'},
   {...bar,id:'a',scheduledAt:'2026-12-31T13:00',task:'Check supplies'},
   {...lead,id:'support',scheduledAt:'2026-12-31T23:35',task:'Prepare toast',supportingDepartments:['Bar']},
   {...bar,id:'before',scheduledAt:'2026-12-30T20:00',task:'Order ice',status:'BLOCKED'},
   {...bar,id:'skip',executionRequired:false,task:'Retired task'},
  ];
  const existing={...plan,departmentWork},before=JSON.stringify(existing);
  const html=renderToStaticMarkup(<EventDaySheet board event={event} plan={existing} now={new Date('2026-12-31T18:00Z')}/>);
  const team=(name:string)=>html.split('<details>').find(s=>s.startsWith('<summary>'+name+' '))?.split('</details>')[0]||'';
  const lines=team('Bar').match(/<li>.*?<\/li>/g)?.map(line=>line.replace(/<[^>]+>/g,''));
  expect(lines).toEqual([
   'Dec 30 · 20:00 · Order ice · Ben',
   '13:00 · Check supplies · Ben',
   '13:00 · Check glassware · Ben',
   '16:00 · Set up second bar · Ben',
   '23:35 · Prepare toast · Event Lead · schedule unavailable',
   '23:40 · Last call announced with microphone, service stopped at agreed time · Ben',
   'Jan 1 · 01:30 · Reset bar · Ben',
   'Timing required · Contact supplier · Ben',
  ]);
  expect(team('Event Lead')).toContain('Prepare toast');
  expect(html).not.toContain('Retired task');
  expect(JSON.stringify(existing)).toBe(before);
 });

 it('explains who can confirm a spoken briefing and distinguishes saved notes from confirmation',()=>{
  const writable=markup({instructions:{'Event Lead':stamp}});
  expect(writable).toContain('Brief saved · pending');
  expect(writable).toContain('Speak to the team, then confirm the briefing. Notes are optional.');
  expect(writable).toContain('Confirm Event Lead briefing');
  const readOnly=markup({},false);
  expect(readOnly).toContain('Read only. Ask the authorized event lead or planner to confirm the briefing.');
  expect(readOnly).not.toContain('Confirm Event Lead briefing');
 });
 it('shows a dedicated lead, reroutes earlier lead tasks and keeps separate Operations coverage',()=>{
  const html=markup();
  expect(actionTeam(lead)).toBe('Event Lead');
  expect(actionForTeam(lead,'Operations')).toBeFalsy();
  expect(actionForTeam(ops,'Operations')).toBe(true);
  expect(actionForTeam({...ops,supportingDepartments:['Activities']},'Event Lead')).toBe(true);
  expect(lead.department).toBe('Operations');
  const leadCard=html.split('<details>').find(s=>s.startsWith('<summary>Event Lead'));
  expect(leadCard).toContain('Jo · Event Lead');
  expect(leadCard).toContain(lead.task);
  expect(leadCard).not.toContain(ops.task);
  expect(html).not.toContain('<summary>Activities');
  expect(html.match(/<summary>Security/g)).toHaveLength(1);
 });
 it('keeps content capture with the photography team, with instructions even in read-only mode',()=>{
  const html=markup({instructions:{[captureTeam]:stamp}},false);
  const photo=html.split('<details>').find(s=>s.startsWith('<summary>'+captureTeam));
  expect(photo).toContain('Stage before doors');
  expect(photo).toContain('Final bow');
  expect(photo).toContain(stamp.note);
  expect(html.match(/Stage before doors/g)).toHaveLength(1);
  expect(html).not.toContain('Save brief');
  expect(Object.keys(briefTeams)).toHaveLength(14);
 });
 it('preserves old stamps without rewriting saved notes, and shows a pending item separately from Go',()=>{
  const legacy={teams:{Activities:stamp,Operations:stamp}};
  const record=currentBrief(legacy);
  expect(legacy.teams.Activities).toEqual(stamp);
  expect(record.teams?.['Event Lead']).toBe(stamp);
  expect(record.teams?.Operations).toBe(stamp);
  const html=markup({...record,extraChecks:[{id:'one',label:'Stage clear',added:stamp}]});
  expect(html).toContain('Stage clear');
  expect(html).toContain('Complete the event-specific checks before Go');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Go<\/button>/);
 });
});
