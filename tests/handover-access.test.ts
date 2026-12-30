import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import type {WorkItem} from '@/domain/handover-work';
import type {Requirement} from '@/domain/requirement';
import type {CalendarEvent,RosterPerson,ScheduleAssignment,ToolsState} from '@/domain/tools';
import {accessWithRoster} from '@/server/access-control';
import {readHandoverAccess} from '@/server/handover-access';
import {readHandoverPlanner} from '@/server/handover-planner';
import type {StoredUser} from '@/server/house-store';

const db=vi.hoisted(()=>({read:vi.fn(),users:vi.fn(),assignments:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:db.read,listAllUsers:db.users}));
vi.mock('@/server/access-assignments',()=>({listUserAccessAssignments:db.assignments}));
vi.mock('@/server/requirement-lifecycle-store',()=>({getRequirementLifecycleControl:vi.fn()}));

const user=(id:string,role='Bar'):StoredUser=>({id:'login-'+id,displayName:'Same name',role,userCode:id,active:true,createdAt:''});
const person=(id:string,extra:Partial<RosterPerson>={}):RosterPerson=>({
 id,name:'Same name',userCode:id,active:true,phone:'private phone',primaryFunction:'Bar',functions:['Bar'],authUserId:user(id).id,...extra
});
const report=(id:string,reportsTo:string)=>({id,fields:{reportsTo,comments:'private comment'},document:'private ID'});
const actor=user('me','Operations Manager');
const profile:AccessProfile={id:'a',mode:'USER',label:'a',permissions:'ALL',properties:[HANDOVER_PROPERTY]};
const shift=(extra:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({
 id:'shift',date:'2026-12-20',function:'Front Desk',position:'Desk',person:'Same name',personId:'me',
 status:'PUBLISHED',location:'Desk',start:'10:00',end:'14:00',...extra
});
const item=(extra:Partial<WorkItem>={}):WorkItem=>({
 id:'event:one:action:job',source:'Event',title:'Get ready',ownerId:null,department:'Front Desk',
 due:'2026-12-20T13:00',createdAt:null,href:null,permission:'EVENTS_VIEW',...extra
});
let state:Pick<ToolsState,'people'|'scheduleAssignments'|'calendarEvents'|'schedulePublications'>;
let entries:ReturnType<typeof report>[];
const read=()=>readHandoverAccess(actor,profile);
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-20T18:00:00Z')); // 12:00 Mexico City
 vi.resetAllMocks();
 state={people:[person('me'),person('staff')],scheduleAssignments:[],calendarEvents:[],schedulePublications:{}};
 entries=[report('staff','me')];
 db.read.mockImplementation(async(scope:string)=>({state:scope==='tools'?state:{version:1,entries}}));
 db.users.mockResolvedValue([actor,user('staff')]);
 db.assignments.mockResolvedValue({});
});
afterEach(()=>vi.useRealTimers());

describe('Handover permissions',()=>{
 it('uses the last direct People link, including active reports without login, and never returns HR fields',async()=>{
  state.people.push(person('unlinked',{authUserId:undefined}),person('retired',{active:false}),person('vol',{staffType:'VOLUNTEER'}),
   person('former'),person('indirect'),person('peer'));
  entries.push(report('unlinked','me'),report('retired','me'),report('vol','me'),report('former','me'),
   report('former','peer'),report('indirect','staff'),report('peer',''));
  const access=await read();
  expect(access.personId).toBe('me');
  expect(access.team.map(p=>p.id)).toEqual(['staff','unlinked']);
  expect([...access.eligible]).toEqual(['me','staff']);
  expect(JSON.stringify(access)).not.toMatch(/private|reportsTo|authUserId|userCode|retired|"vol"/);
  expect(db.read).toHaveBeenCalledTimes(2);
  expect(db.assignments).toHaveBeenCalledTimes(1);
  expect(db.users).toHaveBeenCalledTimes(1);
 });
 it('clears stale team rights on reassignment and fails closed on a loop or missing directory',async()=>{
  entries.push(report('me','staff'));
  expect(await read()).toMatchObject({team:[],issues:[expect.stringMatching(/loop/)]});
  entries.push(report('me',''),report('staff',''));
  expect(await read()).toMatchObject({team:[],issues:[]});
  db.read.mockImplementation(async(scope:string)=>{if(scope==='tools')return {state};throw Error('private database message');});
  expect(await read()).toMatchObject({personId:'me',team:[],issues:[expect.stringMatching(/Reporting lines/)]});
 });
 it('requires unique, active, code-consistent ID bindings and property access',async()=>{
  state.scheduleAssignments=[shift()];
  state.people.push(person('copy',{authUserId:actor.id}));
  const duplicate=await read();
  expect(duplicate.personId).toBeNull();expect(duplicate.team).toEqual([]);expect(duplicate.onDuty(item())).toBe(false);
  expect([...duplicate.eligible]).toEqual(['staff']);
  state.people=[person('me',{userCode:'wrong'}),person('staff')];
  expect((await read()).personId).toBeNull();
  state.people=[person('me',{active:false}),person('staff')];
  expect((await read()).personId).toBeNull();
  await expect(readHandoverAccess(actor,{...profile,properties:['elsewhere']})).rejects.toThrow('property');
  state.people=[person('me'),person('me')];
  await expect(read()).rejects.toThrow('unique');
 });
 it('checks resolved desk access and excludes suspended and wrong-property logins from the transfer plan',async()=>{
  state.people.push(person('desk',{primaryFunction:'Front Desk'}),person('other'),person('inactive'));
  db.users.mockResolvedValue([actor,user('staff'),user('desk','Reception'),user('other'),{...user('inactive'),active:false}]);
  db.assignments.mockResolvedValue({
   'login-desk':{permissions:['SHIFT_EXECUTION','STAFF_OVERVIEW_VIEW'],properties:[HANDOVER_PROPERTY]},
   'login-other':{permissions:'ALL',properties:['elsewhere']}
  });
  expect([...(await read()).eligible]).toEqual(['me','staff']);
  const planner=await readHandoverPlanner(profile);
  const plan=planner({id:'work',ownerFunction:'Management',assignedPersonId:'me',propertyId:HANDOVER_PROPERTY,policy:{}} as Requirement);
  expect(plan.options.map(p=>p.id)).toEqual(['staff']);
  db.assignments.mockRejectedValue(Error('private'));
  expect(await read()).toMatchObject({eligible:new Set(),issues:[expect.stringMatching(/Recipient access/)]});
 });
});

describe('On duty',()=>{
 it('checks current shift, source and department permissions, and the event deadline for a limited desk account',async()=>{
  const desk=user('me','Reception');
  state.people=[person('me',{primaryFunction:'Front Desk'})];
  db.users.mockResolvedValue([desk]);
  const limited=accessWithRoster(desk,null,state.people)!;
  state.scheduleAssignments=[shift()];
  const access=await readHandoverAccess(desk,limited);
  expect(limited.frontDeskOnly).toBe(true);
  expect(access.onDuty(item())).toBe(true);
  expect(access.onDuty(item({due:'2026-12-20T14:00'}))).toBe(false);
  expect(access.onDuty(item({due:null}))).toBe(false);
  expect(access.onDuty(item({due:'2026-02-31T12:00'}))).toBe(false);
  expect(access.onDuty(item({due:'2026-12-20T19:59:59Z'}))).toBe(true);
  expect(access.onDuty(item({due:'2026-12-20T21:00:00Z'}))).toBe(false);
  expect(access.onDuty(item({department:'Bar'}))).toBe(false);
  expect(access.onDuty(item({permission:'OPERATIONS_VIEW'}))).toBe(false);
  expect(access.onDuty(item({sensitive:true}))).toBe(false);
  expect(access.onDuty(item({permission:undefined}))).toBe(false);
  state.scheduleAssignments=[shift({function:'Bar'})];
  expect((await readHandoverAccess(desk,limited)).onDuty(item({department:'Bar'}))).toBe(false);
 });
 it('resolves shift bounds once, without timezone formatters per event row',async()=>{
  state.scheduleAssignments=[shift()];
  const access=await read();
  const formatter=vi.spyOn(Intl,'DateTimeFormat');
  try{
   const rows=Array.from({length:3500},(_,i)=>item({id:'event:one:action:'+i}));
   expect(rows.filter(access.onDuty)).toHaveLength(3500);
   expect(formatter).not.toHaveBeenCalled();
  }finally{formatter.mockRestore();}
 });
 it('uses an end-exclusive CDMX interval across midnight and rejects drafts, unpublished weeks and unrelated shifts',async()=>{
  vi.setSystemTime(new Date('2026-12-21T07:00Z'));
  const night=shift({start:'22:00',end:'07:00',function:'Night',position:'Night reception · Sun'});
  state.scheduleAssignments=[night];
  expect((await read()).onDuty(item())).toBe(true);
  for(const override of [{position:'Night guard'},{personId:undefined},{personId:'staff'},{status:'DRAFT' as const}]){
   state.scheduleAssignments=[{...night,...override}];
   expect((await read()).onDuty(item())).toBe(false);
  }
  state.scheduleAssignments=[night];
  state.schedulePublications={'2026-12-14':{weekStart:'2026-12-14',status:'DRAFT'}};
  expect((await read()).onDuty(item())).toBe(false);
  state.schedulePublications={};
  vi.setSystemTime(new Date('2026-12-21T13:00Z'));
  expect((await read()).onDuty(item())).toBe(false);
 });
 it('requires a named House responsibility and keeps private work out of duty',async()=>{
  state.scheduleAssignments=[shift({function:'Management',position:'Admin'})];
  expect((await read()).onDuty(item())).toBe(false);
  state.scheduleAssignments=[shift({function:'Management',position:'Responsible for house'})];
  const access=await read();
  expect(access.onDuty(item({department:'Bar'}))).toBe(true);
  expect(access.onDuty(item({source:'Training'}))).toBe(false);
  expect(access.onDuty(item({source:'Guest Care',sensitive:true}))).toBe(false);
 });
 it('recognizes only the live published event and explicit lead',async()=>{
  const event={id:'one',type:'EVENT',eventLeadPersonId:'me',status:'PUBLISHED',date:'2026-12-20',start:'11:00',end:'14:00'} as CalendarEvent;
  state.calendarEvents=[event];
  const work=item({leadId:'me'});
  const access=await read();
  expect(access.onDuty(work)).toBe(true);
  expect(access.onDuty({...work,id:'event:other:action:job'})).toBe(false);
  expect(access.onDuty({...work,leadId:'staff'})).toBe(false);
  for(const override of [{eventLeadPersonId:undefined},{status:'DRAFT' as const},{recurrenceArchived:true},{end:'12:00'}]){
   state.calendarEvents=[{...event,...override}];
   expect((await read()).onDuty(work)).toBe(false);
  }
 });
});

it('restricts automatic event routing to personal Handover users with Event access',async()=>{
 state.people.push(person('desk',{primaryFunction:'Front Desk'}));
 db.users.mockResolvedValue([actor,user('desk','Reception'),user('staff','Cleaning')]);
 db.assignments.mockResolvedValue({'login-desk':{permissions:['EVENTS_VIEW','FRONT_DESK_VIEW','STAFF_OVERVIEW_VIEW'],properties:[HANDOVER_PROPERTY]}});
 const access=await read();
 expect(access.eventRecipients?.get('desk')).toEqual({userId:'login-desk',deskOnly:true});
 expect(access.eventRecipients?.has('staff')).toBe(false);
 expect(access.missingManagers).toBeUndefined();
});
it('shows only People editors their visible missing reporting lines, using the latest profile save',async()=>{
 const owner=user('person-mario','Owner');
 state.people.push(person('person-mario'),person('inactive',{active:false}),person('vol',{staffType:'VOLUNTEER'}));
 db.users.mockResolvedValue([owner,actor,user('staff')]);
 entries=[report('staff',''),report('staff','person-mario')];
 const access=await readHandoverAccess(owner,profile);
 expect(access.missingManagers).toBe(1);
 expect(access.team.map(r=>r.id)).toEqual(['staff']);
 entries.push(report('me','person-mario'));
 expect((await readHandoverAccess(owner,profile)).missingManagers).toBe(0);
});
