import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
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
 return renderToStaticMarkup(<EventOpening event={event} plan={plan} today={event.date} missing={false} opening={opening}/>);
}
describe('Team briefings',()=>{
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
