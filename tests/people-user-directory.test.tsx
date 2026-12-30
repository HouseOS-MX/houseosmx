import React from 'react';
import {act,create,type ReactTestInstance,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=><a {...props}>{children}</a>}));
import UsersDirectory from '@/app/tools/users/page';

const ownerProfile={id:'owner',label:'Owner',mode:'ROLE',permissions:'ALL',properties:'ALL'};
const users=[
 {user:{id:'staff',userCode:'41',displayName:'Aster',role:'Reception',active:true},
  person:{id:'desk',displayName:'Aster Smith 78',operational:true},profile:null},
 {user:{id:'paused',userCode:'09',displayName:'Juniper',role:'Bar',active:false},person:null,profile:null},
 {user:{id:'other',userCode:'53',displayName:'Cedar',role:'Owner',active:true},person:null,profile:ownerProfile},
 {user:{id:'solo',userCode:'78',displayName:'own',role:'Owner',active:true},person:null,profile:ownerProfile},
];
let tree:ReactTestRenderer;
const text=(node:ReactTestInstance|string):string=>typeof node==='string'?node:node.children.map(text).join('');
const rows=()=>tree.root.findAllByType('details').filter(row=>!row.props.hidden);
const summaries=()=>rows().map(row=>text(row.findByType('summary')));
const search=async(value:string)=>act(async()=>tree.root.findByProps({type:'search'}).props.onChange({target:{value}}));
const filter=async(value:string)=>act(async()=>tree.root.findByType('select').props.onChange({target:{value}}));
async function mount(status=200){
 // Reading existing accounts must not depend on allocation of the next staff code.
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({users},{status})));
 await act(async()=>{tree=create(<UsersDirectory/>);});
}
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{hash:''}});
});
afterEach(async()=>{
 if(tree)await act(async()=>tree.unmount());
 vi.unstubAllGlobals();
});

describe('Users + permissions directory',()=>{
 it('distinguishes personal handover from saved rights outside Front Desk access',async()=>{
  const profile={...ownerProfile,frontDeskOnly:true,deskPersonalHandover:true,permissions:['FRONT_DESK_VIEW']};
  const assignments={staff:{permissions:['FRONT_DESK_VIEW','STAFF_OVERVIEW_VIEW','HANDOVER_VIEW','HOUSE_OVERVIEW_VIEW']}};
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({users:[{...users[0],profile}],assignments})));
  await act(async()=>{tree=create(<UsersDirectory/>);});
  const row=rows()[0],limited=row.findByProps({role:'note'});
  expect(text(row)).toContain('Personal handover · Front Desk → Your handover');
  expect(text(row)).toContain('View Front Desk');
  expect(text(limited)).toContain('Saved but limited by the Front Desk role');
  expect(limited.findAllByType('li')).toHaveLength(2);
  expect(text(limited)).toMatch(/handover/i);
  expect(text(limited)).not.toMatch(/view front desk|staff overview/i);
 });
 it('lists every login once, with active standalone accounts first and a route to People',async()=>{
  await mount();
  const all=summaries();
  expect(all).toHaveLength(users.length);
  for(const {user} of users)expect(all.filter(row=>row.includes(user.userCode))).toHaveLength(1);
  for(const summary of all.slice(0,2)){
   expect(summary).toMatch(/standalone/i);
   expect(summary).toMatch(/active/i);
  }
  expect(all.find(row=>row.includes('41'))).not.toMatch(/standalone/i);
  expect(tree.root.findAllByType('a').some(link=>link.props.href==='/tools/people')).toBe(true);
  expect(tree.root.findAllByType('input').map(input=>input.props.type)).toEqual(['search']);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('/api/auth/users',expect.objectContaining({cache:'no-store',signal:expect.any(AbortSignal)}));
 });
 it('prioritizes an exact login name over other Owner matches and shows full access by code',async()=>{
  await mount();
  await search('own');
  expect(summaries()[0]).toContain('78');
  await search('Owner');
  expect(summaries()).toHaveLength(2);
  await search('78');
  expect(rows()).toHaveLength(1);
  for(const value of ['own','Owner','78','Active','Standalone'])expect(summaries()[0]).toContain(value);
  expect(text(rows()[0])).toMatch(/full access/i);
  expect(fetch).toHaveBeenCalledTimes(1);
 });
 it('distinguishes login status from linkage and combines the filter with search',async()=>{
  await mount();
  await filter('SUSPENDED');
  expect(summaries()).toEqual([expect.stringMatching(/suspended/i)]);
  expect(summaries()[0]).toContain('09');
  await filter('ACTIVE');
  expect(summaries()).toHaveLength(3);
  expect(summaries().join('')).not.toContain('Juniper');
  await filter('STANDALONE');
  expect(summaries()).toHaveLength(3);
  expect(summaries().join('')).not.toContain('Aster');
  await search('41');
  expect(rows()).toHaveLength(0);
  await filter('ALL');
  expect(summaries()).toEqual([expect.stringContaining('Aster')]);
 });
 it('discards the entire response on access denial',async()=>{
  await mount(403);
  expect(rows()).toHaveLength(0);
  expect(text(tree.root)).toMatch(/unavailable/i);
  expect(text(tree.root)).not.toContain('Juniper');
 });
});
