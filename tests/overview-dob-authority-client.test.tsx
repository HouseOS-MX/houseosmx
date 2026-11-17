import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useOperationalOverview} from '@/components/OverviewOperationalSurface';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {FrontDeskDobCoverage} from '@/components/FrontDeskDobCoverage';
import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';
import {currentOverviewGuestFacts} from '@/domain/overview-guest-date';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import type {AccessProfile} from '@/config/access/permissions';
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';

const auth=vi.hoisted(()=>({id:'synthetic-owner',role:'Owner',permissions:'ALL' as AccessProfile['permissions'],properties:['8335835769864192'] as AccessProfile['properties'],verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:auth.id,role:auth.role,displayName:'Synthetic Owner'},profile:{id:'synthetic',mode:'ROLE',label:'Synthetic',permissions:auth.permissions,properties:auth.properties},verification:auth.verification})}));
const at=Date.parse('2026-10-28T21:07:29Z'),date='2026-10-28';
function coverage(populationAt=at):CurrentDobCoverage{return {expectedGuests:87,populationAvailable:true,populationComplete:false,profileRecords:81,profileMissing:6,dobKnown:69,dobUnknown:18,dobIdentifiedMissing:12,dobUnresolved:6,dobCoverageStatus:'AVAILABLE',coveragePct:69/87*100,birthdayAlertsComplete:false,sourceStatus:'PARTIAL',populationAsOf:new Date(populationAt).toISOString(),dobEvidenceAsOf:'2026-10-28T20:48:24Z',dobAttemptAsOf:'2026-10-28T20:48:24Z',sourceObservedPopulation:81,reconciliation:'CURRENT_PMS_MEMBERSHIP_WITH_RETAINED_DOB_EVIDENCE'};}
function payload(birthdayAt=at,populationAt=at){const v=overviewOperationalFixture({date,asOf:new Date(at).toISOString()});v.calendarDate=date;v.context.data={...v.context.data!,birthdayDate:date,birthdays:1,birthdaysTomorrow:2,birthdayActive:true,birthdayEvidence:{state:'INCOMPLETE',asOf:new Date(birthdayAt).toISOString(),detail:'Partial confirmed birthdays; incomplete profiles'},dobCoverage:coverage(populationAt)};return v;}
let view:ReactTestRenderer|undefined,last:ReturnType<typeof useOperationalOverview>,requests:string[],value:ReturnType<typeof payload>,finish:((r:Response)=>void)|undefined;
const profile=()=>({id:'synthetic',mode:'ROLE' as const,label:'Synthetic',permissions:auth.permissions,properties:auth.properties});
const subject=()=>({id:auth.id,role:auth.role as 'Owner'});
const Probe=({surface}:{surface:'house'|'staff'})=>{last=useOperationalOverview(surface);return null};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);auth.id='synthetic-owner';auth.role='Owner';auth.permissions='ALL';auth.properties=['8335835769864192'];auth.verification='AUTHENTICATED';requests=[];finish=undefined;value=payload();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const events=new EventTarget();Object.assign(events,{location:{origin:'http://house.test'},setTimeout,clearTimeout,setInterval,clearInterval});vi.stubGlobal('window',events);establishClientSecurity(subject(),profile());let loaded=false;vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>{const url=String(input);requests.push(url);if(url.startsWith('https://api.open-meteo.com/'))return Response.json({current:{temperature_2m:21,weather_code:0}});if(url.startsWith('/api/operations/staff-overview')){if(!loaded){loaded=true;return Response.json(value)}return new Promise<Response>(resolve=>{finish=resolve})}throw Error('Unexpected reader '+url)}));});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals()});
const mount=async(surface:'house'|'staff')=>act(async()=>{view=create(<Probe surface={surface}/>)});
const tick=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)});

describe.each(['house','staff'] as const)('%s independent expiry without a new response',surface=>{
 it('birthday expires first, then population expires without new source data',async()=>{value=payload(at-300000,at);await mount(surface);expect(last!.source.value?.context.data?.birthdays).toBe(1);await tick(300000);expect(last!.source.value?.context.data?.birthdays).toBe(1);await tick(1);expect(last!.source.value?.context.data?.birthdays).toBeNull();expect(last!.source.value?.context.data?.birthdayActive).toBe(false);expect(last!.source.value?.context.data?.dobCoverage?.dobKnown).toBe(69);await tick(299999);expect(last!.source.value?.context.data?.dobCoverage?.dobKnown).toBe(69);await tick(1);expect(last!.source.value?.context.data?.dobCoverage).toBeUndefined();expect(requests.filter(u=>u.startsWith('/api/operations/staff-overview'))).toHaveLength(2);expect(requests.filter(u=>/guest-intelligence|dob-missing|finance|parrot/.test(u))).toEqual([])});
 it('population expires first without extinguishing a confirmed birthday or extending either clock',async()=>{value=payload(at,at-300000);await mount(surface);await tick(300000);expect(last!.source.value?.context.data?.dobCoverage?.dobKnown).toBe(69);await tick(1);expect(last!.source.value?.context.data?.dobCoverage).toBeUndefined();expect(last!.source.value?.context.data?.birthdays).toBe(1);expect(last!.source.value?.context.data?.birthdayActive).toBe(true);await tick(300000);expect(last!.source.value?.context.data?.birthdays).toBeNull();expect(last!.source.value?.context.data?.birthdayActive).toBe(false)});
 it('rejects a late expired population even when its birthday timestamp is newer',async()=>{await mount(surface);await tick(600001);expect(last!.source.value?.context.data?.dobCoverage).toBeUndefined();const old=payload(at+600001,at);await act(async()=>finish!(Response.json(old)));expect(last!.source.value?.context.data?.birthdays).toBe(1);expect(last!.source.value?.context.data?.dobCoverage).toBeUndefined()});
 it.each(['permission','property','session'] as const)('clears retained population on %s revocation',async kind=>{await mount(surface);expect(last!.source.value?.context.data?.dobCoverage?.dobKnown).toBe(69);if(kind==='permission')auth.permissions=['STAFF_OVERVIEW_VIEW'];if(kind==='property')auth.properties=['OTHER'];if(kind==='session')auth.verification='UNAVAILABLE';establishClientSecurity(subject(),profile());await act(async()=>view!.update(<Probe surface={surface}/>));expect(last!.source.value?.context.data?.dobCoverage).toBeUndefined()});
});

it('House, Staff and released Front Desk retain identical canonical coverage under expired birthday evidence',()=>{
 const c=coverage(),v=currentOverviewGuestFacts(payload(at-600001),date,at),props={operatingDate:date,pms:null,pmsFailed:false,weather:null,weatherFailed:false,guestIntel:null,guestIntelFailed:true,workQueue:null,workQueueAttempted:true,workState:{},blockedUnitIDs:new Set<string>()};
 const shared=()=>renderToStaticMarkup(<TodayContextPanel {...props} canonicalEvidence evidence={v.context.data!}/>);
 const source={value:null,phase:'EXPIRED',coverage:frontDeskDobCoverage({date,guestDataCoverage:{dobCoverage:c}} as never,date,at),refreshFailed:false} as React.ComponentProps<typeof FrontDeskDobCoverage>['source'];
 const front=renderToStaticMarkup(<TodayContextPanel {...props} frontDeskBirthdayCoverage={<FrontDeskDobCoverage source={source} calendarDate={date}/>}/>);
 const initialRequests=requests.length;
 for(const html of [shared(),shared(),front]){expect(html).toContain('69/87 DOBs');expect(html).toContain('12 missing DOBs · 6 missing guest profiles');expect(html).toMatch(/incomplete/i);expect(html).not.toContain('flame');expect(html).not.toMatch(/guestName|birthDate|reservationID/)}
 expect(shared().match(/data-houseos-dob-cake=/g)).toHaveLength(1);expect(front.match(/data-frontdesk-dob-cake=/g)).toHaveLength(1);expect(requests).toHaveLength(initialRequests);
});
