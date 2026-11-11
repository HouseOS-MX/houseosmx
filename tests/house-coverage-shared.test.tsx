import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import type {ScheduleAssignment} from '@/domain/tools';
import {projectToolsState} from '@/server/scoped-tools-access';
const m=vi.hoisted(()=>({profile:null as AccessProfile|null,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({...m,user:{id:'user-a',role:'Owner'}})}));
vi.mock('@/components/StandingResponsibilities',()=>({StandingResponsibilities:({className,render}:any)=>render?render({oversight:<div>Overall operational oversight · Front Desk responsibility · Bar responsibility</div>,house:<div>Responsible for house · Not confirmed</div>,feedback:null}):<div className={className}>Overall operational oversight · Front Desk responsibility · Bar responsibility</div>}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name,nameSuffix}:any)=><span>{name}{nameSuffix}</span>}));
import {HouseCoverage} from '@/components/HouseCoverage';
const property='8335835769864192',date='2026-10-27';
const assignment=(id:string,fn:ScheduleAssignment['function'],start='07:00',end='21:00'):ScheduleAssignment=>({id,date,function:fn,position:fn==='Management'?'House Lead':'Team',person:id,personId:id,start,end,location:'Apapacho',status:'PUBLISHED'});
const rows=[assignment('Lead','Management'),assignment('Desk one','Front Desk'),assignment('Desk two','Front Desk'),assignment('Later desk','Front Desk','21:00','23:00'),assignment('Cleaner','Cleaning'),assignment('Bartender','Bar'),assignment('Activity host','Activities','21:00','23:00'),assignment('Night staff','Night','23:00','07:00')];
const markup=(assignments=rows)=>renderToStaticMarkup(<HouseCoverage currentSource operatingDate={date} assignments={assignments} scheduleStatus="PUBLISHED"/>);
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-27T20:00:00Z'));m.profile={id:'owner',label:'Owner',mode:'ROLE',permissions:'ALL',properties:[property]};m.verification='AUTHENTICATED';});
afterEach(()=>vi.useRealTimers());
describe('Shared canonical House coverage',()=>{
 it('preserves the five compact coverage cells, simultaneous people, hours, future states, standing responsibilities in one compact block',()=>{const html=markup();for(const name of ['Lead','Desk one','Desk two','Cleaner','Bartender','Activity host','Night staff','Overall operational oversight','Front Desk responsibility','Bar responsibility','Open Schedule'])expect(html).toContain(name);expect(html).not.toContain('published assignments for');expect(html).not.toContain('Link Person');expect(html).toContain('Scheduled now');expect(html).toContain('Next scheduled');expect(html).toContain('07:00–21:00');expect(html).toContain('Later desk');});
 it('does not turn draft, other-date or missing shifts into attendance',()=>{const html=markup([{...rows[0],status:'DRAFT'},{...rows[1],date:'2026-10-26'}]);expect(html).toContain('No published assignment');expect(html.split('<details')[0]).not.toContain('Desk one');expect(html.split('<details')[0]).not.toContain('Scheduled now');});
 it('retains overnight assignments using existing canonical schedule rules',()=>{vi.setSystemTime(new Date('2026-10-27T12:00:00Z'));const html=markup([{...rows[0],date:'2026-10-26',start:'23:00',end:'07:00',endDate:date}]);expect(html).toContain('Lead');expect(html).toContain('Scheduled now');});
 it.each(['Reception','Front Desk Lead'] as const)('%s cannot mistake scoped schedule data for the complete property roster',role=>{m.profile={id:role,label:role,mode:'ROLE',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:[property]};const html=markup();expect(html).toContain('Full House coverage is unavailable');expect(html).not.toContain('Desk two');expect(html).not.toContain('8 published assignments');expect(html).toContain('Open Schedule');});
 it('preserves the server roster projection rather than granting full coverage to Reception',()=>{const p={...m.profile!,permissions:expandPermissionCompatibility(rolePermissions.Reception)};const data=projectToolsState({scheduleAssignments:rows,people:[{id:'Desk one',name:'Desk one',primaryFunction:'Front Desk',functions:['Front Desk'],active:true,authUserId:'user-a',userCode:'02'}]},p,{id:'user-a',userCode:'02'}) as any;expect(data.scheduleAssignments.map((a:any)=>a.id)).toEqual(['Desk one']);});
 it.each(['wrong-property','unverified','no-coverage'] as const)('does not display identities for %s',kind=>{if(kind==='wrong-property')m.profile!.properties=['other'];if(kind==='unverified')m.verification='VERIFICATION_UNAVAILABLE';if(kind==='no-coverage')m.profile!.permissions=['TOOLS_SCHEDULE'];expect(markup()).toBe('');});
 it('retains standing read access without offering Schedule navigation or trusting an unscoped roster',()=>{m.profile!.permissions=['HOUSE_COVERAGE_VIEW'];const html=markup();expect(html).toContain('Overall operational oversight');expect(html).toContain('Full House coverage is unavailable');expect(html).not.toContain('Desk two');expect(html).not.toContain('href="/tools/schedule"');});
});

