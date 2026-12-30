import React from 'react';
import {act,create,type ReactTestInstance,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const state=vi.hoisted(()=>{
 const staff={active:true,functions:['Front Desk'],primaryFunction:'Front Desk',phone:''};
 return {people:[
  {...staff,id:'linked',name:'Test Reception',userCode:'11',authUserId:'desk'},
  {...staff,id:'unlinked',name:'Test Trainee'},
  {...staff,id:'unavailable',name:'Test Missing',authUserId:'missing'},
 ],scheduleAssignments:[],trainingProgress:[]};
});
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=><a {...props}>{children}</a>}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name}:{name:string})=><span>{name}</span>}));
vi.mock('@/components/StaffPhotoEditor',()=>({StaffPhotoEditor:()=>null}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state,sync:{status:'SYNCED',revision:1},updatePerson:vi.fn()})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{id:'admin',mode:'ROLE',permissions:'ALL',properties:'ALL'},user:{id:'admin',role:'Owner'}})}));
import PeopleTool from '@/app/tools/people/page';

const directoryData={
 users:[
  {user:{id:'desk',displayName:'Desk Alias',userCode:'52',role:'Reception',active:true},profile:null,person:{id:'linked',operational:true}},
  {user:{id:'solo',displayName:'Orchid',userCode:'78',role:'Owner',active:true},profile:null,person:null},
  {user:{id:'paused',displayName:'Juniper',userCode:'09',role:'Bar',active:false},profile:null,person:null},
 ],
 assignments:{solo:{permissions:'ALL'}},nextUserCode:'79',
};
let tree:ReactTestRenderer;
const directory=()=>tree.root.findByProps({id:'staff-directory'});
const filters=()=>directory().findByProps({className:'directory-filters'});
const search=async(value:string)=>act(async()=>filters().findByProps({type:'search'}).props.onChange({target:{value}}));
const filter=async(value:string)=>act(async()=>filters().findByType('select').props.onChange({target:{value}}));
const standalone=()=>directory().findAll(n=>typeof n.type==='string'&&n.props.className?.split(' ').includes('standalone-login')&&!n.props.hidden);
const roster=()=>directory().findAllByType('details').filter(n=>n.props.className?.includes('directory-person')&&!n.props.hidden);
const text=(node:ReactTestInstance|string):string=>typeof node==='string'?node:node.children.map(text).join('');
async function mount(status=200){
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(directoryData,{status})));
 await act(async()=>{tree=create(<PeopleTool/>);});
}
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{reload:vi.fn()}});
 vi.stubGlobal('sessionStorage',{getItem:()=>null,setItem:vi.fn(),removeItem:vi.fn()});
});
afterEach(async()=>{
 if(tree)await act(async()=>tree.unmount());
 vi.unstubAllGlobals();
});

describe('People directory login results',()=>{
 it('finds a standalone login by name, code or role without binding or writing',async()=>{
  await mount();
  for(const query of ['orchID','78','Owner','78 orchid']){
   await search(query);
   expect(roster()).toHaveLength(0);
   expect(standalone()).toHaveLength(1);
   expect(text(directory())).not.toContain('No people match this view.');
   const [row]=standalone();
   for(const field of ['Orchid','78','Owner','Active'])expect(text(row)).toContain(field);
   expect(row.findAllByType('button')).toHaveLength(0);
  }
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('/api/auth/users',{cache:'no-store'});
 });
 it('shows a linked login only on its person when searching the login alias or current code',async()=>{
  await mount();
  for(const query of ['Desk Alias','52','Test Reception']){
   await search(query);
   expect(standalone()).toHaveLength(0);
   expect(roster()).toHaveLength(1);
   const summary=text(roster()[0].findByType('summary'));
   expect(summary).toContain('Test Reception');
   expect(summary).toContain('52');
  }
 });
 it('distinguishes standalone logins from people without a login or with unavailable access',async()=>{
  await mount();
  const expected:Record<string,string[]>={
   ALL:['Orchid'],ACTIVE:['Orchid'],SUSPENDED:['Juniper'],CUSTOM:['Orchid'],
   STANDALONE:['Juniper','Orchid'],UNLINKED:[],UNKNOWN:[],
  };
  for(const [value,names] of Object.entries(expected)){
   await filter(value);
   const rows=standalone().map(text);
   expect(rows).toHaveLength(names.length);
   for(const name of names)expect(rows.some(row=>row.includes(name))).toBe(true);
   if(value==='STANDALONE')expect(roster()).toHaveLength(0);
   if(value==='SUSPENDED')expect(rows[0]).toMatch(/suspended/i);
  }
 });
 it('finds suspended accounts directly or through Show inactive and honors a direct code link',async()=>{
  window.location.hash='#login=78';
  await mount();
  expect(filters().findByProps({type:'search'}).props.value).toBe('78');
  await search('09');
  expect(standalone().map(text).join('')).toContain('Juniper');
  await search('');
  expect(standalone().map(text).join('')).not.toContain('Juniper');
  const toggle=filters().findAllByType('button').find(n=>text(n)==='Show inactive')!;
  await act(async()=>toggle.props.onClick());
  expect(standalone()).toHaveLength(2);
 });
 it.each([403,503])('omits login information if access loading returns %i',async status=>{
  await mount(status);
  expect(standalone()).toHaveLength(0);
  expect(filters().findByType('select').props.disabled).toBe(true);
  expect(text(directory())).not.toContain('Orchid');
  await search('Desk Alias');
  expect(roster()).toHaveLength(0);
 });
});
