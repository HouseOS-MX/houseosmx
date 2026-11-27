import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import type {EventDebrief,EventPlan,RosterPerson,ToolsState} from '@/domain/tools';
import type {StoredUser} from '@/server/house-store';

const cookie=vi.hoisted(()=>({token:'',interleave:null as null|((store:typeof import('@/server/house-store'))=>Promise<void>)}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:cookie.token})})}));
vi.mock('@/server/house-store',async()=>{
 const actual=await vi.importActual<typeof import('@/server/house-store')>('@/server/house-store');
 return{...actual,saveSharedDocument:async(...args:Parameters<typeof actual.saveSharedDocument>)=>{
  if(args[0]==='tools'&&cookie.interleave){const interleave=cookie.interleave;cookie.interleave=null;await interleave(actual);return{ok:false as const,current:await actual.getSharedDocument('tools')}}
  return actual.saveSharedDocument(...args);
 }};
});
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:async()=>[]}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:async()=>[]}));
vi.mock('@/server/event-night-bar-revenue',()=>({getEventNightBarRevenue:async()=>({state:'UNKNOWN',serviceDate:null,basis:'NET_FINISHED_ORDER_SALES',explanation:'Isolated test'})}));
import {GET,PATCH} from '@/app/api/events/[id]/command/route';
import {createSession,createUser,getSharedDocument,saveSharedDocument,storageMode,updateUserProfile} from '@/server/house-store';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {ProviderUnavailableError} from '@/server/provider-errors';

const property='8335835769864192',eventId='synthetic-event-c',context={params:Promise.resolve({id:eventId})};
const debrief:EventDebrief={worked:'Welcomed every guest',improve:'Earlier setup',surprised:'Late arrivals',nextChange:'Open earlier',improvementOwner:'Forged client name',improvementOwnerId:'person-lead',standardRevision:'',standardRevisionNeeded:false};
const initialPlan:EventPlan={id:'canonical-plan',eventId,status:'PUBLISHED',intention:'Approved intention',guestPromise:'Approved promise',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'Planning notes',departmentWork:[],successMeasures:[{id:'attendance',name:'Attendance',unit:'guests',metric:'manual',target:40,actual:35,actualVerification:'VERIFIED_MANUAL',actualSource:'Count',actualActor:'Owner',actualRecordedAt:'2026-09-25T23:00:00Z',explanation:'Rain'}],performance:{notes:'Existing Results'}};
let lead:StoredUser,other:StoredUser,owner:StoredUser,manager:StoredUser,people:RosterPerson[],before:ToolsState;
const doc=async()=>{const result=await getSharedDocument('tools');if(!result)throw Error('Fixture missing');return{...result,state:result.state as ToolsState}};
const read=()=>GET(new Request('https://synthetic.invalid/api/events/'+eventId+'/command'),context);
const patch=(expectedPlan:EventPlan,input:unknown=debrief,id=eventId)=>PATCH(new Request('https://synthetic.invalid/api/events/'+id+'/command',{method:'PATCH',body:JSON.stringify({debrief:input,expectedPlan})}),{params:Promise.resolve({id})});
async function signIn(user:StoredUser){cookie.token=(await createSession(user.id)).token}
async function replaceTools(state:ToolsState){const current=await doc();const saved=await saveSharedDocument('tools',state,current.revision,'Fixture');expect(saved.ok).toBe(true)}

beforeAll(async()=>{
 vi.stubEnv('SUPABASE_URL','');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');vi.stubEnv('SUPABASE_SECRET_KEY','');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');
 vi.stubEnv('VERCEL','');vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');
 vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'houseos-event-c-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 expect(storageMode()).toBe('sqlite');
 lead=await createUser('Synthetic C Lead','Volunteer','2468','21');other=await createUser('Synthetic C Other','Volunteer','1357','22');owner=await createUser('Synthetic C Owner','Owner','8642','01');manager=await createUser('Synthetic C Manager','General Manager','7531','02');
 people=[{id:'person-lead',name:'Synthetic C Lead',authUserId:lead.id,userCode:lead.userCode,active:true,primaryFunction:'Activities',functions:['Activities'],phone:''}];
 const state:ToolsState={scheduleStatus:'DRAFT',scheduleAssignments:[],people,calendarEvents:[{id:eventId,title:'Synthetic C event',type:'EVENT',owner:people[0].name,eventLeadPersonId:people[0].id,status:'PUBLISHED',date:'2026-09-25',start:'20:00',end:'22:00',location:'Isolated test',guestFacing:true}],eventPlans:[initialPlan,{...initialPlan,id:'other-plan',eventId:'other-event'}],activityRecurrenceSeries:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
 expect((await saveSharedDocument('tools',state,0,'Fixture')).ok).toBe(true);before=structuredClone((await doc()).state);
});
beforeEach(async()=>{cookie.interleave=null;await replaceTools(structuredClone(before));await signIn(lead)});
afterAll(()=>{const db=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};db.__houseOsDb?.close();delete db.__houseOsDb;vi.unstubAllEnvs()});

describe('C authenticated assigned-lead canonical persistence',()=>{
 it('reads the event and debrief controls without Events, Operations or Tools role grants',async()=>{const response=await read();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({canEditDebrief:true,plan:{id:initialPlan.id},debriefPeople:[{id:'person-lead',name:people[0].name}]});expect(JSON.stringify(await (await read()).json())).not.toContain(lead.id)});
 it('writes and reads back the same canonical Event Plan through a fresh session',async()=>{
  const original=await doc(),response=await patch(original.state.eventPlans[0]);expect(response.status).toBe(200);
  const result=await response.json(),stored=await doc();expect(stored.revision).toBe(original.revision+1);
  const {humanAttribution:debriefActor,...savedDebrief}=result.plan.debrief;expect(savedDebrief).toEqual({...debrief,improvementOwner:people[0].name});expect(debriefActor.created).toMatchObject({actorUserId:lead.id,actorPersonId:'person-lead',actorName:lead.displayName,actorUserCode:'21'});expect(stored.state.eventPlans[0]).toEqual(result.plan);
  expect(stored.state.eventPlans[0].closeoutCompletedAt).toBeTruthy();
  expect({...stored.state.eventPlans[0],humanAttribution:undefined,debrief:undefined,closeoutCompletedAt:undefined}).toEqual({...original.state.eventPlans[0],humanAttribution:undefined,debrief:undefined,closeoutCompletedAt:undefined});
  expect({...stored.state,humanAttribution:undefined,eventPlans:original.state.eventPlans}).toEqual({...original.state,humanAttribution:undefined});
  await signIn(lead);expect(await (await read()).json()).toMatchObject({plan:result.plan});
  const audit=await getSharedDocument('audit-ledger');expect(JSON.stringify(audit?.state)).toContain('UPDATE_EVENT_DEBRIEF');
 });
 it('denies an unassigned equivalent user with no canonical mutation',async()=>{await signIn(other);const current=await doc();expect((await read()).status).toBe(403);expect((await patch(current.state.eventPlans[0])).status).toBe(403);expect(await doc()).toEqual(current)});
 it('does not grant another event or create a missing debrief store',async()=>{const current=await doc();expect((await patch(current.state.eventPlans[0],debrief,'missing-event')).status).toBe(404);expect(await doc()).toEqual(current)});
 it.each(['owner','manager'])('preserves the existing %s save and read path',async role=>{await signIn(role==='owner'?owner:manager);const current=await doc();expect((await patch(current.state.eventPlans[0])).status).toBe(200);expect(await (await read()).json()).toMatchObject({canEditDebrief:true,plan:{debrief:{worked:debrief.worked}}})});
 it('retains the original closeout completion timestamp',async()=>{const current=await doc();current.state.eventPlans[0].closeoutCompletedAt='2026-09-26T05:00:00Z';await replaceTools(current.state);expect((await patch((await doc()).state.eventPlans[0])).status).toBe(200);expect((await doc()).state.eventPlans[0].closeoutCompletedAt).toBe('2026-09-26T05:00:00Z')});
 it('keeps the published Activity and its Standard pins intact',async()=>{const current=await doc();current.state.calendarEvents[0].type='ACTIVITY';current.state.eventPlans[0].activityStandardId='pinned-standard';current.state.eventPlans[0].activityStandardVersion=3;await replaceTools(current.state);const plan=(await doc()).state.eventPlans[0];expect((await patch(plan,{...debrief,standardRevisionNeeded:true,standardRevision:'Review welcome'})).status).toBe(200);expect((await doc()).state.eventPlans[0]).toMatchObject({activityStandardId:'pinned-standard',activityStandardVersion:3,debrief:{standardRevisionNeeded:true}})});
 it('denies spoofed owner reassignment and result/planning fields in the payload',async()=>{const current=await doc();for(const input of [{debrief,expectedPlan:current.state.eventPlans[0],owner:people[0].name},{debrief,expectedPlan:current.state.eventPlans[0],performance:{notes:'Spoofed Results'}},{debrief:{...debrief,role:'Event Lead'},expectedPlan:current.state.eventPlans[0]}]){const response=await PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify(input)}),context);expect(response.status).toBe(400)}expect(await doc()).toEqual(current)});
 it('requires an authenticated active session',async()=>{cookie.token='';expect((await read()).status).toBe(401);expect((await patch((await doc()).state.eventPlans[0])).status).toBe(401);await signIn(other);await updateUserProfile(other.id,{active:false});expect((await patch((await doc()).state.eventPlans[0])).status).toBe(401);await updateUserProfile(other.id,{active:true})});
 it('honors explicit property denial even for the assigned lead',async()=>{await setUserAccessAssignment(lead.id,{permissions:'ROLE_DEFAULT',properties:[]},owner.displayName);expect((await read()).status).toBe(403);expect((await patch((await doc()).state.eventPlans[0])).status).toBe(403);await setUserAccessAssignment(lead.id,{permissions:'ROLE_DEFAULT',properties:[property]},owner.displayName)});
 it('rejects a changed event plan instead of overwriting newer results',async()=>{const original=await doc();const changed=structuredClone(original.state);changed.eventPlans[0].performance={notes:'New Results elsewhere'};await replaceTools(changed);const current=await doc();expect((await patch(original.state.eventPlans[0])).status).toBe(409);expect(await doc()).toEqual(current)});
 it('checks current assignment rather than a stale page grant',async()=>{const original=await doc();const changed=structuredClone(original.state);changed.calendarEvents[0].owner='Someone else';changed.calendarEvents[0].eventLeadPersonId=undefined;await replaceTools(changed);const current=await doc();expect((await patch(original.state.eventPlans[0])).status).toBe(403);expect(await doc()).toEqual(current)});
 it('rejects ambiguous event-to-plan relations',async()=>{const current=await doc();current.state.eventPlans.push({...current.state.eventPlans[0],id:'duplicate-plan'});await replaceTools(current.state);expect((await patch(initialPlan)).status).toBe(404)});
 it('does not authorize general Tools or Results writes from the lead assignment',async()=>{const current=await doc(),profile=(await resolvedAccessProfileForUser(lead))!;expect(sharedToolsDenial(current.state,{...current.state,eventPlans:current.state.eventPlans.map(p=>({...p,performance:{notes:'Unauthorized'}}))},profile,lead)).toContain('EVENT_EDIT')});
 it('retries a document conflict without losing another department’s newer state',async()=>{const current=await doc();cookie.interleave=async store=>{const latest=(await store.getSharedDocument('tools'))!;await store.saveSharedDocument('tools',{...latest.state as ToolsState,exportHistory:[{id:'other-export',report:'Other department',range:'Today',format:'CSV',generatedAt:'2026-10-02T23:00:00Z'}]},latest.revision,'Other department')};expect((await patch(current.state.eventPlans[0])).status).toBe(200);expect((await doc()).state.exportHistory[0].id).toBe('other-export')});
 it.each(['assignment','results'])('rechecks %s after a concurrent document conflict',async change=>{const current=await doc();cookie.interleave=async store=>{const latest=(await store.getSharedDocument('tools'))!,state=latest.state as ToolsState;if(change==='assignment'){state.calendarEvents[0].owner='Another lead';state.calendarEvents[0].eventLeadPersonId=undefined;}else state.eventPlans[0].performance={notes:'New Results'};await store.saveSharedDocument('tools',state,latest.revision,'Other operator')};expect((await patch(current.state.eventPlans[0])).status).toBe(change==='assignment'?403:409);expect((await doc()).state.eventPlans[0].debrief).toBeUndefined()});
 it('reports a failed canonical write without a success or mutation',async()=>{const current=await doc();cookie.interleave=async()=>{throw new ProviderUnavailableError({code:'SUPABASE_TIMEOUT',message:'Fixture storage unavailable',requestId:'fixture',durationMs:8000})};expect((await patch(current.state.eventPlans[0])).status).toBe(503);expect(await doc()).toEqual(current)});
});

describe('optional Notes on the existing authorized brief command',()=>{
 it.each(['','Synthetic Notes — arrival details\nSecond line & <plain text>.'])('saves optional Notes %j through the existing authorized command and a fresh session',async notes=>{
  const original=await doc(),response=await patch(original.state.eventPlans[0],{...debrief,notes});expect(response.status).toBe(200);
  const result=await response.json(),stored=await doc();expect(result.plan.debrief.notes).toBe(notes);expect(stored.state.eventPlans[0]).toEqual(result.plan);
  expect(stored.state.eventPlans[1]).toEqual(original.state.eventPlans[1]);expect(stored.state.calendarEvents).toEqual(original.state.calendarEvents);
  await signIn(lead);expect((await (await read()).json()).plan.debrief.notes).toBe(notes);
 });
 it.each([null,3,{},[]])('rejects non-text Notes %j without a canonical mutation',async notes=>{const current=await doc();expect((await patch(current.state.eventPlans[0],{...debrief,notes})).status).toBe(400);expect(await doc()).toEqual(current)});
 it('does not grant Notes writes to an unassigned reader',async()=>{await signIn(other);const current=await doc();expect((await patch(current.state.eventPlans[0],{...debrief,notes:'Synthetic denied Notes'})).status).toBe(403);expect(await doc()).toEqual(current)});
});
