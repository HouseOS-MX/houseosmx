import {startTestDraftSession} from './helpers/staff-draft-session';
import React from 'react';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {ToolsState} from '@/domain/tools';
import {calendarSupportState,calendarSupportStandard} from './fixtures/calendar-draft-support';

const mocks=vi.hoisted(()=>({token:'',user:{id:'',displayName:'',userCode:''},profile:null as AccessProfile|null,state:null as ToolsState|null,commit:vi.fn(),normalize:(value:unknown)=>value as ToolsState,statuses:[] as number[],wait:null as Promise<void>|null}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:mocks.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams('date=2026-10-23'),usePathname:()=>'/tools/calendar'}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile,user:mocks.user})}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/ActivityRecurrencePanel',()=>({ActivityRecurrencePanel:()=>null}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:(_scope:string,_seed:unknown,_key:string,options:{normalize:(value:unknown)=>ToolsState})=>{mocks.normalize=options.normalize;return{state:mocks.state,sync:{status:'SYNCED',revision:1,pendingOffline:false},commit:mocks.commit}}}));
import CalendarTool from '@/app/tools/calendar/page';
import {ToolsRuntimeProvider} from '@/components/ToolsRuntime';
import {GET,PUT} from '@/app/api/shared/[scope]/route';
import {createSession,createUser,getSharedDocument,storageMode} from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';

const context={params:Promise.resolve({scope:'tools'})},property='8335835769864192';
let renderer:ReactTestRenderer|undefined,editor:Awaited<ReturnType<typeof createUser>>,owner:typeof editor;
const read=async()=>{const document=await getSharedDocument('tools');return{...document!,state:document!.state as ToolsState}};
const put=async(state:ToolsState,revision:number)=>PUT(new Request('https://isolated.invalid/api/shared/tools',{method:'PUT',body:JSON.stringify({state,expectedRevision:revision})}),context);
const form=()=>renderer!.root.findByType('form');
const fields=()=>({title:'LOCAL bespoke Event',date:'2026-10-23',start:'19:00',end:'23:00',location:'Local area',owner:'Management',promise:'Synthetic promise',reset:vi.fn()});
const mount=async()=>{await act(async()=>{renderer=create(<ToolsRuntimeProvider><CalendarTool/></ToolsRuntimeProvider>)});};
const type=async(value:string)=>{await act(async()=>renderer!.root.findAllByType('select').find(row=>row.props.value==='ACTIVITY'&&row.findAllByType('option').some(option=>option.children.join('')==='EVENT'))!.props.onChange({target:{value}}));};
const submit=async(target:ReturnType<typeof fields>)=>{await act(async()=>{await form().props.onSubmit({preventDefault:vi.fn(),currentTarget:target})})};
const alerts=()=>renderer!.root.findAllByProps({role:'alert'}).map(row=>row.children.join('')).join(' ');
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'houseos-calendar-support-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);expect(storageMode()).toBe('sqlite');
 editor=await createUser('Synthetic Calendar GM','General Manager','2468','81');owner=await createUser('Synthetic Calendar Owner','Owner','1357','82');
 await setUserAccessAssignment(editor.id,{permissions:'ALL',properties:[property]},'Synthetic local fixture');
});
beforeEach(async()=>{startTestDraftSession();
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:()=>1,clearInterval:vi.fn(),setTimeout:vi.fn()});
 vi.stubGlobal('FormData',class{constructor(private fields:Record<string,unknown>){}get(key:string){return this.fields[key]??null}});
 const current=await getSharedDocument('tools');expect(seed('tools',calendarSupportState(),current?.revision??0,'Synthetic fixture').ok).toBe(true);
 mocks.state=structuredClone((await read()).state);mocks.user=editor;mocks.profile={id:editor.id,label:'General Manager',mode:'USER',properties:[property],permissions:'ALL'};mocks.token=(await createSession(editor.id)).token;mocks.statuses=[];mocks.wait=null;
 mocks.commit.mockReset().mockImplementation(async(update:(state:ToolsState)=>ToolsState)=>{
  if(mocks.wait)await mocks.wait;
  const current=await read(),response=await put(mocks.normalize(update(current.state)),current.revision);mocks.statuses.push(response.status);const body=await response.json();
  if(!response.ok)throw Error(body.error);mocks.state=body.state;return body.state;
 });
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});
afterAll(()=>{const runtime=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};runtime.__houseOsDb?.close();delete runtime.__houseOsDb;vi.unstubAllEnvs()});

describe('Calendar Create Draft through canonical Tools preprocessing and persistence',()=>{
 it.each(['EVENT','ACTIVITY'])('creates %s with retained attributed exclusions and independent Owner readback',async kind=>{
  const before=await read(),target=fields();await mount();if(kind==='EVENT')await type(kind);await submit(target);
  expect(mocks.statuses).toEqual([200]);expect(target.reset).toHaveBeenCalledTimes(1);
  const saved=await read(),created=saved.state.calendarEvents.filter(row=>!before.state.calendarEvents.some(prior=>prior.id===row.id));expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({type:kind,date:'2026-10-23',status:'DRAFT',title:kind==='EVENT'?target.title:calendarSupportStandard.activityDefinition!.title});
  if(kind==='ACTIVITY')expect(created[0]).toMatchObject({activityStandardId:calendarSupportStandard.id,activityStandardVersion:5,promise:calendarSupportStandard.activityDefinition!.guestPromise});
  for(const [key,value] of Object.entries(before.state))if(key!=='calendarEvents')expect(JSON.stringify(saved.state[key as keyof ToolsState])).toBe(JSON.stringify(value));
  expect(saved.state.calendarEvents.filter(row=>before.state.calendarEvents.some(prior=>prior.id===row.id))).toEqual(before.state.calendarEvents);
  mocks.token=(await createSession(owner.id)).token;const fresh=await GET(new Request('https://isolated.invalid/api/shared/tools'),context);expect(fresh.status).toBe(200);expect((await fresh.json()).state.calendarEvents.find((row:{id:string})=>row.id===created[0].id)).toEqual(created[0]);
 });
 it.each(['new','modified'])('rejects a genuinely %s unexplained exclusion without mutation',async change=>{
  const before=await read(),next=structuredClone(before.state),plan=next.eventPlans[1];if(change==='new')plan.departmentWork!.push({...plan.departmentWork![0],id:'local-new-exclusion',task:'New excluded outcome'});else plan.departmentWork![0].task='Actually changed excluded outcome';
  const response=await put(next,before.revision);expect(response.status).toBe(403);expect((await response.json()).error).toBe('Non-execution actions require an explicit exclusion reason.');expect(await read()).toEqual(before);
 });
 it('retains the form and a visible error when the actual shared save rejects creation',async()=>{
  mocks.commit.mockImplementationOnce(async()=>{const before=await read(),next=structuredClone(before.state);next.eventPlans[1].departmentWork![0].task='Changed exclusion without reason';const response=await put(next,before.revision);mocks.statuses.push(response.status);throw Error((await response.json()).error)});
  const before=await read(),target=fields();await mount();await type('EVENT');await submit(target);
  expect(mocks.statuses).toEqual([403]);expect(target.reset).not.toHaveBeenCalled();expect(alerts()).toContain('Non-execution actions require an explicit exclusion reason.');expect(await read()).toEqual(before);
 });
 it('clears only after confirmation and blocks duplicate submissions while awaiting persistence',async()=>{
  let release!:()=>void;mocks.wait=new Promise<void>(resolve=>{release=resolve});await mount();await type('EVENT');const target=fields();let pending!:Promise<void>;
  await act(async()=>{pending=form().props.onSubmit({preventDefault:vi.fn(),currentTarget:target});});
  expect(target.reset).not.toHaveBeenCalled();expect(renderer!.root.findByType('fieldset').props.disabled).toBe(true);
  await act(async()=>{await form().props.onSubmit({preventDefault:vi.fn(),currentTarget:target})});expect(mocks.commit).toHaveBeenCalledTimes(1);
  await act(async()=>{release();await pending});expect(target.reset).toHaveBeenCalledTimes(1);expect(mocks.statuses).toEqual([200]);expect(renderer!.root.findByProps({role:'status'}).children.join('')).toContain('Draft saved');
  expect((await read()).state.calendarEvents.filter(row=>row.title===target.title)).toHaveLength(1);
 });
 it('allows correction and one retry after a save failure without a premature reset',async()=>{
  mocks.commit.mockRejectedValueOnce(Error('Synthetic connectivity failure'));await mount();await type('EVENT');const target=fields();await submit(target);expect(target.reset).not.toHaveBeenCalled();expect(alerts()).toContain('Synthetic connectivity failure');
  await submit(target);expect(target.reset).toHaveBeenCalledTimes(1);expect(alerts()).toBe('');expect(mocks.statuses).toEqual([200]);
 });
});
