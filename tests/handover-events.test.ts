import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {EventDaySheet} from '@/components/EventDaySheet';
import {EventOpening,type useOpening} from '@/components/EventOpening';
import {saveRecurringSeries} from '@/domain/activity-recurrence';
import {recurrenceSeries,recurrenceState,boundaryClock} from './fixtures/recurring-activity';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {briefingKey,shiftDay} from '@/domain/event-board';
import {deskCheckAnchor,frontDeskEventHref} from '@/domain/handover-event-link';
import {programmingCheckKeys,programmingScope} from '@/domain/frontdesk-programming';
import type {CalendarEvent,EventDepartmentWork,EventPlan,ScheduleAssignment,ToolsState} from '@/domain/tools';
import {readHandoverEvents,watchEventLead} from '@/server/handover-events';

const storage=vi.hoisted(()=>({getSharedDocumentsRaw:vi.fn(),readSharedDocumentFields:vi.fn()}));
vi.mock('@/server/house-store',()=>storage);
const day='2026-12-31',prep='2026-12-30',after='2027-01-01';
const event=(id='nye',patch:Partial<CalendarEvent>={}):CalendarEvent=>({
 id,date:day,title:'New Year',start:'20:00',end:'02:00',type:'EVENT',location:'Bar',owner:'Event Lead',status:'PUBLISHED',guestFacing:true,...patch
});
const task=(id='invite',patch:Partial<EventDepartmentWork>={}):EventDepartmentWork=>({
 id,task:'Explain the event to guests',status:'OPEN',department:'Front Desk',scheduledAt:prep+'T13:59',...patch
});
const plan=(e:CalendarEvent,...departmentWork:EventDepartmentWork[]):EventPlan=>({
 id:'plan-'+e.id,eventId:e.id,departmentWork,status:'PUBLISHED',guestPromise:'',intention:'',contingencies:[],dependencies:[],contentCapture:[],closeConditions:[],notes:''
});
const shift=(personId:string,patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({
 id:'private-shift-'+personId,date:prep,personId,person:'Private name',function:'Front Desk',position:'Reception',
 start:'07:00',end:'14:00',status:'PUBLISHED',location:'Apapacho',...patch
});
type Data=Pick<ToolsState,'calendarEvents'|'eventPlans'|'scheduleAssignments'|'schedulePublications'>;
const eligible=new Set(['a','b','c','lead']);
let data:Data;
let opening:Map<string,Record<string,unknown>>;
async function actions(){
 const {items}=await readHandoverEvents(eligible);
 return Object.fromEntries(items.filter(row=>row.id.includes(':action:')).map(row=>[row.id.split(':')[3],row]));
}
beforeEach(()=>{
 vi.useFakeTimers().setSystemTime(new Date('2026-12-30T19:00:00Z'));
 vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');
 data={calendarEvents:[event()],eventPlans:[plan(event(),task())],scheduleAssignments:[shift('a')]};
 opening=new Map();
 storage.readSharedDocumentFields.mockReset().mockImplementation(async()=>({scope:'tools',revision:4,state:data}));
 storage.getSharedDocumentsRaw.mockReset().mockImplementation(async(scopes:string[])=>new Map(scopes.flatMap(scope=>
  opening.has(scope)?[[scope,{scope,revision:1,state:opening.get(scope)}]]:[])));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});

describe('Handover reads the live, dated Event Command checklist',()=>{
 it('retrieves an existing recurring ACTIVITY, its older occurrence and an EVENT without mixing their source actions',async()=>{
  const activity=event('class:31',{type:'ACTIVITY',start:'12:00',end:'13:00',title:'Art class',recurrenceSeriesId:'weekly',recurrenceDate:day});
  const old=event('class:old',{...activity,id:'class:old',date:'2026-05-01',recurrenceDate:'2026-05-01'});
  data.calendarEvents.push(activity,old);
  const a=task('invite',{sourceActionId:'standard-invite',scheduledAt:day+'T11:00',phase:'BEFORE',supportingDepartments:['Bar','Cleaning']});
  data.eventPlans.push(plan(activity,a),plan(old,{...a,scheduledAt:'2026-05-01T10:00'}));
  const before=structuredClone(data);
  const {items,issues}=await readHandoverEvents(eligible);
  expect(issues).toEqual([]);
  const rows=items.filter(w=>w.id.includes(':action:'));
  expect(rows).toHaveLength(3);
  expect(rows).toContainEqual(expect.objectContaining({id:'event:class%3A31:action:invite',sourceRef:'event:class%3A31:action:invite',occurrenceDate:day,
   source:'Event',permission:'EVENTS_VIEW',status:'Preflight',href:'/operations/events/class%3A31#event-work-action-invite',due:day+'T11:00'}));
  expect(rows).toContainEqual(expect.objectContaining({id:'event:class%3Aold:action:invite',due:'2026-05-01T10:00'}));
  expect(rows).toContainEqual(expect.objectContaining({id:'event:nye:action:invite',status:'Preparation',due:prep+'T13:59',ownerId:null,suggestedId:'a',gap:'Confirm cover'}));
  expect(items.filter(x=>x.id.startsWith('event:class%3Aold:'))).toHaveLength(1);
  expect(data).toEqual(before);
  expect(JSON.stringify(items)).not.toContain('Private name');
 });
 it('loads already-generated activity checklists exactly once without generating or changing a series',async()=>{
  const state=saveRecurringSeries(recurrenceState(),recurrenceSeries(),boundaryClock()).state;
  data=state;
  expect(state.calendarEvents.length).toBeGreaterThan(1);
  const old=state.eventPlans[0];
  old.departmentWork!.find(a=>a.sourceActionId==='host')!.status='DONE';
  const {items,issues}=await readHandoverEvents(eligible);
  const tasks=items.filter(w=>w.id.includes(':action:'));
  expect(issues).toEqual([]);
  expect(tasks).toHaveLength(state.eventPlans.length-1);
  for(const plan of state.eventPlans.slice(1)){
   const host=plan.departmentWork!.find(a=>a.sourceActionId==='host')!;
   const event=state.calendarEvents.find(e=>e.id===plan.eventId)!;
   expect(tasks).toContainEqual(expect.objectContaining({
    id:'event:'+encodeURIComponent(event.id)+':action:'+encodeURIComponent(host.id),
    occurrenceDate:event.date,title:event.title+' · '+host.task
   }));
  }
 });
 it('links each projected item to a unique rendered control in the same occurrence',async()=>{
  const e=event('class:music',{type:'ACTIVITY'});
  const p=plan(e,task('prep:1 / 2',{supportingDepartments:['Bar']}));
  data.calendarEvents=[e];data.eventPlans=[p];
  const record={extraChecks:[{id:'one:two',label:'Collect wristbands',added:{at:'2026-12-30T10:00:00Z',by:'Staff',note:''}}]};
  opening.set(programmingScope(day),{[briefingKey]:{[e.id]:record}});
  const read=await readHandoverEvents(eligible);
  const ui:ReturnType<typeof useOpening>={value:{eventId:e.id,date:day,revision:1,record,checks:{},canWrite:true},
   submit:async()=>false,busy:false,error:'',notice:'',reload:()=>{}};
  const html=renderToStaticMarkup(React.createElement(EventDaySheet,{event:e,plan:p,now:new Date()}))+
   renderToStaticMarkup(React.createElement(EventOpening,{event:e,plan:p,today:day,missing:false,opening:ui}));
  expect(read.items).toHaveLength(8);
  for(const item of read.items){
   expect(item.href).toContain('/operations/events/class%3Amusic#event-work-');
   expect(html.split('id="'+item.href!.split('#')[1]+'"')).toHaveLength(2);
  }
 });
 it('follows persisted moves without creating copies and respects completed, blocked, dependent or excluded work',async()=>{
  const tasks=[task('done',{status:'DONE'}),task('skip',{executionRequired:false}),task('delay',{status:'BLOCKED',blockedReason:'Private reason'}),
   task('live',{phase:'DURING',dependencyIds:['delay'],scheduledAt:day+'T23:00'}),task('later',{phase:'AFTER',scheduledAt:after+'T12:00'})];
  data.eventPlans=[plan(event(),...tasks)];
  const first=await actions();
  expect(Object.keys(first)).toEqual(['delay','live','later']);
  expect(first.delay.blocked).toBeTruthy();
  expect(first.live).toMatchObject({status:'Live execution',blocked:'Waiting on a prerequisite'});
  expect(first.later.status).toBe('Day After');
  expect(JSON.stringify(first)).not.toContain('Private reason');
  data.calendarEvents[0].date=after;
  tasks[2].status='DONE';
  tasks[3].scheduledAt=after+'T23:00';
  const moved=await actions();
  expect(moved.delay).toBeUndefined();
  expect(moved.live).toMatchObject({id:first.live.id,due:after+'T23:00',occurrenceDate:after,blocked:null});
  tasks[2].status='OPEN';
  expect((await actions()).delay.id).toBe(first.delay.id);
 });
 it('suppresses No-Go for that occurrence only, as well as archived and draft records',async()=>{
  for(const [id,patch] of Object.entries({cancel:{status:'ARCHIVED'},draft:{status:'DRAFT'},old:{recurrenceArchived:true},copy:{briefArchive:{reason:'CANCELLED'}},sibling:{}})){
   const row=event(id,patch as Partial<CalendarEvent>);
   data.calendarEvents.push(row);data.eventPlans.push(plan(row,task()));
  }
  opening.set(programmingScope(day),{[briefingKey]:{nye:{decision:{value:'NO GO'}}}});
  const r=await readHandoverEvents(eligible);
  expect(r.items.length).toBeGreaterThan(0);
  expect(r.items.every(w=>w.id.startsWith('event:sibling:'))).toBe(true);
  data.eventPlans.at(-1)!.status='DRAFT';
  expect((await readHandoverEvents(eligible)).items).toEqual([]);
 });
 it('respects opening, team and extra receipts and routes only actual Front Desk buttons for the current day',async()=>{
  data.calendarEvents[0].eventLeadPersonId='lead';
  data.eventPlans[0].securityPlan='private instructions';
  const receipt={at:'2026-12-30T10:00:00Z',by:'Staff',note:'private note'};
  const record={teams:{Security:receipt},instructions:{Bar:receipt},extraChecks:[
   {id:'custom',label:'Collect wristbands',added:receipt},{id:'completed',label:'Check radios',added:receipt,done:receipt}]};
  opening.set(programmingScope(day),{[briefingKey]:{nye:record},'nye:details':true});
  const {items}=await readHandoverEvents(eligible);
  expect(items.filter(w=>w.id.includes(':check:'))).toHaveLength(programmingCheckKeys.length-1);
  expect(items.filter(w=>w.id.includes(':team:')).map(w=>w.id)).toEqual(['event:nye:team:Bar']);
  expect(items.filter(w=>w.id.includes(':extra:'))).toEqual([expect.objectContaining({ownerId:'lead',leadId:'lead',id:'event:nye:extra:custom'})]);
  expect(JSON.stringify(items)).not.toContain('private');
  expect(items.find(w=>w.id.endsWith(':check:readiness'))!.blocked).toBe('Awaiting Go in Event Command');
  const brief=items.find(w=>w.id.endsWith(':check:brief'))!;
  expect(frontDeskEventHref(brief,day)).toBe('/app#'+deskCheckAnchor('nye','brief'));
  expect(frontDeskEventHref(brief,prep)).toBeNull();
  const overridden={...brief,due:prep+'T12:00'};
  expect(frontDeskEventHref(overridden,prep)).toBeNull();
  expect(frontDeskEventHref(overridden,day)).toBe('/app#'+deskCheckAnchor('nye','brief'));
  expect(frontDeskEventHref(items.find(w=>w.id.includes(':action:'))!,day)).toBeNull();
  vi.setSystemTime(new Date('2027-01-01T08:00:00Z'));
  expect((await readHandoverEvents(eligible)).items.map(w=>w.id)).toEqual(['event:nye:action:invite']);
 });
 it('identifies a spoken briefing even when optional instructions have already been saved',async()=>{
  data.eventPlans[0].departmentWork!.push(task('prep',{department:'Bar'}));
  const pending=async()=> (await readHandoverEvents(eligible)).items.filter(w=>w.briefingTeam);
  const front={title:'New Year · Confirm Front Desk briefing',briefingTeam:'Front Desk',href:'/operations/events/nye#event-work-team-Front%20Desk'};
  const bar={title:'New Year · Confirm Bar briefing',briefingTeam:'Bar',href:'/operations/events/nye#event-work-team-Bar'};
  expect(await pending()).toMatchObject([{...front,status:'Briefing pending'},{...bar,status:'Briefing pending'}]);
  const receipt={at:'2026-12-30T10:00:00Z',by:'Staff',note:'Staff only'};
  opening.set(programmingScope(day),{[briefingKey]:{nye:{instructions:{Bar:receipt}}}});
  expect(await pending()).toMatchObject([front,{...bar,status:'Brief saved · pending'}]);
  expect(JSON.stringify(await pending())).not.toContain(receipt.note);
  opening.set(programmingScope(day),{[briefingKey]:{nye:{teams:{Bar:receipt}}},'nye:brief':true});
  expect(await pending()).toEqual([]);
  expect((await actions()).prep).toMatchObject({occurrenceDate:day,due:prep+'T13:59'});
 });
 it('shows valid published checks without a plan only through the existing Front Desk surface',async()=>{
  data.eventPlans=[];
  const {items}=await readHandoverEvents(eligible);
  expect(items).toHaveLength(programmingCheckKeys.length);
  for(const item of items){
   expect(item.href).toBeNull();
   expect(frontDeskEventHref(item,day)).toContain('/app#desk-programme-nye-');
   expect(frontDeskEventHref(item,prep)).toBeNull();
  }
 });
 it('does not silently return a complete empty list on bad data or unavailable decisions',async()=>{
  data.eventPlans[0].departmentWork!.push(task());
  const conflict=await readHandoverEvents(eligible);
  expect(conflict.items.filter(w=>w.id.includes(':action:'))).toHaveLength(0);
  expect(conflict.issues.length).toBeGreaterThan(0);
  storage.getSharedDocumentsRaw.mockRejectedValueOnce(Error('unavailable'));
  const r=await readHandoverEvents(eligible);
  expect(r.items).toHaveLength(0);
  expect(r.issues.length).toBeGreaterThan(0);
  storage.readSharedDocumentFields.mockResolvedValueOnce(null);
  await expect(readHandoverEvents(eligible)).rejects.toThrow('Event calendar unavailable');
 });
 it('does not truncate older checklists at the managed 80-document batch limit',async()=>{
  data.calendarEvents=Array.from({length:82},(_,i)=>event('title-'+i,{date:shiftDay(day,-i)}));
  data.eventPlans=data.calendarEvents.map(e=>plan(e,task('x',{scheduledAt:e.date+'T14:00'})));
  expect((await readHandoverEvents(eligible)).items.filter(w=>w.id.includes(':action:'))).toHaveLength(82);
  expect(storage.getSharedDocumentsRaw.mock.calls.map(([scopes])=>scopes.length)).toEqual([80,2]);
 });
});
describe('Published coverage suggestions are distinct from ownership',()=>{
 it('uses the CDMX due minute across shift boundaries, overnight and across weeks, with no draft or guard substitution',async()=>{
  const mon='2027-01-04';
  data.scheduleAssignments.push(shift('b',{start:'14:00',end:'22:00'}),shift('c',{start:'14:00',end:'20:00',status:'DRAFT'}),
   shift('c',{date:'2027-01-03',function:'Night',position:'Night Reception · Sunday',start:'22:00',end:'06:00'}),
   shift('a',{date:'2027-01-03',function:'Night',position:'Night guard',start:'21:00',end:'07:00'}));
  data.schedulePublications={[mon]:{weekStart:mon,status:'DRAFT'}};
  data.eventPlans=[plan(event(),task('first'),task('second',{owner:'reception',scheduledAt:prep+'T14:00'}),
   task('night',{owner:'FrontDesk',scheduledAt:mon+'T05:59'}),task('gap',{scheduledAt:mon+'T06:00'}))];
  const r=await actions();
  expect([r.first.suggestedId,r.second.suggestedId,r.night.suggestedId,r.gap.suggestedId]).toEqual(['a','b','c',undefined]);
  expect(Object.values(r).every(w=>!w.ownerId)).toBe(true);
  data.schedulePublications['2026-12-28']={weekStart:'2026-12-28',status:'DRAFT'};
  expect((await actions()).night.suggestedId).toBeUndefined();
 });
 it('keeps unscheduled, date-only, ambiguous or ineligible shifts unassigned',async()=>{
  data.eventPlans=[plan(event(),task('both'),task('legacy',{scheduledAt:undefined,daysBefore:1}),task('missing',{scheduledAt:undefined}),
   task('named',{owner:'A Person'}),task('invalid',{scheduledAt:day+'T24:59'}))];
  data.scheduleAssignments.push(shift('b'));
  const r=await actions();
  expect(r.both.gap).toBe('Overlapping shifts');
  expect(r.legacy).toMatchObject({due:prep,gap:'Confirm time'});
  expect(r.invalid.due).toBeNull();
  expect(r.missing.due).toBeNull();
  expect(Object.values(r).every(w=>!w.ownerId&&!w.suggestedId)).toBe(true);
  data.scheduleAssignments=[shift('a'),shift('a',{id:'double-booking',start:'13:00'})];
  expect((await actions()).both.gap).toBe('Overlapping shifts');
  data.scheduleAssignments=[shift('disabled')];
  expect((await actions()).both.gap).toBe('Check staff account');
 });
 it('suggests a legacy host only for a unique dated title, never when ambiguous',async()=>{
  data.eventPlans=[plan(event(),task('host',{department:'Activities',scheduledAt:day+'T20:00'}))];
  data.scheduleAssignments=[shift('b',{date:day,start:'19:00',end:'23:00',function:'Activities',position:event().title})];
  expect((await actions()).host.suggestedId).toBe('b');
  data.calendarEvents.push(event('other'));
  expect((await actions()).host.suggestedId).toBeUndefined();
 });
 it('prefers the explicitly linked lead and never treats schedule or a free-text label as lead identity',async()=>{
  data.eventPlans=[plan(event(),task('host',{department:'Operations',owner:'Event Lead'}),task('unlinked',{department:'Bar',owner:'lead'}))];
  data.scheduleAssignments=[shift('b',{function:'Activities',activityId:'nye'}),shift('a',{function:'Activities',activityId:'different'})];
  const r=await actions();
  expect(r.host).toMatchObject({ownerId:null,suggestedId:'b',leadId:null,department:'Event Lead'});
  expect(r.unlinked.ownerId).toBeNull();
  data.calendarEvents[0].eventLeadPersonId='lead';
  expect((await actions()).host).toMatchObject({ownerId:'lead',leadId:'lead'});
  data.calendarEvents[0].eventLeadPersonId='disabled';
  expect((await actions()).host).toMatchObject({ownerId:null,leadId:null,gap:'Check event lead'});
 });
});

describe('Lead reminders',()=>{
 const actor={id:'login',userCode:'41'};
 const lead={id:'lead',authUserId:actor.id,userCode:actor.userCode,active:true};
 beforeEach(()=>{
  Object.assign(data,{people:[lead]});
  data.calendarEvents[0].eventLeadPersonId=lead.id;
  const checklist=[
   task('earlier',{scheduledAt:prep+'T12:50'}),
   task('now',{scheduledAt:prep+'T13:00'}),
   task('soon',{scheduledAt:prep+'T13:10'}),
   task('future',{scheduledAt:prep+'T13:11'}),
   task('stale',{scheduledAt:prep+'T06:59'}),
   task('complete',{scheduledAt:prep+'T13:01',status:'DONE'}),
  ];
  data.eventPlans=[plan(data.calendarEvents[0],...checklist)];
 });
 it('links due and overdue work across departments to the exact occurrence and action',async()=>{
  const read=await watchEventLead(actor);
  expect(read.incomplete).toBe(false);
  expect(read.cues.map(c=>[c.status,c.href.split('-').at(-1)])).toEqual([['Overdue','earlier'],['Due now','now'],['Due soon','soon']]);
  expect(read.cues[0].href).toBe('/operations/events/nye#event-work-action-earlier');
  data.eventPlans[0].departmentWork![0].status='DONE';
  expect((await watchEventLead(actor)).cues).toHaveLength(2);
  expect((await watchEventLead({...actor,id:'other'})).cues).toEqual([]);
  Object.assign(data,{people:[{...lead,active:false}]});
  expect((await watchEventLead(actor)).cues).toEqual([]);
 });
 it('excludes cancelled and No-Go work, validates receipt availability and follows reassignments',async()=>{
  storage.getSharedDocumentsRaw.mockRejectedValueOnce(Error('Unavailable'));
  expect(await watchEventLead(actor)).toEqual({cues:[],incomplete:true});
  opening.set(programmingScope(day),{[briefingKey]:{nye:{decision:{value:'NO GO'}}}});
  expect((await watchEventLead(actor)).cues).toEqual([]);
  opening.clear();
  data.calendarEvents[0].status='ARCHIVED';
  expect((await watchEventLead(actor)).cues).toEqual([]);
  data.calendarEvents[0].status='PUBLISHED';
  data.calendarEvents[0].eventLeadPersonId='other';
  expect((await watchEventLead(actor)).cues).toEqual([]);
 });
});

describe('Handover automatic ownership from the published schedule',()=>{
 const week='2026-12-28';
 const staff=(id:string)=>({id,active:true,authUserId:'login-'+id,staffType:'STAFF'});
 const logins=()=>new Map([...eligible].map(id=>[id,{userId:'login-'+id,deskOnly:false}]));
 const assigned=async(recipients=logins())=>(await readHandoverEvents(eligible,recipients)).items.filter(i=>i.id.includes(':action:'));
 beforeEach(()=>{
  data.schedulePublications={[week]:{weekStart:week,status:'PUBLISHED'}};
  Object.assign(data,{people:[staff('a'),staff('b'),{...staff('c'),staffType:undefined},{...staff('vol'),staffType:'VOLUNTEER'}]});
 });
 it('routes prep at the deadline, excludes volunteer posts and tracks a shift change without copying actions',async()=>{
  data.eventPlans=[plan(event(),task('announce',{scheduledAt:prep+'T13:00'}),task('email',{scheduledAt:prep+'T16:00'}))];
  data.scheduleAssignments=[shift('a',{position:'FD Staff AM'}),shift('b',{position:'FD Staff PM',start:'14:00',end:'21:00'}),
   shift('vol',{position:'Reception'}),shift('extra',{position:'FD Volunteer AM',start:'11:00',end:'16:00'}),
   shift('c',{position:'Desk',templateSlotId:'FD-VOLUNTEER-PM',start:'16:00',end:'21:00'})];
  const recipients=logins();
  recipients.get('a')!.deskOnly=true;
  const before=structuredClone(data);
  const items=await assigned(recipients);
  expect(items.map(i=>[i.ownerId,i.suggestedId,i.gap])).toEqual([['a','a',null],['b','b',null]]);
  expect(data).toEqual(before);
  data.scheduleAssignments[0]=shift('c');
  expect((await assigned()).map(i=>[i.id,i.ownerId])).toEqual([[items[0].id,'c'],[items[1].id,'b']]);
  data.eventPlans[0].departmentWork![0].status='DONE';
  expect((await assigned()).map(i=>i.ownerId)).toEqual(['b']);
 });
 it('never guesses the owner of an overlapping, unauthorized, unlinked, draft, or mismatched task',async()=>{
  const read=async(r=logins())=>(await assigned(r))[0];
  data.scheduleAssignments.push(shift('b'));
  expect(await read()).toMatchObject({ownerId:null,gap:'Overlapping shifts'});
  data.scheduleAssignments.pop();
  expect(await read(new Map())).toMatchObject({ownerId:null,gap:'Check staff account'});
  expect(await read(new Map([['a',{userId:'relinked',deskOnly:false}]]))).toMatchObject({ownerId:null,gap:'Check staff account'});
  data.schedulePublications![week].status='DRAFT';
  expect(await read()).toMatchObject({ownerId:null,gap:'No published cover'});
  data.schedulePublications![week].status='PUBLISHED';
  data.eventPlans=[plan(event(),task('conflict',{owner:'Front Desk',department:'Bar'}))];
  expect((await read()).ownerId).toBeNull();
  data.scheduleAssignments=[shift('a',{function:'Bar'})];
  data.eventPlans=[plan(event(),task('bar',{department:'Bar'}))];
  expect((await read()).ownerId).toBe('a');
  expect((await read(new Map([['a',{userId:'login-a',deskOnly:true}]]))).ownerId).toBeNull();
  Object.assign(data,{people:[staff('a'),{...staff('b'),authUserId:'login-a'}]});
  expect((await read()).ownerId).toBeNull();
 });
 it('respects overnight reception and keeps past actions and unlinked leads out of automatic assignments',async()=>{
  data.scheduleAssignments=[shift('c',{date:'2027-01-03',function:'Night',position:'Night Reception',start:'21:00',end:'06:00'}),
    shift('a',{date:'2027-01-03',function:'Night',position:'Night guard',start:'21:00',end:'07:00'}),
    shift('b',{date:day,function:'Activities',position:'Event Lead',activityId:'nye',start:'19:00',end:'23:00'})];
  data.eventPlans=[plan(event(),task('night',{scheduledAt:'2027-01-04T05:59'}),task('lead',{department:'Activities',scheduledAt:day+'T20:00'}))];
  const r=await assigned();
  expect(r.find(i=>i.id.endsWith(':night'))!.ownerId).toBe('c');
  expect(r.find(i=>i.id.endsWith(':lead'))!.ownerId).toBeNull();
  vi.setSystemTime(new Date('2027-01-05T19:00:00Z'));
  expect((await assigned()).every(i=>!i.ownerId)).toBe(true);
 });
});
