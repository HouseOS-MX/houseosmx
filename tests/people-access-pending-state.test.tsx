import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const fixture=vi.hoisted(()=>({reload:vi.fn(),state:{people:[{id:'person-existing',name:'Synthetic Existing Staff',authUserId:'auth-existing',userCode:'63',active:true,primaryFunction:'Front Desk',functions:['Front Desk'],phone:''}],scheduleAssignments:[],trainingProgress:[],pendingUserCodeReleases:[],recyclableUserCodes:[]}}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name}:any)=><span>{name}</span>}));
vi.mock('@/components/StaffPhotoEditor',()=>({StaffPhotoEditor:()=>null}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:fixture.state,sync:{status:'SYNCED',revision:1},updatePerson:vi.fn()})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{id:'owner',mode:'ROLE',permissions:'ALL',properties:['8335835769864192']},user:{id:'owner-auth',role:'Owner'}})}));
import PeopleTool from '@/app/tools/people/page';
let tree:ReactTestRenderer,resolveRead:(value:Response)=>void;
const text=()=>JSON.stringify(tree.toJSON());
const buttons=(label:string)=>tree.root.findAllByType('button').filter(n=>n.children.join('')===label);
const existing={user:{id:'auth-existing',userCode:'63',displayName:'Synthetic Existing Staff',role:'Reception',active:true},profile:{id:'reception',mode:'ROLE',permissions:['OPERATIONS_VIEW'],properties:['8335835769864192']},person:null};
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{location:{reload:fixture.reload}});vi.stubGlobal('sessionStorage',{getItem:()=>null,setItem:vi.fn(),removeItem:vi.fn()});vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(resolve=>{resolveRead=resolve;})));});
afterEach(async()=>{if(tree)await act(async()=>tree.unmount());vi.unstubAllGlobals();});
async function mount(){await act(async()=>{tree=create(<PeopleTool/>);});}
async function respond(body:unknown,status=200){await act(async()=>resolveRead(Response.json(body,{status})));}
describe('canonical access is unknown until the directory read completes',()=>{
 it('does not fabricate available 01 or a creation form while the existing login is pending',async()=>{await mount();expect(text()).not.toContain('available code 01');expect(text()).not.toContain('OPTIONAL');expect(text()).not.toContain('NO CURRENT ACCESS CODE');expect(text()).toContain('CHECKING CURRENT ACCESS');expect(tree.root.findAllByProps({type:'password'})).toHaveLength(0);expect(buttons('Enable House OS access')).toHaveLength(0);expect(buttons('Loading access…')[0].props.disabled).toBe(true);expect(vi.mocked(fetch).mock.calls).toHaveLength(1);});
 it.each([403,503])('retains an explicit unknown state after HTTP %s, not a guessed code or creation form',async status=>{await mount();await respond({error:'Synthetic access lookup unavailable'},status);expect(text()).toContain('Synthetic access lookup unavailable');expect(text()).not.toContain('available code 01');expect(text()).not.toContain('No eligible access code');expect(tree.root.findAllByProps({type:'password'})).toHaveLength(0);expect(buttons('Access unavailable')[0].props.disabled).toBe(true);expect(buttons('Enable House OS access')).toHaveLength(0);expect(fixture.reload).not.toHaveBeenCalled();});
 it('replaces loading with the same explicitly attached code 63 without an Enable or identity change',async()=>{await mount();await respond({users:[existing],assignments:{},nextUserCode:'64'});expect(text()).toContain('LOGIN ATTACHED');expect(text()).toContain('63');expect(text()).not.toContain('available code 01');expect(buttons('Loading access…')).toHaveLength(0);expect(buttons('Enable House OS access')).toHaveLength(0);expect(vi.mocked(fetch).mock.calls.every(([,init]:any)=>!init?.method)).toBe(true);expect(fixture.state.people[0]).toMatchObject({id:'person-existing',authUserId:'auth-existing',userCode:'63'});});
 it.each([{nextUserCode:'01'},{users:null,nextUserCode:'01'},{users:[]},{users:[],nextUserCode:'00'}])('does not certify malformed successful access data %j',async payload=>{await mount();await respond(payload);expect(text()).toContain('Access profiles unavailable.');expect(text()).not.toContain('available code 01');expect(buttons('Enable House OS access')).toHaveLength(0);});
 it('does not attach a different login by matching name or offer creation over an existing binding',async()=>{await mount();await respond({users:[{...existing,user:{...existing.user,id:'different-auth'}}],assignments:{},nextUserCode:'64'});expect(text()).not.toContain('LOGIN ATTACHED');expect(buttons('Enable House OS access')).toHaveLength(0);expect(text()).toContain('Existing login unavailable');expect(fixture.state.people[0].authUserId).toBe('auth-existing');});
});

describe('Front Desk permission editor',()=>{
 const row={...existing,profile:{...existing.profile,mode:'USER',frontDeskOnly:true,deskPersonalHandover:true,permissions:['FRONT_DESK_VIEW','SHIFT_EXECUTION','MAINTENANCE_CREATE']}};
 const assigned=['FRONT_DESK_VIEW','STAFF_OVERVIEW_VIEW','HOUSE_OVERVIEW_VIEW'];
 const data=(permissions:unknown)=>({users:[row],assignments:{[row.user.id]:{permissions}},nextUserCode:'64'});
 const checkbox=(name:string)=>tree.root.findAllByType('label').find(n=>n.children.includes(name))!.findByType('input');
 it('reads the stored checklist, explains access limits and does not persist derived grants',async()=>{
  await mount();await respond(data(assigned));
  expect(checkbox('View House Overview').props.checked).toBe(true);
  expect(checkbox('View staff shift details').props.checked).toBe(true);
  expect(text()).toContain('Personal handover is available inside Front Desk');
  expect(text()).toContain('Saved but unavailable in this role');
  await act(async()=>checkbox('View House Overview').props.onChange());
  const updated=assigned.slice(0,2);
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json(data(updated)));
  await act(async()=>buttons('Save access')[0].props.onClick());
  const writes=vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='PATCH');
  expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({permissions:updated,active:true,role:'Reception',userId:row.user.id});
  expect(text()).toContain('Front Desk limits still apply');
  expect(checkbox('View House Overview').props.checked).toBe(false);
  expect(checkbox('View staff shift details').props.checked).toBe(true);
 });
 it('does not confirm a save if the assignment readback differs',async()=>{
  await mount();await respond(data(assigned));
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json(data([])));
  await act(async()=>buttons('Save access')[0].props.onClick());
  expect(text()).toContain('Could not confirm the saved selection');
  expect(text()).not.toContain('access saved.');
 });
 it.each([['ROLE_DEFAULT','Role default'],['ALL','Full access']])('keeps the assigned %s mode',async(mode,label)=>{
  await mount();await respond(data(mode));
  expect(buttons(label)[0].props['aria-pressed']).toBe(true);
 });
 it('refuses to reconstruct unknown grants from the filtered profile',async()=>{
  await mount();await respond(data(['UNKNOWN']));
  expect(text()).toContain('Saved Front Desk permissions unavailable');
  expect(buttons('Save access')).toHaveLength(0);
 });
});
