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
import {HouseProgrammingPanel} from '@/components/HouseTodayPanels';
import {coverageSchedule} from '@/domain/house-coverage';
const property='8335835769864192',date='2026-10-27';
const assignment=(id:string,fn:ScheduleAssignment['function'],start='07:00',end='21:00'):ScheduleAssignment=>({id,date,function:fn,position:fn==='Management'?'House Lead':'Team',person:id,personId:id,start,end,location:'Apapacho',status:'PUBLISHED'});
const rows=[assignment('Lead','Management'),assignment('Desk one','Front Desk'),assignment('Desk two','Front Desk'),assignment('Later desk','Front Desk','21:00','23:00'),assignment('Cleaner','Cleaning'),assignment('Bartender','Bar'),assignment('Activity host','Activities','21:00','23:00'),assignment('Night staff','Night','23:00','07:00')];
const markup=(assignments=rows)=>renderToStaticMarkup(<HouseCoverage currentSource operatingDate={date} assignments={assignments} scheduleStatus="PUBLISHED"/>);
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-27T20:00:00Z'));m.profile={id:'owner',label:'Owner',mode:'ROLE',permissions:'ALL',properties:[property]};m.verification='AUTHENTICATED';});
afterEach(()=>vi.useRealTimers());
describe('Shared canonical House coverage',()=>{
 it.each(['house','staff'] as const)('%s distinguishes a saved Calendar owner from the absence of a published Activities shift',surface=>{
  const calendar={id:'activity',date,type:'ACTIVITY',status:'PUBLISHED',title:'Fixture activity',start:'20:00',end:'23:00',location:'Rooftop',owner:'Calendar lead'};
  const saved={calendarEvents:[calendar],eventPlans:[],scheduleAssignments:[{...assignment('Calendar lead','Management','12:00','20:00'),position:'House responsible'},{...assignment('Unpublished host','Activities','20:00','23:00'),status:'DRAFT'},{...assignment('Other day host','Activities','20:00','23:00'),date:'2026-10-28'}]} as any,before=structuredClone(saved);
  const programming=renderToStaticMarkup(<HouseProgrammingPanel tools={saved} operatingDate={date} eventPreflight={{}}/>);
  const coverage=renderToStaticMarkup(<HouseCoverage surface={surface} currentSource projection={{scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(saved,date)}} operatingDate={date} assignments={[]} scheduleStatus="PUBLISHED"/>);
  const activityRow=coverage.split('data-coverage-department="Activities"')[1].split('data-coverage-department=')[0];
  expect(programming).toContain('Activity owner · Calendar');expect(programming).toContain('Calendar lead');expect(programming).toContain('20:00–23:00');
  expect(activityRow).toContain('Activities staffing');expect(activityRow).toContain('No published Activities shift');expect(activityRow).not.toContain('Calendar lead');expect(activityRow).not.toContain('Unpublished host');expect(activityRow).not.toContain('Other day host');expect(saved).toEqual(before);
 });
 it.each(['house','staff'] as const)('%s preserves a different published host, exact shift and linked activity without substituting the Calendar owner',surface=>{
  const saved={calendarEvents:[{id:'activity',date,type:'ACTIVITY',status:'PUBLISHED',title:'Fixture activity',start:'20:00',end:'23:00',location:'Rooftop',owner:'Calendar lead'}],eventPlans:[],scheduleAssignments:[{...assignment('Published host','Activities','20:00','23:00'),activityId:'activity'}]} as any,before=structuredClone(saved);
  const programming=renderToStaticMarkup(<HouseProgrammingPanel tools={saved} operatingDate={date} eventPreflight={{}}/>);
  const coverage=renderToStaticMarkup(<HouseCoverage surface={surface} currentSource projection={{scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(saved,date)}} operatingDate={date} assignments={[]} scheduleStatus="PUBLISHED"/>);
  expect(programming).toContain('Calendar lead');expect(programming).not.toContain('Published host');expect(coverage).toContain('Published host');expect(coverage).toContain('20:00–23:00');expect(coverage).toContain('data-coverage-shift="Published host"');expect(coverage).not.toContain('Calendar lead');expect(coverage).not.toContain('No published Activities shift');expect(saved).toEqual(before);
 });
 it('preserves unavailable and restricted programming instead of inferring staffing or revealing an owner',()=>{
  const unavailable=renderToStaticMarkup(<HouseProgrammingPanel rows={null} operatingDate={date} eventPreflight={{}} calendarAccess={false}/>);
  expect(unavailable).toContain('House programming unavailable');expect(unavailable).not.toContain('Activity owner · Calendar');expect(unavailable).not.toContain('/tools/calendar');
  m.profile!.permissions=['HOUSE_COVERAGE_VIEW'];const coverage=markup();expect(coverage).toContain('Full House coverage is unavailable');expect(coverage).not.toContain('data-coverage-department="Activities"');expect(coverage).not.toContain('No published Activities shift');
 });
 it('preserves the five compact coverage cells, simultaneous people, hours, future states, standing responsibilities in one compact block',()=>{const html=markup();for(const name of ['Lead','Desk one','Desk two','Cleaner','Bartender','Activity host','Night staff','Overall operational oversight','Front Desk responsibility','Bar responsibility','Open Schedule'])expect(html).toContain(name);expect(html).not.toContain('published assignments for');expect(html).not.toContain('Link Person');expect(html).toContain('Scheduled now');expect(html).toContain('Next scheduled');expect(html).toContain('07:00–21:00');expect(html).toContain('Later desk');});
 it('does not turn draft, other-date or missing shifts into attendance',()=>{const html=markup([{...rows[0],status:'DRAFT'},{...rows[1],date:'2026-10-26'}]);expect(html).toContain('No published assignment');expect(html.split('<details')[0]).not.toContain('Desk one');expect(html.split('<details')[0]).not.toContain('Scheduled now');});
 it('retains overnight assignments using existing canonical schedule rules',()=>{vi.setSystemTime(new Date('2026-10-27T12:00:00Z'));const html=markup([{...rows[0],date:'2026-10-26',start:'23:00',end:'07:00',endDate:date}]);expect(html).toContain('Lead');expect(html).toContain('Scheduled now');});
 it.each(['Reception','Front Desk Lead'] as const)('%s cannot mistake scoped schedule data for the complete property roster',role=>{m.profile={id:role,label:role,mode:'ROLE',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:[property]};const html=markup();expect(html).toContain('Full House coverage is unavailable');expect(html).not.toContain('Desk two');expect(html).not.toContain('8 published assignments');expect(html).toContain('Open Schedule');});
 it('preserves the server roster projection rather than granting full coverage to Reception',()=>{const p={...m.profile!,permissions:expandPermissionCompatibility(rolePermissions.Reception)};const data=projectToolsState({scheduleAssignments:rows,people:[{id:'Desk one',name:'Desk one',primaryFunction:'Front Desk',functions:['Front Desk'],active:true,authUserId:'user-a',userCode:'02'}]},p,{id:'user-a',userCode:'02'}) as any;expect(data.scheduleAssignments.map((a:any)=>a.id)).toEqual(['Desk one']);});
 it.each(['wrong-property','unverified','no-coverage'] as const)('does not display identities for %s',kind=>{if(kind==='wrong-property')m.profile!.properties=['other'];if(kind==='unverified')m.verification='VERIFICATION_UNAVAILABLE';if(kind==='no-coverage')m.profile!.permissions=['TOOLS_SCHEDULE'];expect(markup()).toBe('');});
 it('retains standing read access without offering Schedule navigation or trusting an unscoped roster',()=>{m.profile!.permissions=['HOUSE_COVERAGE_VIEW'];const html=markup();expect(html).toContain('Overall operational oversight');expect(html).toContain('Full House coverage is unavailable');expect(html).not.toContain('Desk two');expect(html).not.toContain('href="/tools/schedule"');});
});

