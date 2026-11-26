import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({sync:{status:'LOADING',revision:0},state:{} as any}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name}:any)=><span>{name}</span>}));
vi.mock('@/components/StaffPhotoEditor',()=>({StaffPhotoEditor:()=>null}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:f.state,sync:f.sync,updatePerson:vi.fn()})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{id:'owner',mode:'ROLE',permissions:'ALL',properties:['8335835769864192']},user:{id:'owner-auth',role:'Owner'}})}));
import PeopleTool from '@/app/tools/people/page';
let tree:ReactTestRenderer;
const original={id:'person-legacy',name:'Synthetic Staff',active:true,functions:['Front Desk'],primaryFunction:'Front Desk',phone:''};
const account={user:{id:'auth-current',displayName:'Synthetic Staff',userCode:'63',role:'Reception',active:true},profile:null,person:{id:'PERSON-current',operational:true}};
const text=()=>JSON.stringify(tree.toJSON());
beforeEach(()=>{f.sync={status:'LOADING',revision:0};f.state={people:[{...original}],scheduleAssignments:[],trainingProgress:[]};vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{location:{reload:vi.fn()}});vi.stubGlobal('sessionStorage',{getItem:()=>null,setItem:vi.fn(),removeItem:vi.fn()});vi.stubGlobal('fetch',vi.fn(async()=>Response.json({users:[account],assignments:{},nextUserCode:'64'})));});
afterEach(async()=>{if(tree)await act(async()=>tree.unmount());vi.unstubAllGlobals();});
async function mount(){await act(async()=>{tree=create(<PeopleTool/>);});}
describe('People requires canonical directory backing independently of loaded accounts',()=>{
 it.each([{status:'LOADING',revision:0},{status:'OFFLINE',revision:0},{status:'RESTRICTED',revision:0},{status:'OFFLINE',revision:9}])('does not present starter or retained identities as current in $status/$revision',async sync=>{f.sync=sync;const before=JSON.stringify(f.state);await mount();expect(text()).not.toContain('Synthetic Staff');expect(text()).not.toContain('NO CURRENT ACCESS CODE');expect(text()).not.toContain('Identity reconciliation');expect(text()).not.toContain('Create person');expect(text()).toContain(sync.status==='LOADING'?'Loading saved People':'Saved People unavailable');expect(JSON.stringify(f.state)).toBe(before);expect(vi.mocked(fetch).mock.calls).toHaveLength(1);expect(vi.mocked(fetch).mock.calls.every(([,init]:any)=>!init?.method)).toBe(true);});
 it('replaces starter data with saved current identities without adopting a name match or changing history',async()=>{await mount();f.state={...f.state,people:[{...original,active:false},{...original,id:'PERSON-current',authUserId:'auth-current',staffType:'STAFF'}]};f.sync={status:'SYNCED',revision:12};const before=JSON.stringify(f.state);await act(async()=>tree.update(<PeopleTool/>));expect(text()).toContain('LOGIN ATTACHED');expect(text()).toContain('Inactive Person');expect(text()).not.toContain('Active Person');expect(tree.root.findAllByType('details')).toHaveLength(1);const toggle=tree.root.findAllByType('button').find(n=>n.children.join('')==='Show inactive')!;await act(async()=>toggle.props.onClick());expect(tree.root.findAllByType('details')).toHaveLength(2);expect(text()).toContain('INACTIVE');expect(JSON.stringify(f.state)).toBe(before);expect(vi.mocked(fetch).mock.calls).toHaveLength(1);});
 it.each(['SYNCED','SAVING','CONFLICT'])('retains saved directory retrieval in %s without waiting for another account read',async status=>{f.state.people=[{...original,id:'PERSON-current',authUserId:'auth-current'}];f.sync={status,revision:12};await mount();expect(text()).toContain('LOGIN ATTACHED');expect(text()).not.toContain('Saved People unavailable');expect(vi.mocked(fetch).mock.calls).toHaveLength(1);});
});
