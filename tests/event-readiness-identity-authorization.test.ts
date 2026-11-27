import {projectSharedRead} from './helpers/project-shared-read';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {CalendarEvent,EventPlan,RosterPerson} from '@/domain/tools';
import type {Requirement} from '@/domain/requirement';
import type {RequirementLifecycleControl} from '@/domain/requirement-lifecycle';
import type {StoredUser} from '@/server/house-store';
import {applyRequirementLifecycle,emptyRequirementLifecycle} from '@/domain/requirement-lifecycle';
import {evaluateEventReadiness} from '@/domain/event-readiness-three-s';
import {projectEventReadinessRequirement} from '@/server/event-readiness-three-s';

const s=vi.hoisted(()=>({userId:'auth-B',people:[] as RosterPerson[],users:[] as StoredUser[],source:null as Requirement|null,control:null as RequirementLifecycleControl|null,permissions:['SHIFT_EXECUTION'],actions:[] as Array<{id:string;action:unknown;actor:unknown}>}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-session'})})}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async()=>({state:{people:s.people}}))(),fields),sessionUser:async()=>s.users.find(user=>user.id===s.userId)||null,listAllUsers:async()=>s.users,getSharedDocument:async()=>({state:{people:s.people}})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({}),userHasPermissionResolved:async()=>true,permissionDenied:()=>Response.json({error:'denied'},{status:403})}));
vi.mock('@/config/access/permissions',()=>({hasPermission:(_:unknown,permission:string)=>s.permissions.includes(permission)}));
vi.mock('@/server/requirement-engine',()=>({getRequirementDetail:async()=>s.source?applyRequirementLifecycle(s.source,s.control):null}));
vi.mock('@/server/control-engine',()=>({getRetainedControlQueue:async()=>({items:[]})}));
vi.mock('@/server/requirement-lifecycle-store',()=>({getRequirementLifecycleControl:async()=>s.control}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>({state:{mode:'LIVE'}})}));
vi.mock('@/server/requirement-lifecycle-service',()=>({applyRequirementLifecycleAction:async(id:string,action:unknown,actor:unknown)=>{s.actions.push({id,action,actor});return{requirement:applyRequirementLifecycle(s.source!,s.control),control:s.control};}}));
import {canonicalPersonForUser} from '@/server/person-model';
import {PATCH} from '@/app/api/requirements/[id]/route';

const person=(id:string,active=true):RosterPerson=>({id,authUserId:id.replace('person-','auth-'),name:'Alex',userCode:'35',active,primaryFunction:'Activities',functions:['Activities'],phone:''});
const user=(id:string,active=true):StoredUser=>({id,displayName:'Alex',userCode:'35',active,role:'Reception',createdAt:'2026-10-08T00:00:00Z'});
const event:CalendarEvent={id:'retained-event-A',title:'Retained Alex event',type:'EVENT',date:'2026-10-20',start:'20:00',end:'23:00',location:'Bar',owner:'Alex',eventLeadPersonId:'person-A',status:'PUBLISHED',guestFacing:true};
const plan:EventPlan={id:'retained-plan-A',eventId:event.id,status:'PUBLISHED',intention:'Host',guestPromise:'Welcome',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:[{id:'host',sourceActionId:'host',department:'Activities',task:'Host',status:'OPEN'}]};
const project=(lead='person-A',existing?:Requirement)=>projectEventReadinessRequirement(evaluateEventReadiness({event:{...event,eventLeadPersonId:lead},plan,standards:[],now:new Date('2026-10-20T12:00:00Z')}),s.people,existing)!;
const patch=(type='ACKNOWLEDGE')=>PATCH(new Request('http://isolated.test/api/requirements/retained',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({type})}),{params:Promise.resolve({id:s.source!.id})});
beforeEach(()=>{s.userId='auth-B';s.people=[person('person-A',false),person('person-B')];s.users=[user('auth-A',false),user('auth-B')];s.control=null;s.permissions=['SHIFT_EXECUTION'];s.actions=[];s.source=project();});

describe('real Requirement PATCH with explicit Person/Auth binding and future-reuse fixtures',()=>{
 it('denies same-name same-code successor B ACKNOWLEDGE with 403 and performs no action',async()=>{expect((await canonicalPersonForUser('auth-B'))?.id).toBe('person-B');expect(s.source!.assignedPersonId).toBe('person-A');expect((await patch()).status).toBe(403);expect(s.actions).toHaveLength(0);});
 it('denies B START_ACTION based on the retained A ownership',async()=>{expect((await patch('START_ACTION')).status).toBe(403);expect(s.actions).toHaveLength(0);});
 it('denies the same-name successor with a different code too',async()=>{s.people[1].userCode='36';s.users[1].userCode='36';expect((await patch()).status).toBe(403);expect(s.actions).toHaveLength(0);});
 it('allows correctly bound active A with existing execution permission',async()=>{s.userId='auth-A';s.people[0].active=true;s.users[0].active=true;expect((await canonicalPersonForUser('auth-A'))?.id).toBe('person-A');expect((await patch()).status).toBe(200);expect(s.actions[0].actor).toEqual({id:'auth-A',name:'Alex'});});
 it('never grants A-owned work to an unbound same-name/code login',async()=>{s.people[1].authUserId=undefined;expect(await canonicalPersonForUser('auth-B')).toBeNull();expect((await patch()).status).toBe(403);expect(s.actions).toHaveLength(0);});
 it('requires execution permission even for correctly bound A',async()=>{s.userId='auth-A';s.people[0].active=true;s.users[0].active=true;s.permissions=[];expect((await patch()).status).toBe(403);expect(s.actions).toHaveLength(0);});
 it('allows B after an explicit canonical Event Lead change without replacing the Requirement',async()=>{const first=s.source!;s.source=project('person-B',first);expect(s.source).toMatchObject({id:first.id,key:first.key,createdAt:first.createdAt,assignedPersonId:'person-B'});expect((await patch()).status).toBe(200);expect(s.actions[0].actor).toEqual({id:'auth-B',name:'Alex'});});
 it('keeps B denied during pending governed transfer',async()=>{s.control={...emptyRequirementLifecycle(s.source!.id),transfer:{previousPersonId:'person-A',nextPersonId:'person-B',reason:'Handover',transferredAt:'2026-10-20T11:00:00Z',transferredBy:'Alex A'}};s.source=project('person-A',{...s.source!,assignedPersonId:'person-B'});expect((await patch()).status).toBe(403);expect(s.actions).toHaveLength(0);});
 it('allows accepted governed B while the source refresh remains canonical A',async()=>{s.control={...emptyRequirementLifecycle(s.source!.id),transfer:{previousPersonId:'person-A',nextPersonId:'person-B',reason:'Handover',transferredAt:'2026-10-20T11:00:00Z',transferredBy:'Alex A',acceptedAt:'2026-10-20T11:10:00Z',acceptedBy:'Alex B'}};s.source=project('person-A',{...s.source!,assignedPersonId:'person-B'});expect(s.source.assignedPersonId).toBe('person-A');expect(applyRequirementLifecycle(s.source,s.control).assignedPersonId).toBe('person-B');expect((await patch()).status).toBe(200);});
 it('preserves existing management override with both governed permissions',async()=>{s.permissions=['SHIFT_EXECUTION','RESPONSIBLE_PERSON_SET'];expect(s.source!.assignedPersonId).toBe('person-A');expect((await patch()).status).toBe(200);expect(s.actions).toHaveLength(1);});
 it('does not let management bypass the existing execution-permission gate',async()=>{s.permissions=['RESPONSIBLE_PERSON_SET'];expect((await patch()).status).toBe(403);expect(s.actions).toHaveLength(0);});
});
