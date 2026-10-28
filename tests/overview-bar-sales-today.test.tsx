import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import type {AccessProfile} from '@/config/access/permissions';
import {OverviewBarSalesToday} from '@/components/OverviewBarSalesToday';
import BarPage from '@/app/operations/bar/page';

const access=vi.hoisted(()=>({profile:{id:'reader',mode:'USER',label:'Reader',properties:['8335835769864192'],permissions:['HOUSE_OVERVIEW_VIEW','BAR_VIEW']} as AccessProfile,user:{id:'reader'}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-10-22',eventPreflight:{}},addAudit:vi.fn()})}));
vi.mock('@/components/BarMusicSense',()=>({default:()=>null}));
vi.mock('next/navigation',()=>({useRouter:()=>({push:vi.fn()})}));

const snapshot=(revenue=1234.56,extra:Record<string,unknown>={})=>({ok:true,source:'parrot',date:'2026-10-22',asOf:'2026-10-22T18:00:00Z',freshness:'LIVE',summary:{revenue,grossSales:1500,discounts:265.44,finishedOrders:12,itemsSold:20,averageOrder:102.88},hourly:[],topItems:[],coverage:{truncated:false,ordersFetched:12,itemsFetched:20},...extra});
let view:ReactTestRenderer|undefined;
let load:ReturnType<typeof vi.fn>;
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join(' ');
const mount=async(component:React.ReactElement=createElement(OverviewBarSalesToday))=>{await act(async()=>{view=create(component)});return text(view!.toJSON())};
const refresh=async()=>{await act(async()=>{await vi.advanceTimersByTimeAsync(30_000)});return text(view!.toJSON())};

beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime('2026-10-22T18:00:00Z');vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval,clearInterval,setTimeout,clearTimeout,addEventListener:vi.fn(),removeEventListener:vi.fn()});
 access.profile={...access.profile,permissions:['HOUSE_OVERVIEW_VIEW','BAR_VIEW']};access.user={id:'reader'};
 load=vi.fn(async(url:string)=>url==='/api/integrations/parrot/today'?Response.json(snapshot()):Response.json({error:'Isolated unavailable source'},{status:503}));vi.stubGlobal('fetch',load);
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals();vi.useRealTimers()});

describe('Overview current Bar sales',()=>{
 it('uses the same endpoint, net amount and MXN rounding as the actual daily Bar dashboard',async()=>{
  await mount(createElement('div',null,createElement(OverviewBarSalesToday),createElement(BarPage)));
  const overview=view!.root.findByProps({'aria-label':'Bar sales today'});expect(text({children:overview.children})).toContain('MX$1,235');
  const revenueLabels=view!.root.findAll(node=>node.type==='span'&&node.children.join('')==='Revenue');expect(revenueLabels).toHaveLength(1);
  expect(revenueLabels[0].parent!.findByType('b').children.join('')).toBe('MX$1,235');
  expect(load.mock.calls.filter(([url])=>url==='/api/integrations/parrot/today')).toHaveLength(2);
 });
 it('shows authoritative zero as MX$0 and LIVE, never as missing',async()=>{load.mockResolvedValue(Response.json(snapshot(0)));const value=await mount();expect(value).toContain('MX$0');expect(value).toContain('LIVE');expect(value).not.toContain('Unavailable')});
 it('retains a server-marked STALE same-day amount with its source timestamp',async()=>{load.mockResolvedValue(Response.json(snapshot(500,{freshness:'STALE'})));const value=await mount();expect(value).toContain('MX$500');expect(value).toContain('STALE · last confirmed');expect(value).toContain('2026-10-22');expect(value).toContain('12:00 PM CDMX');expect(value).not.toContain('LIVE')});
 it('does not fabricate zero for an unavailable feed',async()=>{load.mockResolvedValue(Response.json({ok:false,error:'Parrot timeout'},{status:502}));const value=await mount();expect(value).toContain('Unavailable');expect(value).not.toContain('MX$0')});
 it('automatically refreshes at the daily Bar cadence and accepts changed canonical values',async()=>{await mount();expect(load).toHaveBeenCalledTimes(1);load.mockResolvedValue(Response.json(snapshot(2500)));expect(await refresh()).toContain('MX$2,500');expect(load).toHaveBeenCalledTimes(2)});
 it('qualifies the retained same-day value after a failed refresh and recovers',async()=>{await mount();load.mockRejectedValue(new Error('timeout'));expect(await refresh()).toContain('STALE · last confirmed');load.mockResolvedValue(Response.json(snapshot(3000)));const value=await refresh();expect(value).toContain('MX$3,000');expect(value).toContain('LIVE')});
 it.each([null,undefined,'123',NaN,Infinity])('rejects malformed sales %s instead of inventing an amount',async revenue=>{load.mockResolvedValue(Response.json({...snapshot(),summary:{revenue}}));const value=await mount();expect(value).toContain('Unavailable');expect(value).not.toContain('MX$0')});
 it('withholds a previous date even when the endpoint incorrectly marks it LIVE',async()=>{load.mockResolvedValue(Response.json(snapshot(900,{date:'2026-10-21'})));const value=await mount();expect(value).toContain('Unavailable');expect(value).not.toContain('MX$900')});
 it('uses Mexico City midnight, clears yesterday while the new request is pending, and accepts new-day zero',async()=>{
  vi.setSystemTime('2026-10-23T05:59:59Z');await mount();expect(text(view!.toJSON())).toContain('MX$1,235');
  let resolve!: (value:Response)=>void;load.mockImplementation(()=>new Promise<Response>(done=>{resolve=done}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(1001)});expect(text(view!.toJSON())).not.toContain('MX$1,235');
  await act(async()=>resolve(Response.json(snapshot(0,{date:'2026-10-23',asOf:'2026-10-23T06:00:00Z'}))));expect(text(view!.toJSON())).toContain('MX$0');expect(text(view!.toJSON())).toContain('2026-10-23');
 });
 it('withholds yesterday after rollover even if the fresh request fails',async()=>{vi.setSystemTime('2026-10-23T05:59:59Z');await mount();load.mockRejectedValue(new Error('timeout'));await act(async()=>{await vi.advanceTimersByTimeAsync(1001)});expect(text(view!.toJSON())).toContain('Unavailable');expect(text(view!.toJSON())).not.toContain('MX$1,235')});
 it('never requests sales for an Overview user lacking BAR_VIEW',async()=>{access.profile={...access.profile,permissions:['HOUSE_OVERVIEW_VIEW']};expect(await mount()).toContain('Bar access required');expect(load).not.toHaveBeenCalled()});
 it('removes the amount when profile access is revoked',async()=>{await mount();access.profile={...access.profile,permissions:['HOUSE_OVERVIEW_VIEW']};await act(async()=>view!.update(createElement(OverviewBarSalesToday)));expect(text(view!.toJSON())).not.toContain('MX$1,235');expect(text(view!.toJSON())).toContain('Bar access required')});
 it.each([[403,'Permission required: BAR_VIEW.'],[401,'Authentication required.']])('withholds retained amounts after server access denial %s',async(status,error)=>{await mount();load.mockResolvedValue(Response.json({ok:false,error},{status}));const value=await refresh();expect(value).toContain('Bar access required');expect(value).not.toContain('MX$1,235')});
 it('does not carry one authenticated reader’s retained amount into another identity',async()=>{await mount();access.user={id:'another-reader'};load.mockResolvedValue(Response.json({ok:false,error:'unavailable'},{status:502}));await act(async()=>view!.update(createElement(OverviewBarSalesToday)));expect(text(view!.toJSON())).not.toContain('MX$1,235')});
 it('keeps partial source coverage explicit without recalculating the source amount',async()=>{load.mockResolvedValue(Response.json(snapshot(700,{coverage:{truncated:true}})));const value=await mount();expect(value).toContain('MX$700');expect(value).toContain('source coverage incomplete')});
 it('adds only today’s card before the preserved Cloudbeds comparison and leaves daily Bar code unchanged',()=>{const source=readFileSync('src/app/operations/overview/page.tsx','utf8');expect(source.match(/<OverviewBarSalesToday\b/g)).toHaveLength(1);expect(source).toContain('<FinancialMetricGroups financial items={assessedTodayFinancialMetrics} barSales={<OverviewBarSalesToday paceSource={financialPulse.barSource}/>}/>');expect(source).toContain('<FinancialMetricGroups financial items={assessedYesterdayMetrics}/>');expect(source).toContain('Cloudbeds property comparison');expect(readFileSync('src/app/operations/bar/page.tsx','utf8')).toContain('const LIVE_POLL_MS=30_000;')});
});
