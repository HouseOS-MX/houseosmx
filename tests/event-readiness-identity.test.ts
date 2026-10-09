import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {CalendarEvent,EventPlan,RosterPerson} from '@/domain/tools';
import type {Requirement} from '@/domain/requirement';
import {evaluateEventReadiness} from '@/domain/event-readiness-three-s';
import {applyRequirementLifecycle,emptyRequirementLifecycle,requirementClockSummary,type RequirementLifecycleControl} from '@/domain/requirement-lifecycle';

const store=vi.hoisted(()=>({events:[] as CalendarEvent[],plans:[] as EventPlan[],people:[] as RosterPerson[],requirement:null as Requirement|null,writes:0}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>({state:{calendarEvents:store.events,eventPlans:store.plans,people:store.people,standards:[]}})}));
vi.mock('@/server/binding-store',()=>({
 listRequirements:async()=>store.requirement?[store.requirement]:[],
 getRequirementByKey:async()=>store.requirement,
 upsertRequirement:async(row:Requirement)=>{store.writes++;store.requirement=structuredClone(row);return store.requirement;},
 appendOperationalEvent:vi.fn(),
}));
import {applyEventReadinessThreeS,planEventReadinessThreeS,projectEventReadinessRequirement} from '@/server/event-readiness-three-s';

const now=new Date('2026-10-20T12:00:00Z');
const person=(id:string,active=true,name='Alex',code='35'):RosterPerson=>({id,authUserId:id.replace('person-','auth-'),name,userCode:code,active,primaryFunction:'Activities',functions:['Activities'],phone:''});
const people=()=>[person('person-A',false),person('person-B'),person('person-C',true,'Casey','36')];
const event=(patch:Partial<CalendarEvent>={}):CalendarEvent=>({id:'retained-event-A',title:'Retained Alex event',type:'EVENT',date:'2026-10-20',start:'20:00',end:'23:00',location:'Bar',owner:'Alex',eventLeadPersonId:'person-A',status:'PUBLISHED',guestFacing:true,...patch});
const plan:EventPlan={id:'retained-plan-A',eventId:'retained-event-A',status:'PUBLISHED',intention:'Host',guestPromise:'Welcome',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:[{id:'host',sourceActionId:'host',department:'Activities',task:'Host',status:'OPEN'}]};
const evaluate=(patch:Partial<CalendarEvent>={},at=now)=>evaluateEventReadiness({event:event(patch),plan,standards:[],now:at});
const project=(patch:Partial<CalendarEvent>={},existing?:Requirement)=>projectEventReadinessRequirement(evaluate(patch),people(),existing)!;
const control=(id:string,accepted=false):RequirementLifecycleControl=>({
 ...emptyRequirementLifecycle(id,'2026-10-20T11:00:00Z'),
 firstAcknowledgedAt:'2026-10-20T11:05:00Z',firstAcknowledgedBy:'Alex A',
 firstActionAt:'2026-10-20T11:10:00Z',firstActionBy:'Alex A',dependencyIds:['dependency-1'],
 statusOverride:'BLOCKED',block:{blocker:'Sound unavailable',impact:'Cannot host',attemptedActions:['Called vendor'],recommendedNext:'Confirm delivery',neededUnblocker:'Sound',recordedAt:'2026-10-20T11:15:00Z',recordedBy:'Alex A'},
 dispute:{reason:'Equipment differs',evidence:'Approved brief',recommendedCorrection:'Confirm kit',recordedAt:'2026-10-20T11:20:00Z',recordedBy:'Alex A'},
 deadlineOverride:{originalDeadline:'2026-10-20T22:00:00Z',deadline:'2026-10-20T23:00:00Z',reason:'Governed extension',approvedAt:'2026-10-20T11:30:00Z',approvedBy:'Manager',wasAlreadyLate:false},
 transfer:{previousPersonId:'person-A',nextPersonId:'person-B',reason:'Shift handover',transferredAt:'2026-10-20T11:45:00Z',transferredBy:'Alex A',...(accepted?{acceptedAt:'2026-10-20T11:50:00Z',acceptedBy:'Alex B'}:{})},
});

beforeEach(()=>{store.events=[event()];store.plans=[plan];store.people=people();store.requirement=null;store.writes=0;});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});

describe('Event Readiness explicit source identity',()=>{
 it('carries the canonical lead ID separately from readable owner text',()=>{expect(evaluate()).toMatchObject({eventLeadPersonId:'person-A',ownerName:'Alex',requirementProjection:'CREATE_OR_UPDATE'});});
 it('pins A when both active People have the same display name',()=>{expect(projectEventReadinessRequirement(evaluate(),[person('person-A'),person('person-B')])!.assignedPersonId).toBe('person-A');});
 it('keeps retained inactive A when same-name successor B has the same code 35',()=>{expect(project().assignedPersonId).toBe('person-A');});
 it('ignores both renamed source text and changed code snapshots',()=>{expect(projectEventReadinessRequirement(evaluate({owner:'Alex'}),[person('person-A',false,'Renamed A',''),person('person-B')])!.assignedPersonId).toBe('person-A');});
 it('does not infer the unique active exact-name Person when the lead ID is absent',()=>{expect(project({eventLeadPersonId:undefined}).assignedPersonId).toBeUndefined();expect(evaluate({eventLeadPersonId:undefined}).eventLeadPersonId).toBeNull();});
 it('fails closed when an explicit ID no longer exists',()=>{expect(project({eventLeadPersonId:'missing-person'}).assignedPersonId).toBeUndefined();});
 it('corrects existing wrong B to explicit A without replacing identity, age or evidence',()=>{const existing={...project(),assignedPersonId:'person-B',createdAt:'2026-10-19T10:00:00Z',evidenceIds:['retained-evidence']},next=project({},existing);expect(next).toMatchObject({id:existing.id,key:existing.key,createdAt:existing.createdAt,assignedPersonId:'person-A'});expect(next.evidenceIds).toContain('retained-evidence');});
 it('clears an existing unsafe B assignment when no explicit lead exists',()=>{const existing={...project(),assignedPersonId:'person-B'};expect(project({eventLeadPersonId:undefined},existing)).toMatchObject({id:existing.id,key:existing.key,assignedPersonId:undefined});});
 it('clears an unsafe assignment when its explicit Person is missing',()=>{expect(project({eventLeadPersonId:'deleted'},project()).assignedPersonId).toBeUndefined();});
 it('reconciles explicit A to C on the same Requirement and keeps historical evidence',()=>{const first=project(),next=project({eventLeadPersonId:'person-C'},first);expect(next).toMatchObject({id:first.id,key:first.key,createdAt:first.createdAt,assignedPersonId:'person-C'});expect(next.evidenceIds).toEqual([...first.evidenceIds,evaluate({eventLeadPersonId:'person-C'}).fingerprint]);});
 it('changes the fingerprint for a real lead change while unchanged refresh remains stable',()=>{expect(evaluate().fingerprint).not.toBe(evaluate({eventLeadPersonId:'person-C'}).fingerprint);expect(evaluate().fingerprint).toBe(evaluate({},new Date('2026-10-20T12:30:00Z')).fingerprint);});
 it('only an explicit source lead change makes same-name/code B the source owner',()=>{const first=project(),unchanged=project({},first),changed=project({eventLeadPersonId:'person-B'},unchanged);expect(unchanged.assignedPersonId).toBe('person-A');expect(changed).toMatchObject({id:first.id,key:first.key,createdAt:first.createdAt,assignedPersonId:'person-B'});});
});

describe('source reconciliation preserves separate governed lifecycle',()=>{
 it.each([false,true])('preserves pending/accepted transfer, clocks, controls and evidence (accepted=%s)',accepted=>{
  const first={...project(),assignedPersonId:'person-B',evidenceIds:['historical-evidence'],createdAt:'2026-10-19T10:00:00Z'},lifecycle=control(first.id,accepted),snapshot=structuredClone(lifecycle),source=project({},first),effective=applyRequirementLifecycle(source,lifecycle),clocks=requirementClockSummary(source,lifecycle);
  expect(source.assignedPersonId).toBe('person-A');expect(effective.assignedPersonId).toBe(accepted?'person-B':'person-A');
  expect(effective).toMatchObject({id:first.id,key:first.key,createdAt:first.createdAt,status:'BLOCKED',deadline:lifecycle.deadlineOverride!.deadline});expect(effective.evidenceIds).toContain('historical-evidence');
  expect(clocks).toMatchObject({createdAt:first.createdAt,firstAcknowledgedAt:lifecycle.firstAcknowledgedAt,firstActionAt:lifecycle.firstActionAt});expect(lifecycle).toEqual(snapshot);
 });
 it('keeps outgoing effective A during a pending transfer even if the explicit Event lead changes to C',()=>{const first=project(),lifecycle=control(first.id),next=project({eventLeadPersonId:'person-C'},first);expect(next.assignedPersonId).toBe('person-C');expect(applyRequirementLifecycle(next,lifecycle).assignedPersonId).toBe('person-A');});
 it('keeps accepted effective B even if the source lead is cleared',()=>{const first=project(),lifecycle=control(first.id,true),next=project({eventLeadPersonId:undefined},first);expect(next.assignedPersonId).toBeUndefined();expect(applyRequirementLifecycle(next,lifecycle).assignedPersonId).toBe('person-B');});
});

const isolateProvider=()=>{
 vi.stubEnv('SUPABASE_URL','https://managed.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_only');
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL|Request,init?:RequestInit)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
  if(url.origin!=='https://managed.synthetic.invalid')throw new Error('Unexpected provider host');
  const rows=url.pathname.endsWith('houseos_sense_devices')?[{id:'device',client_id:'houseos-event-execution-readiness'}]:url.pathname.endsWith('houseos_signals')?[{id:'signal',signal_key:'event-readiness:retained-event-A',subject_id:'retained-event-A',metrics_json:{}}]:[];
  return Response.json(init?.method==='PATCH'?[]:rows);
 }));
};
describe('plan and persistence reconciliation',()=>{
 it.each(['person-B',undefined])('plans an update when only existing assignment %s differs',async assignedPersonId=>{isolateProvider();store.requirement={...project(),assignedPersonId};const before=structuredClone(store.requirement),result=await planEventReadinessThreeS(now);expect(result.proposed.governedRequirements).toEqual({create:0,update:1});expect(store.requirement).toEqual(before);expect(store.writes).toBe(0);expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);});
 it('plans owner-only clearing without a changed status, observation, priority or evidence',async()=>{isolateProvider();store.events=[event({eventLeadPersonId:undefined})];store.requirement={...project({eventLeadPersonId:undefined}),assignedPersonId:'person-B'};expect((await planEventReadinessThreeS(now)).proposed.governedRequirements).toEqual({create:0,update:1});});
 it('reports no Requirement update for an unchanged canonical source owner',async()=>{isolateProvider();store.requirement=project();expect((await planEventReadinessThreeS(now)).proposed.governedRequirements).toEqual({create:0,update:0});});
 it('persists correction through repeated state re-fetch while effective accepted owner remains B',async()=>{
  isolateProvider();vi.useFakeTimers();vi.setSystemTime(now);
  const first={...project(),assignedPersonId:'person-B',evidenceIds:['retained-evidence'],createdAt:'2026-10-19T10:00:00Z'},lifecycle=control(first.id,true),before=structuredClone(lifecycle);store.requirement=first;
  expect((await applyEventReadinessThreeS()).writes.requirements).toBe(1);expect(store.requirement).toMatchObject({id:first.id,key:first.key,createdAt:first.createdAt,assignedPersonId:'person-A'});
  expect((await applyEventReadinessThreeS()).writes.requirements).toBe(0);expect(store.writes).toBe(1);expect(store.requirement!.evidenceIds).toContain('retained-evidence');expect(applyRequirementLifecycle(store.requirement!,lifecycle).assignedPersonId).toBe('person-B');expect(lifecycle).toEqual(before);
 });
});
