import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {positions,rolePermissions,hasPermission,type AccessProfile,type Position} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {useFrontDeskBirthdays} from '@/lib/use-front-desk-birthdays';
import type {BirthdaySnapshot} from '@/domain/front-desk-birthdays';
const auth=vi.hoisted(()=>({id:'SYNTHETIC',role:'Owner' as Position,permissions:'ALL' as AccessProfile['permissions'],properties:['8335835769864192'],verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:auth.id,role:auth.role},profile:{id:'SYN',mode:'ROLE',permissions:auth.permissions,properties:auth.properties},verification:auth.verification})}));
const at=Date.parse('2026-10-28T18:00:00Z'),date='2026-10-28';
const row=(stamp=at):BirthdaySnapshot=>({ok:true,date,birthdays:[],upcomingBirthdays:[{reservationID:'SYN-R',guestID:'SYN-G',guestName:'SYNTHETIC BIRTHDAY',birthDate:'2000-10-29',birthdayDate:'2026-10-29',birthdayInDays:1,birthdayToday:false}] as never,birthdayHorizonDays:7,dobSync:{status:'PARTIAL',lastConfirmedAt:new Date(stamp).toISOString(),quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0},roster:{status:'PARTIAL'}}},guestDataCoverage:{birthdayAlertsComplete:false,populationComplete:false}});
let tree:ReactTestRenderer|undefined,value:ReturnType<typeof useFrontDeskBirthdays>;
function Probe(){value=useFrontDeskBirthdays(date);return <span>{value.phase}:{value.value?.upcomingBirthdays.length??'unknown'}:{value.lastConfirmed?.upcomingBirthdays.length??'none'}</span>}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);auth.id='SYNTHETIC';auth.role='Owner';auth.permissions='ALL';auth.properties=['8335835769864192'];auth.verification='AUTHENTICATED';vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval});vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{const c=new AbortController();setTimeout(()=>c.abort(new DOMException('Synthetic deadline','TimeoutError')),ms);return c.signal})});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.restoreAllMocks();vi.useRealTimers();vi.unstubAllGlobals()});
const mount=async()=>{await act(async()=>{tree=create(<Probe/>)});};
const advance=async(ms:number)=>{await act(async()=>{await vi.advanceTimersByTimeAsync(ms)})};
describe('retained recovery independent of expensive full delivery',()=>{
 for(const seconds of [30,43,45,47,60])for(const warm of [false,true])it(`${warm?'warm':'cold'} source ${seconds}s recovers persisted facts without another enrichment`,async()=>{
  let canonical:BirthdaySnapshot|null=warm?row(at-600001):null,fullRequests=0,sourceAttempts=0;
  const fetch=vi.fn((url:string,init:RequestInit)=>{
   if(url.includes('retained'))return Promise.resolve(Response.json(canonical?{...canonical,retained:true}:{ok:false},{status:canonical?200:404}));
   if(!fullRequests++){sourceAttempts++;setTimeout(()=>{canonical=row()},seconds*1000)}
   return new Promise<Response>((resolve,reject)=>{init.signal?.addEventListener('abort',()=>reject(init.signal!.reason),{once:true});setTimeout(()=>{if(!init.signal?.aborted)resolve(Response.json(row()))},seconds*1000)});
  });vi.stubGlobal('fetch',fetch);await mount();
  if(warm){expect(value.phase).toBe('EXPIRED');expect(value.value).toBeNull();expect(value.lastConfirmed?.upcomingBirthdays).toHaveLength(1)}
  await advance(60001);expect(value.value?.upcomingBirthdays).toHaveLength(1);expect(value.confirmedAt).toBe(new Date(at).toISOString());expect(value.phase).not.toBe('EXPIRED');expect(fetch.mock.calls.filter(([url])=>url.includes('retained'))).toHaveLength(2);expect(sourceAttempts).toBe(1);expect(fullRequests).toBeLessThanOrEqual(2);
 });
 it('continues retained reads while an expensive full request remains pending',async()=>{let n=0;vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json({...row(at+(n++?60000:0)),retained:true})):new Promise(()=>{})));await mount();await advance(60000);expect(value.confirmedAt).toBe(new Date(at+60000).toISOString())});
 it('clears positive and expired obligations on permission denial',async()=>{let deny=false;vi.stubGlobal('fetch',vi.fn(async()=>Response.json(deny?{ok:false}:row(),{status:deny?403:200})));await mount();expect(value.value).not.toBeNull();deny=true;await advance(60000);expect(value.value).toBeNull();expect(value.lastConfirmed).toBeFalsy();expect(value.message).toContain('authorized')});
 it.each(positions)('preserves the existing birthday-read boundary for %s',async role=>{auth.role=role;auth.permissions=expandPermissionCompatibility(rolePermissions[role]);const profile={permissions:auth.permissions,properties:auth.properties} as AccessProfile,allowed=hasPermission(profile,'GUEST_VIEW')&&hasPermission(profile,'GUEST_MOMENTS_VIEW');const fetch=vi.fn(async(_url:string)=>Response.json(row()));vi.stubGlobal('fetch',fetch);await mount();if(allowed){expect(fetch).toHaveBeenCalled();expect(value.value?.upcomingBirthdays).toHaveLength(1)}else{if(hasPermission(profile,'GUEST_VIEW')){expect(fetch).toHaveBeenCalledTimes(1);expect(fetch.mock.calls[0][0]).toContain('view=retained&projection=country-context')}else expect(fetch).not.toHaveBeenCalled();expect(value.phase).toBe('RESTRICTED');expect(value.lastConfirmed).toBeNull()}});
 it.each(['property','permission','verification','sign-out'])('masks both current and retained identity immediately after %s change',async kind=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json(row(at-600001))));await mount();expect(value.lastConfirmed?.upcomingBirthdays).toHaveLength(1);if(kind==='property')auth.properties=['OTHER'];else if(kind==='permission')auth.permissions=[];else auth.verification=kind==='sign-out'?'CONFIRMED_UNAUTHENTICATED':'VERIFICATION_UNAVAILABLE';await act(async()=>tree!.update(<Probe/>));expect(value.value).toBeNull();expect(value.lastConfirmed).toBeNull();expect(value.phase).toBe('RESTRICTED')});
});
