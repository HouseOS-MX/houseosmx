import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import OverviewPage from '@/app/operations/overview/page';
import {OverviewSectionState} from '@/components/OverviewOperationalSurface';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';

const mocks=vi.hoisted(()=>({profile:null as AccessProfile|null,assignments:[] as Array<Record<string,string>>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile,user:{id:'synthetic-reader',role:'Owner'},verification:'AUTHENTICATED'} )}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-10-19',exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:mocks.assignments,scheduleStatus:'PUBLISHED'}})}));
vi.mock('@/lib/use-overview-source',async importOriginal=>({...await importOriginal<typeof import('@/lib/use-overview-source')>(),useOverviewSource:({url}:{url:string})=>({value:url.startsWith('/api/operations/staff-overview')?overviewOperationalFixture({date:'2026-10-19',assignments:mocks.assignments}):null,state:'CURRENT',latestAttempt:'SUCCESS'})}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'UNAVAILABLE'}})}));
vi.mock('@/components/OverviewFinancialPulses',()=>({useOverviewFinancialPulse:()=>({}),OverviewHeroRevenuePulses:()=>null,OverviewFinancialPulses:()=>createElement('div',{'data-testid':'automated-financial-pulses'},'Cloudbeds + Parrot reporting')}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=>createElement('a',props,children)}));

beforeEach(()=>{vi.stubGlobal('React',React);vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-19T18:00:00Z'));mocks.profile={id:'synthetic-owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'};mocks.assignments=[{id:'synthetic-shift',date:'2026-10-19',function:'Front Desk',position:'Reception',person:'Michael',start:'00:00',end:'23:59',location:'Apapacho',status:'PUBLISHED'}];});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const coverage=()=>{
 const html=renderToStaticMarkup(createElement(OverviewPage));
 const section=[...html.matchAll(/<section\b[^>]*>[\s\S]*?<\/section>/g)].map(x=>x[0]).find(x=>x.includes('<h3>House coverage</h3>'));
 expect(section).toBeDefined();return{html,section:section!};
};
describe('Overview current area responsibilities',()=>{
 it('retains both simultaneous people, their times and upcoming coverage without losing unassigned areas',()=>{
  mocks.assignments=[
   {...mocks.assignments[0],person:'Avery Reed',start:'07:00',end:'14:00'},
   {...mocks.assignments[0],id:'synthetic-second',person:'Sam Rivera',start:'11:00',end:'16:00'},
   {...mocks.assignments[0],id:'synthetic-next',function:'Bar',person:'Jordan Lee',start:'17:00',end:'23:00'},
  ];
  const {section}=coverage();
  for(const name of ['Avery Reed','Sam Rivera','Jordan Lee'])expect(section).toContain(name);
  expect(section).toContain('07:00–14:00');expect(section).toContain('11:00–16:00');
  expect(section).toContain('17:00–23:00');
  expect(section).toContain('Next scheduled');expect(section).toContain('Not confirmed');
  expect(section).not.toMatch(/\d+ published assignments? for/);
  expect(section.split('<details')[0].match(/aria-label="Initials for (Avery Reed|Sam Rivera)"/g)).toHaveLength(2);
 });
 it('keeps every unassigned responsibility explicit without fabricating a person or avatar',()=>{
  mocks.assignments=[];
  const {section,html}=coverage(),shiftStrip=section.split('data-coverage-group="house"')[1].split('data-coverage-group="cleaning"')[0];
  expect(shiftStrip.match(/No published assignment<\/small>/g)).toHaveLength(2);expect(shiftStrip.match(/No published Activities shift<\/small>/g)).toHaveLength(1);expect(shiftStrip).toContain('Schedule not set');expect(shiftStrip.match(/<span>Night<\/span>/g)).toHaveLength(1);expect(shiftStrip.match(/data-standing-responsibility="night"/g)).toHaveLength(1);expect(shiftStrip).not.toContain('<span>Night guard</span>');expect(shiftStrip).toContain('Not confirmed');
  const night=shiftStrip.match(/<div data-standing-responsibility="night">([\s\S]*?)<\/div>/)?.[1];expect(night).toBeDefined();expect(night).not.toContain('Link Person');expect(night).not.toContain('<select');
  expect(shiftStrip).not.toContain('aria-label="Initials for');
  const maintenance=shiftStrip.split('data-coverage-department="Maintenance"')[1];expect(maintenance).toContain('Samuel');expect(maintenance).toContain('surface=PEOPLE');expect(maintenance).toContain('Schedule not set');expect(maintenance).not.toContain('data-coverage-shift');expect(maintenance).not.toContain('No published assignment');
  for(const title of ['Responsible for house','Front Desk','Bar','Activities','Night','Maintenance'])expect(shiftStrip).toContain(title);
  const departments=[...shiftStrip.matchAll(/data-coverage-department="([^"]+)"/g)].map(match=>match[1]);expect(departments).toEqual(['Front Desk','Bar','Activities','Night','Maintenance']);
  expect(shiftStrip).not.toContain('<span>Cleaning</span>');expect(html).toContain('Cleaning coverage</h4>');
  expect(section).not.toMatch(/\d+ published assignments? for/);
 });
 it('removes Financial Reporting ownership while retaining the three unrelated oversight responsibilities',()=>{
  const {html,section:card}=coverage(),section=card.split('data-coverage-group="oversight"')[1].split('data-coverage-group="house"')[0];
  for(const [title,name] of [['Overall operational oversight','Deanna'],['Front Desk responsibility','Michael'],['Bar responsibility','Jorge']]){
   const card=section.match(new RegExp(`<div[^>]*><span>${title}</span><b>([\\s\\S]*?)</b>`));
   expect(card).not.toBeNull();expect(card![1]).toContain(`>${name}</span>`);
   expect(card![1]).toContain(`aria-label="Initials for ${name}"`);
   expect(card![1]).not.toContain('<img'); // No inferred Person/photo for retained labels.
  }
  expect(section).not.toMatch(/Financial reporting/i);
  expect(html).toContain('standing responsibilities · not shift attendance');
 });
 it('retains Michael’s published Front Desk shift, Schedule navigation and independent financial reporting',()=>{
  const {html,section}=coverage();
  expect(section).toMatch(/Front Desk[\s\S]*Michael/);
  expect(section).toContain('href="/tools/schedule"');
  expect(section).not.toMatch(/\d+ published assignments? for/);
  expect(html).toContain('data-testid="automated-financial-pulses"');
 });
 it('retains existing House coverage visibility permissions without gating automated financial reporting on a human assignment',()=>{
  mocks.profile={...mocks.profile!,permissions:['FINANCIAL_HISTORY']};
  const html=renderToStaticMarkup(createElement(OverviewPage));
  expect(html).not.toContain('<h3>House coverage</h3>');
  expect(html).not.toContain('Overall operational oversight');
  expect(html).not.toContain('Front Desk responsibility');
  expect(html).not.toContain('Bar responsibility');
  expect(html).toContain('data-testid="automated-financial-pulses"');
 });
});

it('uses one compact coverage card with three ordered groups and no inline identity or verbose source footer',()=>{const {section}=coverage();expect(section.match(/data-coverage-group=/g)).toHaveLength(3);expect(section).not.toContain('Link Person');expect(section).not.toContain('<select');expect(section).not.toContain('Published canonical Schedule');expect(section).not.toMatch(/\d+ published assignments? for/);expect(section).toContain('Open Schedule');});
it('hides only confirmed coverage metadata and retains original timestamps and non-current source warnings',()=>{const asOf='2026-10-19T17:30:00Z',source='Published canonical Schedule',section={state:'CURRENT' as const,asOf,source,data:null};expect(renderToStaticMarkup(<OverviewSectionState compact section={section}/>)).toBe('');expect(renderToStaticMarkup(<OverviewSectionState section={section}/>)).toContain(source);for(const state of ['LAST_CONFIRMED','INCOMPLETE','UNAVAILABLE','RESTRICTED'] as const){const html=renderToStaticMarkup(<OverviewSectionState compact section={{...section,state}}/>);expect(html).toContain('data-source-state="'+state+'"');expect(html).toContain(asOf);}expect(renderToStaticMarkup(<OverviewSectionState compact section={{...section,state:'UNAVAILABLE'}}/>)).toContain('Coverage unavailable');expect(renderToStaticMarkup(<OverviewSectionState compact section={undefined}/>)).toContain('Reading authorized operational sources');});
