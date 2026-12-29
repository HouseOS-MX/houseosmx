import {describe,it,expect} from 'vitest';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import type {AccessProfile} from '@/config/access/permissions';
import type {EventPlan, CalendarEvent,ToolsState,ActivityStandardDefinition,StandardTemplateDefinition} from '@/domain/tools';
import {briefReadiness} from '@/domain/brief-readiness';
import {guestAccessError} from '@/domain/brief-guest-access';
import {activityBriefFields,planBriefFields} from '@/domain/event-brief';
import {recurringPlanFromStandard} from '@/domain/activity-recurrence';
import {readEventRoleSchedule} from '@/domain/event-role-projection';

const actor={id:'planner',displayName:'Test Planner',userCode:'01'};
const owner:AccessProfile={id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'};
const event:CalendarEvent={id:'show',title:'Night show',type:'EVENT',date:'2027-01-03',start:'20:00',end:'02:00',location:'Hall',owner:'Desk',eventLeadPersonId:'one',status:'PUBLISHED',guestFacing:true};
const plan:EventPlan={id:'plan',eventId:'show',guestPromise:'Guided walk',intention:'Connect visitors',status:'PUBLISHED',dependencies:[],contingencies:['Call the duty manager and cancel if unsafe.'],guestAccess:'HOUSE',closeConditions:[],notes:'',contentCapture:[],departmentWork:[{id:'door',status:'OPEN',task:'Walk with the group',department:'Front Desk',phase:'DURING',scheduledAt:'2027-01-04T00:10',owner:'Front Desk'}]};
const roster={calendarEvents:[event],people:[{id:'one',name:'Test Person',active:true}],schedulePublications:{},scheduleAssignments:[{function:'Front Desk',status:'PUBLISHED',personId:'one',date:event.date,start:'19:00',end:'02:00'}]} as unknown as ToolsState;
const run=(p:EventPlan=plan,r=roster)=>briefReadiness(p,event,readEventRoleSchedule(event,p,r),r);
const action=(owner:string,when='2027-01-04T00:10')=>({...plan,departmentWork:[{...plan.departmentWork![0],owner,scheduledAt:when}]});
const open:EventPlan={...plan,guestAccess:'OUTSIDE'};
const safe={...open,securityPlan:'Check entry with the door lead. Close at capacity and alert the manager.'};
describe('Guest access and security planning',()=>{
 it('lets planners save unfinished drafts and checks the published version server-side',()=>{
  const save=(value:EventPlan)=>sharedToolsDenial({eventPlans:[plan]},{eventPlans:[value]},owner,actor);
  expect(save({...open,status:'DRAFT'})).toBeNull();
  expect(save(open)).toMatch(/Security plan/);
  expect(save(safe)).toBeNull();
  expect(sharedToolsDenial({eventPlans:[safe]},{eventPlans:[open]},owner,actor)).toMatch(/Security plan/);
  expect(sharedToolsDenial({eventPlans:[safe]},{eventPlans:[{...open,guestAccess:undefined}]},owner,actor)).toMatch(/Guest access/);
 });
 it('rejects invalid admission data and placeholders including legacy inputs',()=>{
  for(const securityPlan of ['', ' ', 'TBD.', 'n/a', '??','x','  por confirmar ', 'y'.repeat(2001)])expect(guestAccessError({...open,securityPlan},true)).toBeTruthy();
  expect(guestAccessError({guestAccess:'bad'} as never,true)).toBeTruthy();
  expect(guestAccessError({...open,securityPlan:2 as never},true)).toBeTruthy();
 });
 it('asks for confirmation for a legacy public brief without inferring approval',()=>{
  const value={...plan,guestAccess:undefined,guestPromise:'Open to the public'};
  expect(run(value)).toContainEqual(expect.objectContaining({target:'audience',severity:'critical'}));
  expect(guestAccessError(value,true)).toMatch(/Guest access/);
  expect(guestAccessError(value,true,value)).toBeNull();
  expect(run({...plan,guestAccess:undefined})).toContainEqual(expect.objectContaining({severity:'warning',target:'audience'}));
  expect(run(open)).toContainEqual(expect.objectContaining({target:'security'}));
  expect(run(safe)).toEqual([]);
 });
 it('carries forward the plan without copying attendance or sign-off',()=>{
  const def={...safe,...activityBriefFields(safe),activityKey:'walk',title:'Walk',location:'Hall',owner:'Management',start:'20:00',end:'02:00'} as ActivityStandardDefinition;
  const std={id:'std',version:1,activityDefinition:def,status:'PUBLISHED'} as StandardTemplateDefinition;
  expect(planBriefFields(def)).toMatchObject({guestAccess:'OUTSIDE',securityPlan:safe.securityPlan});
  expect(recurringPlanFromStandard('new',std)).toMatchObject({guestAccess:'OUTSIDE',securityPlan:safe.securityPlan});
  const missing={...std,activityDefinition:{...def,securityPlan:undefined}};
  expect(sharedToolsDenial({standards:[]},{standards:[missing]},owner,actor)).toMatch(/Security/);
 });
});
describe('Brief ownership at each deadline',()=>{
 it('accepts a single published match after midnight across a week boundary',()=>{
  expect(run()).toEqual([]);
  expect(run(action('Test Person'))).toEqual([]);
  expect(run(action('Event Lead'))).toEqual([]);
  expect(run(action('Test Person','2027-01-04T02:00'))[0]?.message).toContain('no matching published shift');
  expect(run(action('Event Lead','2027-01-04T02:00'))[0]?.message).toContain('no matching published shift');
 });
 it('does not trust draft, duplicated, unconfirmed or absent coverage',()=>{
  const draft={...roster,schedulePublications:{'2026-12-28':{weekStart:'2026-12-28',status:'DRAFT' as const}}};
  expect(run(plan,draft)[0]?.message).toMatch(/No published/);
  expect(run(action('Test Person'),draft)[0]?.target).toBe('owner');
  const overlap={...roster,people:[...roster.people,{...roster.people[0],id:'two',name:'Test Guest'}],scheduleAssignments:[...roster.scheduleAssignments,{...roster.scheduleAssignments[0],personId:'two'}]};
  expect(run(plan,overlap)[0]?.message).toMatch(/multiple matches/);
  expect(briefReadiness(plan,event)[0]?.key).toBe('no-roster');
  expect(run(action('Vendor'))[0]?.message).toMatch(/manually/);
  expect(run(action(''))[0]).toMatchObject({severity:'critical',target:'owner'});
 });
 it('targets workstream owners separately, ignores exclusions, and does not mutate live work',()=>{
  const value={...plan,departmentWork:[{...plan.departmentWork![0],workstreamOwner:'Bar'},{...plan.departmentWork![0],id:'archived',executionRequired:false,owner:''}]};
  const before=structuredClone(value);
  expect(run(value)).toEqual([expect.objectContaining({target:'workstreamOwner',rowId:'door'})]);
  expect(value).toEqual(before);
  expect(run({...plan,departmentWork:[]})[0]?.target).toBe('add');
 });
 it('flags a saved noncomparable target and uses stable field IDs',()=>{
  expect(run({...plan,successMeasures:[{id:'rate',metric:'participationRate',name:'Share',explanation:'',unit:'%',target:50,denominator:'UNIQUE_EVENT_PARTICIPANTS'}]})[0]).toMatchObject({target:'measure',rowId:'rate'});
  expect(briefReadiness(plan)).toEqual([]);
 });
});
