import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const state=vi.hoisted(()=>({reports:new Map<string,any>(),session:vi.fn(),permission:vi.fn(),inventory:vi.fn(),legacySales:vi.fn(),legacyToday:vi.fn(),sold:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:state.session}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:state.permission,permissionDenied:()=>Response.json({ok:false,error:'Denied'},{status:403})}));
vi.mock('@/server/parrot-report-items',()=>({getParrotSoldItemsReport:state.sold}));
vi.mock('@/server/parrot',()=>({getParrotInventorySnapshot:state.inventory,getParrotSalesSnapshot:state.legacySales,getParrotTodaySnapshot:state.legacyToday}));
import {GET as dashboardGET} from '@/app/api/reports/bar-alcohol/route';
import {GET as reportsGET} from '@/app/api/reports/bar-period/route';
import {BarAlcoholProfitPanel} from '@/components/BarAlcoholProfitPanel';
import {BarHourlyMixChart} from '@/components/BarHourlyMixChart';

function sold(date:string,quantity:number,complete:boolean){
 const beer=quantity===1007?503:345,other=quantity-beer;
 return {ok:true,schemaVersion:5,source:'parrot',date,asOf:date==='2026-11-02'?'2026-11-02T15:00:00Z':'2026-11-02T13:15:00Z',freshness:'LIVE',sourceState:!complete?'INCOMPLETE':date==='2026-11-01'?'CLOSED':'LIVE',
  financial:{netSales:90000,grossSales:95000,discounts:5000,finishedOrders:540,itemsSold:quantity,averageOrder:166.67},
  summary:{distinctItems:2,quantity,lineRevenue:80000},items:[{name:'Lager',category:'Beer',quantity:beer,revenue:30000},{name:'Juice',category:'Soft drinks',quantity:other,revenue:50000}],
  hourlyMix:[{hour:'08:00',beer,other}],coverage:{itemsFetched:complete?906:600,ordersFetched:547,itemsComplete:complete,hourlyComplete:complete,truncated:!complete,rateLimitRemaining:17,source:date==='2026-11-01'&&complete?'ARCHIVE':'PROVIDER'}};
}
let tree:ReactTestRenderer|undefined;
const dashboard=(date:string)=>dashboardGET(new Request(`https://synthetic.invalid/api/reports/bar-alcohol?date=${date}`));
const reports=(date:string)=>reportsGET(new Request(`https://synthetic.invalid/api/reports/bar-period?startDate=${date}&endDate=${date}`));
beforeEach(()=>{
 vi.clearAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-02T15:00:00Z'));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:vi.fn(()=>1),clearInterval:vi.fn()});
 state.session.mockResolvedValue({id:'synthetic-owner',role:'Owner'});state.permission.mockResolvedValue(true);state.reports.clear();state.sold.mockImplementation(async(date:string)=>state.reports.get(date));
 state.legacySales.mockResolvedValue({summary:{itemsSold:691}});state.legacyToday.mockResolvedValue({summary:{itemsSold:691}});
 state.inventory.mockResolvedValue({asOf:'2026-11-02T13:00:00Z',freshness:'LIVE',items:[{name:'Lager',price:20,priceWithTaxes:20,presentationUnit:'piece',recipeUnit:'piece',presentationToRecipeMultiplier:1}]});
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.useRealTimers();vi.unstubAllGlobals()});

const cases=[{name:'complete historical archive',date:'2026-11-01',quantity:1007,complete:true,hourlyComplete:true},{name:'partial historical population',date:'2026-11-01',quantity:691,complete:false,hourlyComplete:false},{name:'ongoing calendar day',date:'2026-11-02',quantity:1007,complete:true,hourlyComplete:false}];
describe.each(cases)('$name — shared Reports / Bar dashboard',({date,quantity,complete,hourlyComplete})=>{
 beforeEach(()=>state.reports.set(date,sold(date,quantity,complete)));
 it('returns identical counts, hourly quantities, coverage and costs through both routes',async()=>{
  const a=await(await dashboard(date)).json(),b=await(await reports(date)).json();
  expect(a.sales.itemsSold).toBe(quantity);expect(a.sales.itemsSold).toBe(b.financial.itemsSold);expect(a.summary).toEqual(b.summary);expect(a.hourlyMix).toEqual(b.hourlyMix);expect(a.coverage).toEqual(b.coverage);expect(a.sourceDays).toEqual(b.sourceDays);expect(a.sourceState).toBe(b.sourceState);expect(a.economics).toEqual(b.economics);
  expect(a.hourlyMix.reduce((n:number,h:any)=>n+h.beer+h.other,0)).toBe(quantity);expect(a.coverage.hourlyComplete).toBe(hourlyComplete);
  expect(a.sales.netSales).toBe(90000);expect(a.summary.lineRevenue).toBe(80000);expect(a.sales.netSales).not.toBe(a.summary.lineRevenue);
  expect(a.asOf).toBe(state.reports.get(date).asOf);expect(a.sourceDays[0].source).toBe(date==='2026-11-01'&&complete?'ARCHIVE':'PROVIDER');
  expect(state.legacySales).not.toHaveBeenCalled();expect(state.legacyToday).not.toHaveBeenCalled();
 });
 it('only fills absent hours when the full historical calendar day is complete',async()=>{
  const a=await(await dashboard(date)).json();expect(a.hourlyMix).toHaveLength(hourlyComplete?24:1);
  const future=a.hourlyMix.find((h:any)=>h.hour==='23:00');expect(future).toEqual(hourlyComplete?{hour:'23:00',beer:0,other:0}:undefined);
 });
 it('forwards explicit metadata to the chart and displays truthful quantities and revenue labels',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>dashboard(date)));await act(async()=>{tree=create(<BarAlcoholProfitPanel date={date} showHourly/>)});
  const chart=tree!.root.findByType(BarHourlyMixChart);expect(chart.props.complete).toBe(hourlyComplete);expect(chart.props.itemRows).toBe(complete?906:600);
  const text=JSON.stringify(tree!.toJSON());expect(text).toContain(String(quantity));expect(text).toContain(complete?'COMPLETE ITEM COVERAGE':'INCOMPLETE ITEM COVERAGE');expect(text).toContain(hourlyComplete?'Empty hours are confirmed zero':'Missing hours are unavailable, not zero');expect(text).toContain('separate from order net revenue');expect(text).toContain('cost-matched alcohol sales');
  if(!complete){expect(text).toContain('observed units · incomplete');expect(text).toContain('Observed counts and cost estimates are partial')}
 });
});

it('denies an unauthenticated reader before either source is accessed',async()=>{state.session.mockResolvedValue(null);expect((await dashboard('2026-11-01')).status).toBe(401);expect(state.sold).not.toHaveBeenCalled();expect(state.inventory).not.toHaveBeenCalled()});
it('retains the existing resolved permission gate',async()=>{state.permission.mockResolvedValue(false);expect((await dashboard('2026-11-01')).status).toBe(403);expect(state.sold).not.toHaveBeenCalled();expect(state.inventory).not.toHaveBeenCalled()});
it('does not turn a source failure into a zero or success response',async()=>{state.sold.mockRejectedValueOnce(new Error('Synthetic incomplete archive'));const response=await dashboard('2026-11-01');expect(response.status).toBe(502);expect(await response.json()).toEqual({ok:false,error:'Synthetic incomplete archive'})});
it('shows a source error instead of certifying a payload with missing coverage metadata',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true})));await act(async()=>{tree=create(<BarAlcoholProfitPanel date="2026-11-01" showHourly/>)});expect(JSON.stringify(tree!.toJSON())).toContain('Bar item coverage metadata is unavailable');expect(tree!.root.findAllByType(BarHourlyMixChart)).toHaveLength(0)});
it('shows unavailable instead of zero units when no item coverage exists',async()=>{
 const r=sold('2026-11-01',691,false);r.financial.itemsSold=0;r.coverage.itemsFetched=0;r.items=[];r.hourlyMix=[];r.summary.quantity=0;state.reports.set('2026-11-01',r);
 vi.stubGlobal('fetch',vi.fn(async()=>dashboard('2026-11-01')));await act(async()=>{tree=create(<BarAlcoholProfitPanel date="2026-11-01" showHourly/>)});expect(JSON.stringify(tree!.toJSON())).toContain('Unavailable');
});
it('preserves inventory warnings and the historical current-cost limitation',async()=>{
 state.reports.set('2026-11-01',sold('2026-11-01',1007,true));state.inventory.mockResolvedValue({asOf:'2026-11-02T13:00:00Z',freshness:'STALE',items:[],warning:'Synthetic last confirmed costs'});
 const result=await(await dashboard('2026-11-01')).json();expect(result.warning).toContain('Synthetic last confirmed costs');expect(result.inventoryFreshness).toBe('STALE');expect(result.economics.costSource.message).toContain('historical sales');
});
