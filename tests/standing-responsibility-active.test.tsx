import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {apapachoOnCall247People} from '@/config/properties/apapacho-on-call';
import {standingResponsibilities,canonicalStaffPerson} from '@/domain/staff-identity';
const auth=vi.hoisted(()=>({user:{id:'reader-one',role:'Owner'},profile:{permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name,nameSuffix}:any)=><span>{name}{nameSuffix}</span>}));
import {StandingResponsibilities} from '@/components/StandingResponsibilities';
const propertyId='8335835769864192',label='On call 24/7';
const keys=['overall','front-desk','bar','operations'];
const snapshot=()=>({propertyId,revision:7,responsibilities:standingResponsibilities.map(d=>({...d,label:String(d.key),personId:String(apapachoOnCall247People[['overall','front-desk','bar','operations'].indexOf(d.key)]?.personId||'person-'+d.key),hasPhoto:false,unavailable:false}))});
const component=(surface:'house'|'staff'='house')=><StandingResponsibilities showLinkControls={false} surface={surface} render={({oversight,house,night,feedback,housePersonId})=><><section data-part="oversight">{oversight}</section><section data-part="house" data-confirmed-person={housePersonId}>{house}</section><section data-part="night">{night}</section>{feedback}</>}/>;
const reply=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
let roots:ReactTestRenderer[]=[];
const mount=async(element=component())=>{let root:ReactTestRenderer;await act(async()=>{root=create(element)});roots.push(root!);return root!};
beforeEach(()=>{roots=[];auth.user={id:'reader-one',role:'Owner'};auth.profile={permissions:'ALL',properties:[propertyId]};auth.verification='AUTHENTICATED';vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async()=>reply(snapshot())))});
afterEach(async()=>{for(const root of roots)await act(async()=>root.unmount());vi.unstubAllGlobals()});

describe('confirmed identity-bound 24/7 on-call indicator',()=>{
 it.each(['house','staff'] as const)('uses the existing %s canonical read once, with one identity-bound on-call badge per confirmed Person',async surface=>{
  const before=snapshot(),root=await mount(component(surface));
  for(const key of keys){const row=root.root.findByProps({'data-standing-responsibility':key}),dots=row.findAllByProps({'aria-label':label});expect(dots).toHaveLength(1);expect(dots[0].props).toMatchObject({role:'img',title:label});}
  for(const key of ['house','night'])expect(root.root.findByProps({'data-standing-responsibility':key}).findAllByProps({'aria-label':label})).toHaveLength(0);
  expect(root.root.findByProps({'data-part':'house'}).props['data-confirmed-person']).toBe('person-house');
  expect(JSON.stringify(root.toJSON())).not.toContain('Scheduled now');expect(root.root.findAllByType('select')).toHaveLength(0);expect(fetch).toHaveBeenCalledTimes(1);expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('/api/staff-responsibilities?');expect(vi.mocked(fetch).mock.calls[0][1]?.method).toBeUndefined();expect(snapshot()).toEqual(before);
 });
 it('keeps every initial loading label unconfirmed until the existing read resolves',async()=>{
  let resolve!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>resolve=r));const root=await mount();expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(0);await act(async()=>resolve(reply(snapshot())));expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(4);expect(fetch).toHaveBeenCalledTimes(1);
 });
 it.each(['unassigned','unavailable','invalid-id','wrong-property','missing-property','failed'] as const)('does not show an active badge for %s authority',async kind=>{
  const v=snapshot();if(kind==='wrong-property')v.propertyId='another-property';if(kind==='missing-property')delete (v as any).propertyId;
  if(kind==='unassigned')v.responsibilities.forEach(r=>r.personId=null as any);if(kind==='unavailable')v.responsibilities.forEach(r=>r.unavailable=true);if(kind==='invalid-id')v.responsibilities.forEach(r=>r.personId='invalid/id');vi.mocked(fetch).mockResolvedValueOnce(reply(kind==='failed'?{error:'Unavailable'}:v,kind==='failed'?503:200));
  const root=await mount();expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(0);expect(root.root.findByProps({'data-part':'house'}).props['data-confirmed-person']).toBeNull();expect(fetch).toHaveBeenCalledTimes(1);
 });
 it('respects the existing active and unique Person-ID authority without guessing by name',async()=>{
  const v=snapshot(),people=v.responsibilities.map(r=>({id:r.personId,name:r.label,active:r.key!=='bar',primaryFunction:'Management',functions:['Management']}));
  people.push({...people.find(p=>p.id===apapachoOnCall247People[3].personId)!});
  for(const row of v.responsibilities){const p=canonicalStaffPerson(people as any,row.personId);row.personId=p?.id||null as any;row.unavailable=!p;}
  vi.mocked(fetch).mockResolvedValueOnce(reply(v));const root=await mount();expect(root.root.findByProps({'data-standing-responsibility':'bar'}).findAllByProps({'aria-label':label})).toHaveLength(0);expect(root.root.findByProps({'data-standing-responsibility':'operations'}).findAllByProps({'aria-label':label})).toHaveLength(0);expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(2);
 });
 it.each(['unauthenticated','wrong-property','no-permission'])('preserves %s read restrictions',async kind=>{
  if(kind==='unauthenticated')auth.verification='VERIFICATION_UNAVAILABLE';if(kind==='wrong-property')auth.profile.properties=['other'];if(kind==='no-permission')auth.profile.permissions=[];const root=await mount();expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(0);expect(fetch).not.toHaveBeenCalled();
 });
 it('does not reuse an old user-scope confirmation during a new authorized scope read or after denial',async()=>{
  const root=await mount();expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(4);let resolve!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>resolve=r));auth.user={id:'reader-two',role:'Owner'};await act(async()=>root.update(component()));expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(0);await act(async()=>resolve(reply({error:'Denied'},403)));expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(0);
 });
 it('uses the same Person designation in the existing management link editor',async()=>{const root=await mount(<StandingResponsibilities responsibilityKeys={['operations']}/>);expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(1)});
 it('does not pass on-call designation to a substitute in an oversight role, even with the same name',async()=>{const v=snapshot();v.responsibilities[0]={...v.responsibilities[0],personId:'different-person',label:'Deanna'};vi.mocked(fetch).mockResolvedValueOnce(reply(v));const root=await mount();expect(root.root.findByProps({'data-standing-responsibility':'overall'}).findAllByProps({'aria-label':label})).toHaveLength(0);expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(3)});
 it('keeps the approved Person marked when confirmed in another responsibility, independently of its key',async()=>{const v=snapshot();v.responsibilities.forEach(r=>r.personId='substitute-'+r.key);v.responsibilities.find(r=>r.key==='night')!.personId=apapachoOnCall247People[1].personId;vi.mocked(fetch).mockResolvedValueOnce(reply(v));const root=await mount();expect(root.root.findByProps({'data-standing-responsibility':'night'}).findAllByProps({'aria-label':label})).toHaveLength(1);expect(root.root.findAllByProps({'aria-label':label})).toHaveLength(1)});
});
