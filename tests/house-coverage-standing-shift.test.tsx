import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {standingResponsibilities} from '@/domain/staff-identity';
import {coverageSchedule} from '@/domain/house-coverage';
import type {ScheduleAssignment} from '@/domain/tools';

const auth=vi.hoisted(()=>({user:{id:'owner-one',role:'Owner'},profile:{permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name,personId,nameSuffix,context}:any)=><span data-person-id={personId} data-photo-context={context}><span role="img" aria-label={'Portrait for '+name}/><span>{name}{nameSuffix}</span></span>}));
import {HouseCoverage} from '@/components/HouseCoverage';

const date='2026-11-11',personId='person-house',propertyId='8335835769864192';
const snapshot=()=>({propertyId,revision:11,responsibilities:standingResponsibilities.map(r=>({...r,label:r.key==='house'?'Tanya':r.legacyLabel,personId:r.key==='house'?personId:'person-'+r.key,hasPhoto:false,unavailable:false}))});
const assignment=(patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({id:'house-shift',date,function:'Management',position:'House responsible',person:'Tanya',personId,start:'12:00',end:'20:00',location:'Apapacho',status:'PUBLISHED',...patch});
const component=(rows=[assignment()],surface:'house'|'staff'='house',legacy=false,currentSource=true,operatingDate=date)=><HouseCoverage operatingDate={operatingDate} currentSource={currentSource} surface={surface} assignments={rows} scheduleStatus="PUBLISHED" {...(legacy?{}:{projection:{scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule({scheduleAssignments:rows},operatingDate)}})}/>;
let roots:ReactTestRenderer[]=[];
const mount=async(element=component())=>{let root:ReactTestRenderer;await act(async()=>{root=create(element)});roots.push(root!);return root!;};
const shared=(root:ReactTestRenderer)=>root.root.findAllByProps({'data-shared-standing-identity':true});
const identity=(root:ReactTestRenderer,id=personId)=>root.root.findAllByProps({'data-person-id':id});
const dots=(root:ReactTestRenderer)=>root.root.findAllByProps({'aria-label':'Scheduled now'});
const text=(root:ReactTestRenderer)=>JSON.stringify(root.toJSON());
beforeEach(()=>{
 roots=[];vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-11T12:30:00-06:00'));
 auth.user={id:'owner-one',role:'Owner'};auth.profile={permissions:'ALL',properties:[propertyId]};auth.verification='AUTHENTICATED';
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{addEventListener:vi.fn(),removeEventListener:vi.fn()});vi.stubGlobal('document',{addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify(snapshot()),{status:200,headers:{'content-type':'application/json'}})));
});
afterEach(async()=>{for(const root of roots)await act(async()=>root.unmount());vi.useRealTimers();vi.unstubAllGlobals();});

describe('compact Night roster',()=>{
 const guard=assignment({id:'guard',personId:'person-night',person:'Night contact',function:'Night',position:'Night coverage',start:'21:00',end:'07:00',endDate:'2026-11-12'});
 const previous={...guard,id:'previous',personId:'other',person:'Earlier guard',date:'2026-11-10',endDate:date};
 it.each(['house','staff'] as const)('shows the linked contact once, keeps both shifts and expands in place on %s',async surface=>{
  const rows=[guard,previous],before=structuredClone(rows);
  const root=await mount(component(rows,surface));
  const details=()=>root.root.findByProps({'data-house-coverage-layout':true}).props['data-shift-details'];
  expect(details()).toBe(false);
  expect(identity(root,'person-night')).toHaveLength(1);
  expect(root.root.findByProps({'data-coverage-shift':'previous'}).props['data-previous-night']).toBe(true);
  expect(root.root.findByProps({'data-coverage-shift':'guard'}).props['data-previous-night']).toBeUndefined();
  await act(async()=>root.root.findByProps({'aria-pressed':false}).props.onClick());
  expect(details()).toBe(true);
  expect(identity(root,'person-night')).toHaveLength(1);
  expect(text(root)).toContain('2026-11-11 · 21:00–07:00 · ends 2026-11-12');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(rows).toEqual(before);
 });
 it('keeps a different assigned person separate even if their display label matches',async()=>{
  const root=await mount(component([{...guard,person:'Not assigned',personId:'replacement'}]));
  expect(identity(root,'person-night')).toHaveLength(1);
  expect(identity(root,'replacement')).toHaveLength(1);
 });
 it.each(['Night','Front Desk','Bar','Maintenance','Activities','Cleaning','Management'] as const)('keeps yesterday in details across %s, by identity rather than name',async department=>{
  vi.setSystemTime(new Date('2026-11-11T06:30:00-06:00'));
  const next={...guard,function:department,position:department==='Bar'?'Barback':'Staff'};
  const prior={...next,id:'prior',date:'2026-11-10',endDate:date,start:'22:00'};
  const rows=[next,prior],before=structuredClone(rows);
  const root=await mount(component(rows));
  const previousOnly=()=>root.root.findByProps({'data-coverage-shift':'prior'}).props['data-previous-night'];
  expect(previousOnly()).toBe(true);
  expect(root.root.findByProps({'data-coverage-shift':'guard'}).props['data-previous-night']).toBeUndefined();
  await act(async()=>root.root.findByProps({'aria-pressed':false}).props.onClick());
  expect(text(root)).toContain('22:00–07:00');
  expect(text(root)).toContain('21:00–07:00');
  await act(async()=>root.root.findByProps({'aria-pressed':true}).props.onClick());
  expect(previousOnly()).toBe(true);
  await act(async()=>root.update(component([next,{...prior,personId:'different'}])));
  expect(previousOnly()).toBeUndefined();
  expect(rows).toEqual(before);
 });
 it('keeps a shift from yesterday visible through its actual end and when the source is stale',async()=>{
  vi.setSystemTime(new Date('2026-11-11T06:59:59-06:00'));
  const root=await mount(component([previous]));
  const past=()=>root.root.findByProps({'data-coverage-shift':'previous'}).props['data-previous-night'];
  expect(past()).toBeUndefined();
  await act(async()=>{vi.advanceTimersByTime(1000)});
  expect(past()).toBe(true);
  await act(async()=>{root.update(component([previous],'house',false,false))});
  expect(past()).toBeUndefined();
 });
});

describe('one canonical standing identity with published Management hours',()=>{
 it.each([['House','house',false],['Staff','staff',false],['Front Desk','house',true]] as const)('shows one photo/name and the existing shift status in %s',async(_,surface,legacy)=>{
  const rows=[assignment()],before=structuredClone(rows),root=await mount(component(rows,surface,legacy));
  expect(identity(root)).toHaveLength(1);expect(shared(root)).toHaveLength(1);expect(dots(root)).toHaveLength(1);
  expect(text(root)).toContain('12:00–20:00');expect(text(root)).toContain('Scheduled now');expect(text(root)).not.toContain('Published management coverage');
  expect(root.root.findAllByProps({'aria-label':'Standing responsibility active'})).toHaveLength(0);
  expect(root.root.findByProps({'data-standing-responsibility':'house'}).findAllByProps({'aria-label':'Standing responsibility active'})).toHaveLength(0);
  expect(fetch).toHaveBeenCalledTimes(1);expect(vi.mocked(fetch).mock.calls[0][1]?.method).toBeUndefined();expect(rows).toEqual(before);
 });
 it.each([['2026-11-11T11:59:59-06:00','Next scheduled'],['2026-11-11T20:00:00-06:00','Ended']] as const)('retains the standing identity and real hours off shift at %s',async(at,status)=>{
  vi.setSystemTime(new Date(at));const root=await mount();expect(identity(root)).toHaveLength(1);expect(shared(root)).toHaveLength(1);expect(dots(root)).toHaveLength(0);expect(text(root)).toContain('12:00–20:00');expect(text(root)).toContain(status);
 });
 it('leaves an off-day standing identity visible without inventing hours or a green dot',async()=>{
  vi.setSystemTime(new Date('2026-11-15T12:30:00-06:00'));const root=await mount(component([],'house',false,true,'2026-11-15'));expect(identity(root)).toHaveLength(1);expect(shared(root)).toHaveLength(0);expect(dots(root)).toHaveLength(0);expect(text(root)).not.toContain('12:00–20:00');
 });
 it('uses Person ID even when the saved shift label differs from the canonical name',async()=>{
  const root=await mount(component([assignment({person:'Former schedule label'})]));expect(identity(root)).toHaveLength(1);expect(shared(root)).toHaveLength(1);expect(text(root)).not.toContain('Former schedule label');
 });
 it('keeps the confirmed canonical name among multiple explicit dated people without borrowing its identity for another Person',async()=>{const rows=[assignment({person:'Former schedule label'}),assignment({id:'second-house',personId:'another-person',person:'Another dated responsible',start:'15:00',end:'21:00'})],before=structuredClone(rows),root=await mount(component(rows));expect(identity(root)).toHaveLength(1);expect(identity(root,'another-person')).toHaveLength(1);expect(text(root)).not.toContain('Former schedule label');expect(text(root)).toContain('Tanya');expect(text(root)).toContain('Another dated responsible');expect(root.root.findByProps({'data-person-id':personId}).props['data-photo-context']).toBe('house-shift');expect(rows).toEqual(before);});
 it.each(['different-id','missing-id'] as const)('uses only the dated Person identity, never the same-name standing mapping, with %s',async kind=>{
  const rows=[assignment({personId:kind==='missing-id'?undefined:'other-person'})],before=structuredClone(rows),root=await mount(component(rows));expect(identity(root)).toHaveLength(0);expect(root.root.findAllByProps({'data-dated-house-responsibility':true})).toHaveLength(1);expect(root.root.findAllByProps({'data-photo-context':'house-shift'})).toHaveLength(1);if(kind==='different-id')expect(identity(root,'other-person')).toHaveLength(1);expect(text(root)).not.toContain('Published management coverage');expect(root.root.findAllByProps({'data-coverage-shift':'house-shift'})).toHaveLength(1);expect(rows).toEqual(before);
 });
 it('preserves another manager and their own hours alongside the one standing identity',async()=>{
  const rows=[assignment(),assignment({id:'other-shift',personId:'other-manager',person:'Another manager',position:'Manager on Duty',start:'13:00',end:'21:00'})],before=structuredClone(rows),root=await mount(component(rows));
  expect(identity(root)).toHaveLength(1);expect(identity(root,'other-manager')).toHaveLength(1);expect(shared(root)).toHaveLength(1);expect(text(root)).toContain('13:00–21:00');expect(text(root)).toContain('Another manager');expect(rows).toEqual(before);
 });
 it('retains every same-Person published occurrence without repeating the identity',async()=>{
  const root=await mount(component([assignment({end:'15:00'}),assignment({id:'later-shift',start:'17:00'})]));expect(identity(root)).toHaveLength(1);expect(shared(root)).toHaveLength(2);expect(text(root)).toContain('12:00–15:00');expect(text(root)).toContain('17:00–20:00');
 });
 it.each(['retained','draft','missing-hours','different-date'] as const)('does not present %s coverage as currently scheduled',async kind=>{
  const rows=[assignment(kind==='draft'?{status:'DRAFT'}:kind==='missing-hours'?{start:'',end:''}:kind==='different-date'?{date:'2026-11-12'}:{})],root=await mount(component(rows,'house',false,kind!=='retained'));
  expect(identity(root)).toHaveLength(1);expect(dots(root)).toHaveLength(0);if(kind==='retained')expect(text(root)).toContain('Last confirmed roster');
 });
 it('does not suppress an independent shift when the standing lookup is unavailable',async()=>{
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({error:'Unavailable'}),{status:503}));const root=await mount();expect(identity(root)).toHaveLength(1);expect(text(root)).toContain('Standing identities are unavailable');expect(root.root.findAllByProps({'data-dated-house-responsibility':true})).toHaveLength(1);expect(root.root.findAllByProps({'data-photo-context':'house-shift'})).toHaveLength(1);expect(text(root)).not.toContain('Published management coverage');
 });
 it('starts and expires only at the existing CDMX boundaries without another read or mutation',async()=>{
  vi.setSystemTime(new Date('2026-11-11T11:59:59-06:00'));const rows=[assignment()],before=structuredClone(rows),root=await mount(component(rows));expect(dots(root)).toHaveLength(0);
  await act(async()=>{vi.advanceTimersByTime(1000)});expect(dots(root)).toHaveLength(1);expect(identity(root)).toHaveLength(1);
  await act(async()=>{vi.advanceTimersByTime(8*60*60*1000)});expect(dots(root)).toHaveLength(0);expect(identity(root)).toHaveLength(1);expect(fetch).toHaveBeenCalledTimes(1);expect(rows).toEqual(before);
 });
 it('shows the same result after reopening and an independent authorized reader',async()=>{
  const one=await mount();expect(identity(one)).toHaveLength(1);await act(async()=>one.unmount());roots=[];auth.user={id:'manager-two',role:'General Manager'};const two=await mount(component([assignment()],'staff'));expect(identity(two)).toHaveLength(1);expect(shared(two)).toHaveLength(1);expect(dots(two)).toHaveLength(1);expect(fetch).toHaveBeenCalledTimes(2);
 });
 it.each(['denied','wrong-property','unverified'])('preserves %s restrictions',async kind=>{
  if(kind==='denied')auth.profile.permissions=[];if(kind==='wrong-property')auth.profile.properties=['other'];if(kind==='unverified')auth.verification='VERIFICATION_UNAVAILABLE';const root=await mount();expect(root.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();
 });
});
