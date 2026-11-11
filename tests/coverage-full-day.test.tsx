import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {coverageSchedule,coverageScheduledNow} from '@/domain/house-coverage';
import type {ScheduleAssignment} from '@/domain/tools';
import type {StaffCoverage} from '@/domain/staff-overview';
const auth=vi.hoisted(()=>({profile:{permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({...auth,user:{id:'synthetic'}})}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name,nameSuffix}:any)=><span>{name}{nameSuffix}</span>}));
vi.mock('@/components/StandingResponsibilities',()=>({StandingResponsibilities:({render}:any)=>render({oversight:null,house:<div>Tanya · standing responsibility</div>,night:<div><b>Jose Luis</b></div>,feedback:null})}));
import {HouseCoverage} from '@/components/HouseCoverage';
const date='2026-11-11';
const shift=(id:string,start:string,end:string,patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({id,date,function:'Front Desk',position:'Team',person:id,personId:id,start,end,location:'Apapacho',status:'PUBLISHED',...patch});
const rows=[shift('overnight','23:00','07:00',{date:'2026-11-10',endDate:date,notes:'Apoyo'}),shift('ended','00:00','04:00'),shift('current','05:00','12:00'),shift('future','12:00','18:00'),shift('last','18:00','23:00'),shift('midnight-ending','22:00','00:00',{date:'2026-11-10',endDate:date}),shift('draft','05:00','12:00',{status:'DRAFT'}),shift('tomorrow','05:00','12:00',{date:'2026-11-12'})];
const project=():StaffCoverage=>({scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule({scheduleAssignments:rows},date)});
const view=(currentSource=true,data=project(),surface:'house'|'staff'='house')=>renderToStaticMarkup(<HouseCoverage operatingDate={date} currentSource={currentSource} projection={data} surface={surface} assignments={[]} scheduleStatus="PUBLISHED"/>);
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-11T06:00:00-06:00'));auth.profile={permissions:'ALL',properties:['8335835769864192']};auth.verification='AUTHENTICATED';});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

describe('complete CDMX calendar-day published roster',()=>{
 it.each(['house','staff'] as const)('shows every authorized %s shift exactly once, including past/current/future and overnight, without changing source records',surface=>{
  const before=structuredClone(rows),data=project(),html=view(true,data,surface);
  expect(data.shifts.map(r=>r.id).sort()).toEqual(['overnight','ended','current','future','last'].sort());
  for(const row of data.shifts)expect(html.match(new RegExp(`data-coverage-shift="${row.id}"`,'g'))).toHaveLength(1);
  expect(html).not.toMatch(/other dated|data-coverage-shift="(?:midnight-ending|draft|tomorrow)"/);
  expect(html).toContain('2026-11-10 · 23:00–07:00');expect(html).toContain('Apoyo');expect(html).toContain('Ended');expect(html).toContain('Next scheduled');
  expect(html.match(/aria-label="Scheduled now"/g)).toHaveLength(2);expect(rows).toEqual(before);
 });
 it('uses the same complete date-touch projection for the Front Desk legacy caller',()=>{
  const html=renderToStaticMarkup(<HouseCoverage operatingDate={date} currentSource assignments={rows} scheduleStatus="PUBLISHED"/>);
  for(const id of ['overnight','ended','current','future','last'])expect(html).toContain(`data-coverage-shift="${id}"`);
  expect(html).not.toContain('data-coverage-shift="midnight-ending"');
 });
 it('does not hide another scheduled department or duplicate a management position across two departments',()=>{
  const projected=coverageSchedule({scheduleAssignments:[shift('maintenance','08:00','16:00',{function:'Maintenance'}),shift('manager','08:00','16:00',{position:'Manager on Duty'})]},date);
  const html=view(true,{scope:'PROPERTY',...projected});for(const id of ['maintenance','manager'])expect(html.match(new RegExp(`data-coverage-shift="${id}"`,'g'))).toHaveLength(1);
 });
 it('keeps retained and mismatched-date rosters visible without a current green-dot or attendance claim',()=>{
  const retained=view(false);expect(retained).toContain('Last confirmed roster');expect(retained).toContain('data-coverage-shift="current"');expect(retained).not.toContain('aria-label="Scheduled now"');
  vi.setSystemTime(new Date('2026-11-12T06:00:00-06:00'));const old=view();expect(old).toContain('Current shift status is not established');expect(old).toContain('data-coverage-shift="current"');expect(old).not.toContain('aria-label="Scheduled now"');
 });
 it('does not widen a scoped roster or establish a shift for standing Tanya or Jose Luis',()=>{
  const data:StaffCoverage={scope:'OWN',shifts:[project().shifts.find(r=>r.id==='current')!]};
  auth.profile.permissions=['SCHEDULE_OWN_VIEW'];const html=view(true,data);expect(html).toContain('data-coverage-shift="current"');expect(html).not.toContain('overnight');expect(html).not.toContain('Tanya');
  auth.profile.permissions='ALL';const empty=view(true,{scope:'PROPERTY',shifts:[]});expect(empty).toContain('Tanya');expect(empty).toContain('Jose Luis');expect(empty).toContain('Schedule not set');expect(empty).not.toContain('aria-label="Scheduled now"');
 });
 it.each(['denied','unverified','wrong-property'])('fails closed for %s without starting a status clock',kind=>{
  if(kind==='denied')auth.profile.permissions=[];if(kind==='unverified')auth.verification='VERIFICATION_UNAVAILABLE';if(kind==='wrong-property')auth.profile.properties=['other'];expect(view()).toBe('');
 });
});

describe('scheduled-now interval evidence',()=>{
 const row=()=>project().shifts.find(r=>r.id==='current')!;
 it.each([
  ['2026-11-11T04:59:59-06:00',false],['2026-11-11T05:00:00-06:00',true],['2026-11-11T11:59:59-06:00',true],['2026-11-11T12:00:00-06:00',false]
 ])('uses exact existing interval boundaries at %s, ignoring a stale active flag',(at,want)=>{expect(coverageScheduledNow({...row(),active:!want},date,true,new Date(at))).toBe(want)});
 it.each([{date:undefined},{start:''},{end:''},{start:'24:00'},{endDate:'2026-11-12'}])('rejects incomplete/invalid interval %j',patch=>{expect(coverageScheduledNow({...row(),...patch},date,true)).toBe(false)});
 it('rejects unavailable and mismatched-date source evidence',()=>{expect(coverageScheduledNow(row(),date,false)).toBe(false);expect(coverageScheduledNow(row(),'2026-11-10',true)).toBe(false)});
 it('updates at the next shift boundary and on focus, without a polling loop, provider call or assignment mutation',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const listeners=new Map<string,()=>void>();
  vi.stubGlobal('window',{addEventListener:(key:string,fn:()=>void)=>listeners.set(key,fn),removeEventListener:(key:string)=>listeners.delete(key)});
  vi.stubGlobal('document',{addEventListener:vi.fn(),removeEventListener:vi.fn()});vi.stubGlobal('fetch',vi.fn());
  const data:StaffCoverage={scope:'PROPERTY',shifts:[row()]},before=structuredClone(data);let root:ReactTestRenderer;
  vi.setSystemTime(new Date('2026-11-11T11:59:59-06:00'));
  await act(async()=>{root=create(<HouseCoverage operatingDate={date} projection={data} currentSource assignments={[]} scheduleStatus="PUBLISHED"/>)});
  expect(root!.root.findAllByProps({'aria-label':'Scheduled now'})).toHaveLength(1);expect(vi.getTimerCount()).toBe(1);
  await act(async()=>{vi.advanceTimersByTime(1000)});expect(root!.root.findAllByProps({'aria-label':'Scheduled now'})).toHaveLength(0);
  vi.setSystemTime(new Date('2026-11-11T10:00:00-06:00'));await act(async()=>listeners.get('focus')?.());expect(root!.root.findAllByProps({'aria-label':'Scheduled now'})).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();expect(data).toEqual(before);await act(async()=>root!.unmount());expect(vi.getTimerCount()).toBe(0);expect(listeners.size).toBe(0);
 });
 it('supports non-DOM component rendering without assuming a browser document or optional window event methods',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{});vi.stubGlobal('document',undefined);let root:ReactTestRenderer;
  await act(async()=>{root=create(<HouseCoverage operatingDate={date} projection={project()} currentSource assignments={[]} scheduleStatus="PUBLISHED"/>)});
  expect(root!.root.findAllByProps({'aria-label':'Scheduled now'})).toHaveLength(2);await act(async()=>root!.unmount());expect(vi.getTimerCount()).toBe(0);
 });
});
