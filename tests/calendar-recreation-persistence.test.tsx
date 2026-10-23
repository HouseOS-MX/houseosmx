import React from 'react';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterAll,afterEach,beforeAll,beforeEach,describe,it,expect,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {EventPlan,ToolsState} from '@/domain/tools';
import {sourceState,recreatedStandard} from './fixtures/event-to-activity';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {adoptionDates,adoptionInput,adoptionState} from './fixtures/calendar-adoption';
const mocks=vi.hoisted(()=>({token:'',user:{id:'',displayName:'',userCode:''},profile:null as AccessProfile|null,state:null as ToolsState|null,commit:vi.fn(),accept:vi.fn(),statuses:[] as number[]}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:mocks.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile,user:mocks.user})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:()=>({state:mocks.state,sync:{status:'SYNCED',revision:1,pendingOffline:false},commit:mocks.commit,acceptCanonical:mocks.accept})}));
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
import {GET,PUT} from '@/app/api/shared/[scope]/route';
import {createSession,createUser,getSharedDocument,storageMode} from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
const property='8335835769864192',context={params:Promise.resolve({scope:'tools'})};
let editor:Awaited<ReturnType<typeof createUser>>,reader:typeof editor,renderer:ReactTestRenderer|undefined,api:ReturnType<typeof useToolsRuntime>;
function Probe(){api=useToolsRuntime();return null;}
const read=async()=>{const d=await getSharedDocument('tools');return{...d!,state:d!.state as ToolsState};};
const put=(state:ToolsState,revision:number)=>PUT(new Request('http://isolated.invalid/api/shared/tools',{method:'PUT',body:JSON.stringify({state,expectedRevision:revision})}),context);
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'houseos-recreation-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);expect(storageMode()).toBe('sqlite');
 editor=await createUser('Synthetic recreation editor','General Manager','2468','81');reader=await createUser('Synthetic independent reader','Owner','1357','82');
 await setUserAccessAssignment(editor.id,{permissions:'ALL',properties:[property]},'Local fixture');
});
beforeEach(async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{if(url==='/api/shared/tools'&&(!init?.method||init.method==='GET'))return GET(new Request('http://isolated.invalid/api/shared/tools'),context);throw Error('Isolation sentinel: network forbidden');});
 const current=await getSharedDocument('tools');expect(seed('tools',sourceState(),current?.revision??0,'Local fixture').ok).toBe(true);
 mocks.user=editor;mocks.token=(await createSession(editor.id)).token;mocks.profile={id:editor.id,label:'Editor',mode:'USER',permissions:'ALL',properties:[property]};mocks.state=(await read()).state;mocks.statuses=[];
 mocks.commit.mockReset().mockImplementation(async(update:(s:ToolsState)=>ToolsState)=>{const before=await read(),r=await put(update(before.state),before.revision);mocks.statuses.push(r.status);const body=await r.json();if(!r.ok)throw Error(body.error);mocks.state=body.state;return body.state;});
 mocks.accept.mockReset().mockImplementation(envelope=>{mocks.state=envelope.state});
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals();});
afterAll(()=>{const runtime=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};runtime.__houseOsDb?.close();delete runtime.__houseOsDb;vi.unstubAllEnvs();});
describe('Recreation canonical save, independent actor attribution and retrieval',()=>{
 it('prepares an existing published Event after start and returns canonical attribution for review and publication',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-22T23:55:00Z'));
  try{
   const initial=sourceState(),event={...initial.calendarEvents[0],id:'synthetic-late-event',type:'EVENT' as const,date:'2026-10-22',start:'16:30',end:'22:30',status:'PUBLISHED' as const};initial.calendarEvents.push(event);
   const doc=await read();expect(seed('tools',initial,doc.revision,'Local fixture').ok).toBe(true);mocks.state=initial;const before=await read();
   await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>)});
   const draft={...initial.eventPlans[0],id:'plan-'+event.id,eventId:event.id,status:'DRAFT' as const,successMeasures:[],performance:{},departmentWork:[{id:'late-action',department:'Activities' as const,task:'Synthetic legitimate remaining work',owner:'Synthetic responsible operator',status:'OPEN' as const}]};
   const first=await api.saveEventPlanConfirmed(draft,undefined);expect(first).toEqual((await read()).state.eventPlans.find(p=>p.eventId===event.id));expect(first.humanAttribution?.created?.actorUserId).toBe(editor.id);
   const reviewed=await api.saveEventPlanConfirmed({...first,status:'IN_REVIEW'},first);const published=await api.saveEventPlanConfirmed({...reviewed,status:'PUBLISHED'},reviewed,true);
   expect(published.status).toBe('PUBLISHED');expect(published.departmentWork![0].status).toBe('OPEN');
   mocks.token=(await createSession(reader.id)).token;const fresh=await GET(new Request('http://isolated.invalid/'),context);expect((await fresh.json()).state.eventPlans.find((p:EventPlan)=>p.eventId===event.id)).toEqual(published);
   const after=await read();expect(after.state.eventPlans[0]).toEqual(before.state.eventPlans[0]);for(const key of ['standards','activityRecurrenceSeries','scheduleAssignments','people'] as const)expect(after.state[key]).toEqual(before.state[key]);
  }finally{vi.useRealTimers()}
 });
 it.each([['EVENT','ACTIVITY'],['ACTIVITY','EVENT'],['SPECIAL_DATE','ACTIVITY'],['SPECIAL_DATE','EVENT']] as const)('%s → %s commits one draft and survives independent fresh retrieval',async(from,to)=>{
  const initial=sourceState();initial.calendarEvents[0].type=from;
  const std=recreatedStandard(sourceState(),'PUBLISHED');std.activityDefinition=planningDefinitionFromBrief(initial,initial.calendarEvents[0].id);initial.standards=[std];
  const d=await read();expect(seed('tools',initial,d.revision,'Local fixture').ok).toBe(true);const before=await read();mocks.state=before.state;
  await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>);});
  const input={sourceId:initial.calendarEvents[0].id,targetType:to,date:'2099-10-23',title:'Isolated recreated party',start:'18:00',end:'23:00',location:'Rooftop',owner:'Activities',planningReviewed:true,createdId:'new-local-'+from+'-'+to,standardId:std.id};
  let id='';await act(async()=>{id=(await api.recreateCalendarBrief(input,{event:before.state.calendarEvents[0],plan:before.state.eventPlans[0]})).eventId;});
  expect(mocks.statuses).toEqual([200]);expect(mocks.commit.mock.calls[0][1]).toEqual({optimistic:false});
  const saved=await read();expect(saved.state.calendarEvents[0]).toEqual(before.state.calendarEvents[0]);expect(saved.state.eventPlans[0]).toEqual(before.state.eventPlans[0]);expect(saved.state.standards).toEqual(before.state.standards);
  expect(saved.state.calendarEvents).toHaveLength(2);const plan=saved.state.eventPlans.find(p=>p.eventId===id)!;expect(plan.status).toBe('DRAFT');expect(plan.humanAttribution?.created?.actorUserId).toBe(editor.id);
  expect(plan.departmentWork![0].status).toBe('OPEN');expect(plan.departmentWork![0].observation).toBeUndefined();expect(plan.performance?.participants).toBeUndefined();
  mocks.token=(await createSession(reader.id)).token;const fresh=await GET(new Request('http://isolated.invalid/api/shared/tools'),context);expect(fresh.status).toBe(200);expect((await fresh.json()).state.eventPlans.find((p:{eventId:string})=>p.eventId===id)).toEqual(plan);
  // A retry with a fresh id cannot create a duplicate dated occurrence.
  await expect(api.recreateCalendarBrief({...input,createdId:'another'},{event:before.state.calendarEvents[0],plan:before.state.eventPlans[0]})).rejects.toThrow(/intended occurrence/);
  expect((await read()).state.calendarEvents).toHaveLength(2);
 });
 it.each(adoptionDates)('%s published Event %s receives one draft via the actual Tools save and second-user GET',async(_date,targetId)=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-22T18:00:00Z'));
  try{
   const initial=adoptionState(),d=await read();expect(seed('tools',initial,d.revision,'Local fixture').ok).toBe(true);const before=await read();mocks.state=before.state;
   const target=initial.calendarEvents.find(e=>e.id===targetId)!,input=adoptionInput(target);
   await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>);});
   await act(async()=>{expect(await api.recreateCalendarBrief(input,{event:initial.calendarEvents[0],plan:initial.eventPlans[0],target})).toEqual({eventId:targetId,recovered:false});});
   expect(mocks.statuses).toEqual([200]);const saved=await read();expect(saved.state.calendarEvents).toEqual(before.state.calendarEvents);
   for(const key of ['activityRecurrenceSeries','standards','scheduleAssignments','marketingItems'] as const)expect(saved.state[key]).toEqual(before.state[key]);
   expect(saved.state.eventPlans[0]).toEqual(before.state.eventPlans[0]);expect(saved.state.eventPlans[1].departmentWork).toHaveLength(19);expect(saved.state.eventPlans[1].status).toBe('DRAFT');
   mocks.token=(await createSession(reader.id)).token;const response=await GET(new Request('http://isolated.invalid/api/shared/tools'),context);expect(response.status).toBe(200);expect((await response.json()).state.eventPlans[1]).toEqual(saved.state.eventPlans[1]);
  }finally{vi.useRealTimers()}
 });
 it.each(['new','adopt'] as const)('recovers a committed %s draft after the response is lost, including later edits, without another write',async(mode)=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-22T18:00:00Z'));
  try{
   const initial=adoptionState(),d=await read();expect(seed('tools',initial,d.revision,'Local fixture').ok).toBe(true);const before=await read();mocks.state=before.state;
   const target=initial.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input=mode==='adopt'?adoptionInput(target):{...adoptionInput(target),targetId:undefined,createdId:'lost-response-new',date:'2099-12-01',title:'Independent new workshop',reviewedConflictIds:[]};
   const source={event:initial.calendarEvents[0],plan:initial.eventPlans[0],target:mode==='adopt'?target:undefined};
   const write=mocks.commit.getMockImplementation()!;
   mocks.commit.mockImplementationOnce(async(update:any)=>{await write(update);const saved=await read();saved.state.eventPlans[1].notes='Independent edit after commit';expect(seed('tools',saved.state,saved.revision,'Another local operator').ok).toBe(true);throw new TypeError('Save response lost');});
   await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>);});
   let recovered:any;await act(async()=>{recovered=await api.recreateCalendarBrief(input,source);});expect(recovered).toEqual({eventId:input.targetId||input.createdId,recovered:true});expect(mocks.statuses).toEqual([200]);
   const after=await read();expect(after.state.eventPlans[1].notes).toBe('Independent edit after commit');expect(mocks.accept).toHaveBeenCalled();
   await act(async()=>{expect(await api.recreateCalendarBrief(input,source)).toEqual(recovered);});expect(await read()).toEqual(after);expect(mocks.statuses).toEqual([200]);
  }finally{vi.useRealTimers()}
 });
 it('keeps an uncertain result recoverable when the first canonical read is unavailable',async()=>{
  const initial=sourceState();initial.calendarEvents[0].type='SPECIAL_DATE';const d=await read();expect(seed('tools',initial,d.revision,'Local fixture').ok).toBe(true);mocks.state=initial;
  const input={sourceId:initial.calendarEvents[0].id,targetType:'EVENT' as const,date:'2099-12-01',title:'Recoverable draft',start:'18:00',end:'23:00',location:'Roof',owner:'Management',createdId:'recover-later',planningReviewed:true};
  const write=mocks.commit.getMockImplementation()!,fetchRead=globalThis.fetch;
  mocks.commit.mockImplementationOnce(async(update:any)=>{await write(update);vi.stubGlobal('fetch',async()=>new Response('Unavailable',{status:503}));throw Error('Response lost');});
  await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>);});
  await expect(api.recreateCalendarBrief(input,{event:initial.calendarEvents[0],plan:initial.eventPlans[0]})).rejects.toThrow(/Save is unconfirmed/);
  vi.stubGlobal('fetch',fetchRead);await act(async()=>{expect(await api.recoverRecreatedBrief(input)).toBe(input.createdId);});expect(mocks.statuses).toEqual([200]);expect((await read()).state.eventPlans).toHaveLength(2);
 });
 it('rejects a stale published destination snapshot without writing',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-22T18:00:00Z'));
  try{
   const initial=adoptionState(),current=await read();expect(seed('tools',initial,current.revision,'Local fixture').ok).toBe(true);mocks.state=initial;
   const target=initial.calendarEvents.find(e=>e.id===adoptionDates[1][1])!,input=adoptionInput(target),changed=structuredClone(initial);changed.calendarEvents.find(e=>e.id===target.id)!.location='Changed by another authorized operator';
   const before=await read();expect(seed('tools',changed,before.revision,'Local change').ok).toBe(true);const canonical=await read();
   await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>);});
   await expect(api.recreateCalendarBrief(input,{event:initial.calendarEvents[0],plan:initial.eventPlans[0],target})).rejects.toThrow(/Destination changed/);expect(mocks.statuses).toEqual([]);expect(await read()).toEqual(canonical);
  }finally{vi.useRealTimers()}
 });
 it('rejects a stale Tools revision after another writer commits without overwriting that work',async()=>{
  const before=await read(),after=structuredClone(before.state);after.eventPlans[0].notes='Concurrent authorized edit';expect(seed('tools',after,before.revision,'Other local operator').ok).toBe(true);
  const rejected=await put(before.state,before.revision);expect(rejected.status).toBe(409);expect((await read()).state.eventPlans[0].notes).toBe('Concurrent authorized edit');
 });
 it('rejects a stale source snapshot before invoking persistence',async()=>{
  const before=await read();await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>);});
  const changed=structuredClone(before.state);changed.eventPlans[0].notes='New canonical content';expect(seed('tools',changed,before.revision,'Local change').ok).toBe(true);
  await expect(api.recreateCalendarBrief({sourceId:before.state.calendarEvents[0].id,targetType:'ACTIVITY',date:'2099-10-23',title:'Test',start:'18:00',end:'23:00',location:'Roof',owner:'Management',createdId:'new'},{event:before.state.calendarEvents[0],plan:before.state.eventPlans[0]})).rejects.toThrow(/Source brief changed/);
  expect(mocks.statuses).toEqual([]);
 });
 it('existing property authorization rejects another property before any save',async()=>{
  await setUserAccessAssignment(editor.id,{permissions:'ALL',properties:['other-property']},'Local negative fixture');
  const before=await read(),r=await put(before.state,before.revision);expect(r.status).toBe(403);expect(await read()).toEqual(before);
  await setUserAccessAssignment(editor.id,{permissions:'ALL',properties:[property]},'Restore local fixture');
 });
});
