import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {accommodationPerformanceValues,type AccommodationPerformance} from '@/domain/accommodation-performance';
import {accommodationMoney,accommodationOverviewMetrics} from '@/components/AccommodationPerformance';
import {overviewAccommodation,overviewAccommodationPayload,overviewDate,overviewYesterday,overviewDorm,overviewPrivate,overviewFinance,overviewManagement,overviewParrot} from './helpers/overview-accommodation-fixture';
import OverviewPage from '@/app/operations/overview/page';

const mocks=vi.hoisted(()=>({payload:null as ReturnType<typeof overviewAccommodationPayload>|null,failed:false}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{id:'synthetic-owner',label:'Owner',mode:'USER',properties:'ALL',permissions:'ALL'},user:{id:'synthetic-owner',role:'Owner'},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-10-21',exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],scheduleStatus:'PUBLISHED'}})}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'UNAVAILABLE'}})}));
vi.mock('@/lib/use-overview-source',async importOriginal=>({...await importOriginal<typeof import('@/lib/use-overview-source')>(),useOverviewSource:({url}:{url:string})=>{
 const value=url.startsWith('/api/operations/staff-overview')?overviewOperationalFixture({date:overviewDate,retained:mocks.failed}):url==='/api/reports/accommodation-performance'?mocks.payload:url.endsWith('/finance')?overviewFinance:url.endsWith('/management')?overviewManagement:url==='/api/integrations/parrot/yesterday'?overviewParrot:null;
 return {value,state:mocks.failed&&url==='/api/reports/accommodation-performance'?'LAST_CONFIRMED':value?'CURRENT':'UNAVAILABLE',latestAttempt:value?{outcome:'SUCCESS'}:null,confirmedAt:'2026-10-21T17:00:00Z',error:null};
}}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=>createElement('a',props,children)}));

beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime('2026-10-21T18:00:00Z');vi.stubGlobal('React',React);mocks.payload=overviewAccommodationPayload();mocks.failed=false;});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
const metric=(model:AccommodationPerformance|undefined,label:string,date=overviewDate)=>accommodationOverviewMetrics(model,date,'MXN').find(row=>row.label===label)!;
const markup=()=>renderToStaticMarkup(createElement(OverviewPage));
const card=(html:string,title:string)=>html.slice(html.indexOf(`<h3>${title}</h3>`),html.indexOf('</section>',html.indexOf(`<h3>${title}</h3>`)));

describe('Overview available-inventory category revenue',()=>{
 it('uses exact Dorm revenue / source capacity rather than rounded ABR times occupancy',()=>{
  const model=overviewAccommodation(),values=accommodationPerformanceValues(model);
  expect(values.dormRevPab).toBe(163.95);expect(metric(model,'Dorm RevPAB').value).toBe(accommodationMoney(163.95,'MXN'));
  expect(values.dormRevPab).not.toBe(Math.round(model.dorm.abr!*model.dorm.occupancyPct!)/100);
 });
 it('uses exact Private revenue / source capacity, with its own room denominator',()=>{
  const model=overviewAccommodation();expect(accommodationPerformanceValues(model).privateRevpar).toBe(335.1);
  expect(metric(model,'Private RevPAR').value).toBe(accommodationMoney(335.1,'MXN'));
  expect(metric(overviewAccommodation(undefined,{...overviewDorm,revenue:1,rate:1/17}),'Private RevPAR')).toEqual(metric(model,'Private RevPAR'));
 });
 it.each([null,0,-1,Infinity,NaN])('withholds missing or invalid Dorm capacity %s without suppressing Private',capacity=>{
  const model=overviewAccommodation(undefined,{...overviewDorm,sourceCapacity:capacity});
  expect(metric(model,'Dorm RevPAB').value).toBe('NOT AVAILABLE');expect(metric(model,'Private RevPAR').value).toBe(accommodationMoney(335.1,'MXN'));
 });
 it.each([null,0,-1,Infinity,NaN])('withholds missing or invalid Private capacity %s without suppressing Dorm',capacity=>{
  const model=overviewAccommodation(undefined,overviewDorm,{...overviewPrivate,sourceCapacity:capacity});
  expect(metric(model,'Private RevPAR').value).toBe('NOT AVAILABLE');expect(metric(model,'Dorm RevPAB').value).toBe(accommodationMoney(163.95,'MXN'));
 });
 it('shows legitimate zero revenue with positive inventory even when zero sold units make ADR unavailable',()=>{
  const model=overviewAccommodation(undefined,overviewDorm,{...overviewPrivate,revenue:0,soldAccommodations:0,rate:0,occupancyPct:0});
  expect(metric(model,'Private RevPAR').value).toBe(accommodationMoney(0,'MXN'));expect(model.private.adr).toBeNull();
 });
 it('preserves signed Cloudbeds revenue adjustments',()=>{const model=overviewAccommodation(undefined,{...overviewDorm,revenue:-122.61,rate:-122.61/17});expect(metric(model,'Dorm RevPAB').value).toBe(accommodationMoney(-2.01,'MXN'));});
 it('preserves an independently supported category when the other source is missing',()=>{const model=overviewAccommodation(undefined,overviewDorm,null);expect(model.completeness).toBe('PARTIAL');expect(metric(model,'Private RevPAR').value).toBe('NOT AVAILABLE');expect(metric(model,'Dorm RevPAB').meta).toContain('PARTIAL');expect(metric(model,'Dorm RevPAB').value).toBe(accommodationMoney(163.95,'MXN'));});
 it('does not reuse another date or incompatible schema',()=>{expect(metric(overviewAccommodation(overviewYesterday),'Dorm RevPAB').value).toBe('NOT AVAILABLE');expect(metric({...overviewAccommodation(),schemaVersion:1} as never,'Private RevPAR').value).toBe('NOT AVAILABLE');});
 it.each([{reportId:111},{currency:'USD'},{freshness:'UNAVAILABLE'},{asOf:null},{asOf:'invalid'},{serviceState:'BOOKED'}])('withholds new values with invalid source identity/availability %j',invalid=>{const model={...overviewAccommodation(),...invalid} as AccommodationPerformance;for(const label of ['Dorm RevPAB','Private RevPAR'])expect(metric(model,label).value).toBe('NOT AVAILABLE');});
 it('withholds a category with a known metric-consistency conflict without affecting the other category',()=>{const model=overviewAccommodation(undefined,{...overviewDorm,rate:999});expect(metric(model,'Dorm RevPAB').value).toBe('NOT AVAILABLE');expect(metric(model,'Private RevPAR').value).toBe(accommodationMoney(335.1,'MXN'));});
 it('keeps source age and failed-refresh qualification visible rather than claiming current/final truth',()=>{
  const model={...overviewAccommodation(),freshness:'LAST_CONFIRMED' as const};const rows=accommodationOverviewMetrics(model,overviewDate,'MXN',true);
  for(const row of rows){expect(row.meta).toContain('LAST CONFIRMED');expect(row.meta).toContain('PROVISIONAL');expect(row.meta).toContain(model.asOf!);}
 });
 it('leaves existing ABR, ADR and occupancy values unchanged',()=>{const model=overviewAccommodation();expect(metric(model,'Dorm ABR').value).toBe(accommodationMoney(model.dorm.abr,'MXN'));expect(metric(model,'Private ADR').value).toBe(accommodationMoney(781.89,'MXN'));expect(metric(model,'Dorm occupancy').value).toBe('27.87%');expect(metric(model,'Private occupancy').value).toBe('42.86%');});
 it('renders both new values directly in Today and Yesterday with exact-date isolation and source states',()=>{
  const html=markup(),today=card(html,'Today'),yesterday=card(html,'Yesterday');
  for(const section of [today,yesterday]){expect(section).toContain('Dorm RevPAB');expect(section).toContain('Private RevPAR');expect(section.indexOf('Dorm RevPAB')).toBeLessThan(section.indexOf('<details>'));}
  expect(today).toContain(accommodationMoney(163.95,'MXN'));expect(today).toContain(accommodationMoney(335.1,'MXN'));expect(today).toContain('PROVISIONAL');
  expect(yesterday).toContain(accommodationMoney(202.39,'MXN'));expect(yesterday).toContain(accommodationMoney(493.83,'MXN'));expect(yesterday).toContain('COMPLETED SERVICE DATE');
  expect(html.indexOf('<h3>Yesterday</h3>')).toBeGreaterThan(html.indexOf('<h3>Today</h3>'));
 });
 it('preserves Today money/forecast and Yesterday money/revenue/Bar metrics',()=>{
  const html=markup(),today=card(html,'Today'),yesterday=card(html,'Yesterday');
  for(const value of ['Money collected','MX$9,000','Expected revenue','MX$14,000'])expect(today).toContain(value);
  for(const value of ['Money collected','MX$11,000','Revenue','MX$13,000','Bar sales','MX$1,234'])expect(yesterday).toContain(value);
  for(const label of ['House condition','House coverage','Bed Revenue Pulse','Bar Pulse','Cloudbeds property comparison'])expect(html).toContain(label);
 });
 it('keeps the six category tiles grouped by segment in both periods',()=>{const html=markup();for(const title of ['Today','Yesterday']){const section=card(html,title);expect(section).toContain('aria-label="Dorm financial metrics"');expect(section).toContain('aria-label="Private financial metrics"');expect(section).toContain('aria-label="Money financial metrics"');expect(section.indexOf('Dorm RevPAB')).toBeLessThan(section.indexOf('Private occupancy'));}});
 it('does not mutate canonical source facts while rendering or projecting',()=>{const original=JSON.stringify(mocks.payload);markup();expect(JSON.stringify(mocks.payload)).toBe(original);});
});
