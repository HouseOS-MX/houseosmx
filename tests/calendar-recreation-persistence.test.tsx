import React from 'react';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterAll,afterEach,beforeAll,beforeEach,describe,it,expect,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {ToolsState} from '@/domain/tools';
import {sourceState,recreatedStandard} from './fixtures/event-to-activity';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
const mocks=vi.hoisted(()=>({token:'',user:{id:'',displayName:'',userCode:''},profile:null as AccessProfile|null,state:null as ToolsState|null,commit:vi.fn(),statuses:[] as number[]}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:mocks.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile,user:mocks.user})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:()=>({state:mocks.state,sync:{status:'SYNCED',revision:1,pendingOffline:false},commit:mocks.commit})}));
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
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',()=>{throw Error('Isolation sentinel: network forbidden');});
 const current=await getSharedDocument('tools');expect(seed('tools',sourceState(),current?.revision??0,'Local fixture').ok).toBe(true);
 mocks.user=editor;mocks.token=(await createSession(editor.id)).token;mocks.profile={id:editor.id,label:'Editor',mode:'USER',permissions:'ALL',properties:[property]};mocks.state=(await read()).state;mocks.statuses=[];
 mocks.commit.mockReset().mockImplementation(async(update:(s:ToolsState)=>ToolsState)=>{const before=await read(),r=await put(update(before.state),before.revision);mocks.statuses.push(r.status);const body=await r.json();if(!r.ok)throw Error(body.error);mocks.state=body.state;return body.state;});
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals();});
afterAll(()=>{const runtime=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};runtime.__houseOsDb?.close();delete runtime.__houseOsDb;vi.unstubAllEnvs();});
describe('Recreation canonical save, independent actor attribution and retrieval',()=>{
 it.each([['EVENT','ACTIVITY'],['ACTIVITY','EVENT'],['SPECIAL_DATE','ACTIVITY'],['SPECIAL_DATE','EVENT']] as const)('%s → %s commits one draft and survives independent fresh retrieval',async(from,to)=>{
  const initial=sourceState();initial.calendarEvents[0].type=from;
  const std=recreatedStandard(sourceState(),'PUBLISHED');std.activityDefinition=planningDefinitionFromBrief(initial,initial.calendarEvents[0].id);initial.standards=[std];
  const d=await read();expect(seed('tools',initial,d.revision,'Local fixture').ok).toBe(true);const before=await read();mocks.state=before.state;
  await act(async()=>{renderer=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>);});
  const input={sourceId:initial.calendarEvents[0].id,targetType:to,date:'2099-10-23',title:'Isolated recreated party',start:'18:00',end:'23:00',location:'Rooftop',owner:'Activities',createdId:'new-local-'+from+'-'+to,standardId:std.id};
  let id='';await act(async()=>{id=await api.recreateCalendarBrief(input,{event:before.state.calendarEvents[0],plan:before.state.eventPlans[0]});});
  expect(mocks.statuses).toEqual([200]);expect(mocks.commit.mock.calls[0][1]).toEqual({optimistic:false});
  const saved=await read();expect(saved.state.calendarEvents[0]).toEqual(before.state.calendarEvents[0]);expect(saved.state.eventPlans[0]).toEqual(before.state.eventPlans[0]);expect(saved.state.standards).toEqual(before.state.standards);
  expect(saved.state.calendarEvents).toHaveLength(2);const plan=saved.state.eventPlans.find(p=>p.eventId===id)!;expect(plan.status).toBe('DRAFT');expect(plan.humanAttribution?.created?.actorUserId).toBe(editor.id);
  expect(plan.departmentWork![0].status).toBe('OPEN');expect(plan.departmentWork![0].observation).toBeUndefined();expect(plan.performance?.participants).toBeUndefined();
  mocks.token=(await createSession(reader.id)).token;const fresh=await GET(new Request('http://isolated.invalid/api/shared/tools'),context);expect(fresh.status).toBe(200);expect((await fresh.json()).state.eventPlans.find((p:{eventId:string})=>p.eventId===id)).toEqual(plan);
  // A retry with a fresh id cannot create a duplicate dated occurrence.
  await expect(api.recreateCalendarBrief({...input,createdId:'another'},{event:before.state.calendarEvents[0],plan:before.state.eventPlans[0]})).rejects.toThrow(/already has/);
  expect((await read()).state.calendarEvents).toHaveLength(2);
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
