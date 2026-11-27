import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {StaffCoverage} from '@/domain/staff-overview';
const auth=vi.hoisted(()=>({user:{id:'synthetic-owner',role:'Owner'},verification:'AUTHENTICATED',profile:{permissions:'ALL',properties:['8335835769864192']} as AccessProfile}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
import {HouseCoverage} from '@/components/HouseCoverage';
import {StaffIdentity} from '@/components/StaffIdentity';
import layout from '@/components/HouseCoverageLayout.module.css';
const samuel='PERSON-412a02fb-4de4-47f2-a9e5-99c1a4a2320b',date='2026-11-27';
let tree:ReactTestRenderer|undefined;
const maintenance=()=>tree!.root.findByProps({'data-coverage-department':'Maintenance'});
const text=()=>JSON.stringify(maintenance().props.children);
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',new EventTarget());
 auth.verification='AUTHENTICATED';auth.profile={permissions:'ALL',properties:['8335835769864192']} as AccessProfile;
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  if(url!=='/api/staff-responsibilities?night=1&operations=1'||init?.method)throw Error('Unexpected read or write');
  return Response.json({revision:1,propertyId:'8335835769864192',responsibilities:[{key:'night',label:'Jose Luis',personId:'synthetic-night',hasPhoto:false}]});
 }));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();});
async function mount(shifts:StaffCoverage['shifts']=[]){await act(async()=>{tree=create(<HouseCoverage operatingDate={date} assignments={[]} scheduleStatus="PUBLISHED" projection={{scope:'PROPERTY',shifts}}/>);});}
it('uses the same standing avatar/name/status layout without a dated shift and keeps normal People photo authority',async()=>{
 await mount();const identity=maintenance().findByType(StaffIdentity);
 expect(identity.props).toMatchObject({personId:samuel,name:'Samuel',surface:'PEOPLE'});
 const photo=maintenance().findByType('img');expect(photo.props.src).toBe(`/api/staff-photos/${samuel}?surface=PEOPLE`);
 await act(async()=>photo.props.onLoad());expect(maintenance().findByProps({role:'img'}).props['aria-label']).toBe('Photo for Samuel');
 expect(maintenance().findByProps({className:`${layout.singleStanding} ${layout.nightStanding}`})).toBeDefined();
 expect(maintenance().findAllByType('small').map(n=>n.children.join(''))).toEqual(['Schedule not set']);
 expect(maintenance().findAll(n=>Boolean(n.props['data-coverage-shift']))).toHaveLength(0);
 expect(vi.mocked(fetch).mock.calls.map(([url])=>url)).toEqual(['/api/staff-responsibilities?night=1&operations=1']);
});
it('falls back to normal initials after a missing saved image without retrying or creating records',async()=>{
 await mount();await act(async()=>maintenance().findByType('img').props.onError());
 expect(maintenance().findAllByType('img')).toHaveLength(0);expect(maintenance().findByProps({role:'img'}).props['aria-label']).toBe('Initials for Samuel');
 expect(maintenance().findByProps({'aria-hidden':'true'}).children).toEqual(['S']);expect(fetch).toHaveBeenCalledTimes(1);
});
it('keeps initials without requesting People photos when the viewer only has existing coverage authority',async()=>{
 auth.profile={permissions:['HOUSE_COVERAGE_VIEW','SCHEDULE_PROPERTY_VIEW'],properties:['8335835769864192']} as AccessProfile;
 await mount();expect(maintenance().findAllByType('img')).toHaveLength(0);expect(maintenance().findByProps({role:'img'}).props['aria-label']).toBe('Initials for Samuel');
 expect(maintenance().findAllByType('button')).toHaveLength(0);expect(fetch).toHaveBeenCalledTimes(1);
});
it('preserves Samuel’s exact published interval once and keeps substitute coverage distinct from the regular contact',async()=>{
 const row={id:'synthetic-maintenance',personId:samuel,person:'Samuel',function:'Maintenance',position:'Maintenance',date,start:'09:00',end:'18:00',active:false};
 const before=structuredClone(row);await mount([row]);expect(maintenance().findAllByType(StaffIdentity)).toHaveLength(1);expect(maintenance().findByType(StaffIdentity).props).toMatchObject({personId:samuel,surface:'COVERAGE',context:row.id});
 expect(maintenance().findAllByType('small').map(n=>n.children.join('')).join('')).toContain('09:00–18:00');expect(row).toEqual(before);
 await act(async()=>tree!.unmount());tree=undefined;
 await mount([{...row,personId:'synthetic-cover',person:'Substitute'}]);
 expect(maintenance().findAllByType(StaffIdentity).map(n=>[n.props.personId,n.props.name])).toEqual([[samuel,'Samuel'],['synthetic-cover','Substitute']]);
 expect(maintenance().findAllByType('small').map(n=>n.children.join(''))).toEqual(['Schedule not set','09:00–18:00']);
});
