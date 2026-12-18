import {describe,it,expect,vi,beforeEach} from 'vitest';
import {barReportDates,barGoalStreak,barLargestHourGaps,barMedian,barObservation,barTotal,emptyBarDay,canReadBarPerformance,BAR_REPORT_PERMISSIONS} from '@/domain/bar-performance-report';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import type {ArchivedParrotDay} from '@/server/parrot-history-read';
const source=vi.hoisted(()=>({read:vi.fn(),overnight:vi.fn()}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:source.read}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFieldsMany:source.overnight}));
import {overnightSales,readOvernightSales} from '@/server/bar-overnight-sales';
import {parrotLiveScope} from '@/server/parrot-live-population';
vi.mock('@/server/bar-performance-context',()=>({additionalBarContext:async(days:unknown[])=>days}));
vi.mock('@/server/bar-performance-reference',async original=>({...await original<typeof import('@/server/bar-performance-reference')>(),readBarReference:async()=>(await import('./helpers/bar-performance-fixture')).syntheticBarReference()}));
import {archivedBarReportDay,getBarPerformanceReport,retainedBarDay as readRetainedBarDay} from '@/server/bar-performance-report';
import {syntheticBarReference} from './helpers/bar-performance-fixture';
const retainedBarDay=(date:string)=>readRetainedBarDay(date,syntheticBarReference());
const profile={id:'synthetic',label:'Synthetic report reader',mode:'USER' as const,permissions:[...BAR_REPORT_PERMISSIONS],properties:['8335835769864192']};
const archive=(date:string,orders:Record<string,unknown>[]=[],items:Record<string,unknown>[]=[]):ArchivedParrotDay=>({date,revenue:orders.reduce((n,x)=>n+Number(x.total),0),grossSales:0,discounts:0,orders:orders.length,itemsSold:items.reduce((n,x)=>n+Number(x.quantity),0),averageOrder:0,customers:0,orderRows:orders.length,itemRows:items.length,lastSyncAt:'2026-12-03T13:15:00Z',hourlyRevenue:[],revenueThrough:()=>0,itemDetail:{orders:orders.map(o=>({storeUuid:'fff7b098-dea1-435b-9e98-0fbe4ca677df',...o})),items:items.map(i=>({currencyCode:'MXN',...i}))}});
beforeEach(()=>{vi.unstubAllEnvs();source.read.mockReset()});
describe('Bar Performance evidence semantics',()=>{
 it('validates real inclusive dates, bounded ranges, future and reversed dates',()=>{
  expect(barReportDates('2026-11-21','2026-11-28','2026-12-03')).toHaveLength(8);
  for(const [a,b]of[['2026-02-30','2026-03-01'],['2026-11-28','2026-11-21'],['2026-11-01','2026-12-03'],['2026-12-04','2026-12-04']])expect(()=>barReportDates(a,b,'2026-12-03')).toThrow();
 });
 it('requires the complete existing report-right intersection and exact property, including deep links',()=>{
  expect(canReadBarPerformance(profile)).toBe(true);expect(canAccessProductionPath(profile,'/tools/reports/bar-performance')).toBe(true);
  for(const right of BAR_REPORT_PERMISSIONS){const p={...profile,permissions:profile.permissions.filter(x=>x!==right)};expect(canReadBarPerformance(p)).toBe(false);expect(canAccessProductionPath(p,'/tools/reports/bar-performance')).toBe(false);}
  expect(canReadBarPerformance({...profile,properties:['another-property']})).toBe(false);expect(canReadBarPerformance(null)).toBe(false);
 });
 it('reconciles synthetic stronger/weaker nights without embedding private operational facts',()=>{
  const a=retainedBarDay('2026-11-21')!,b=retainedBarDay('2026-11-28')!;
  expect(a.net).toBe(1000);expect(b.net).toBe(400);expect(a.net!-b.net!).toBe(600);
  for(const d of[a,b]){expect(barTotal(d.hours,h=>h.net)).toBe(d.net);expect(barTotal(d.hours,h=>h.checks)).toBe(d.checks);expect(d.hours).toHaveLength(24);expect(d.basis).toBe('RETAINED_STUDY');expect(d.contextAt).toContain('2026-12-02');}
  expect(a.taps).toBe(10);expect(b.taps).toBe(12);expect(a.occupancy).toBe(b.occupancy);
  const gaps=barLargestHourGaps(b,[a]);expect(gaps).toHaveLength(1);expect(gaps[0]).toMatchObject({hour:23,gap:-600,sample:1});
 });
 it('compares a completed service night before the next calendar archive closes',async()=>{
  const date='2026-11-28',next='2026-11-29';
  const payment=(id:string,clock:string,net:number)=>({uuid:id,createdAt:clock+'-06:00',status:'FINISHED',total:net});
  const item=(id:string)=>({orderUuid:id,itemStatus:'ACTIVE',quantity:1,total:10});
  const first=archive(date,[payment('evening',date+'T23:10:00',100)],[item('evening')]);
  const second=archive(next,[payment('late',next+'T06:59:59',25),payment('day',next+'T07:00:00',80)],[item('late'),item('day')]);
  const detail=second.itemDetail!,through=next+'T08:00:00-06:00';
  const receipt=overnightSales(next,through,detail,true);
  expect(readOvernightSales(receipt,next)).toEqual(receipt);
  expect(receipt?.hours[6]).toMatchObject({net:25,checks:1});
  expect(overnightSales(next,next+'T06:59:59-06:00',detail,true)).toBeNull();
  expect(overnightSales(next,through,detail,false)).toBeNull();
  const open={...detail.orders[0],uuid:'still-open',status:'OPEN'};
  expect(overnightSales(next,through,{...detail,orders:[...detail.orders,open]},true)).toBeNull();
  const later={...open,createdAt:next+'T07:15:00-06:00'};
  expect(overnightSales(next,through,{...detail,orders:[...detail.orders,later]},true)).toEqual(receipt);
  expect(readOvernightSales(receipt,date)).toBeNull();
  source.read.mockResolvedValue(new Map([[date,first]]));
  source.overnight.mockResolvedValue(new Map([[parrotLiveScope(next),{state:{overnightSales:receipt}}]]));
  const result=await getBarPerformanceReport(date,date,next);
  expect(result.days[0]).toMatchObject({net:125,checks:2,basis:'SAVED_OVERNIGHT',units:2});
  expect(result.days[0].hours[23]).toMatchObject({hour:6,units:1,zeroUnits:0,products:[{units:1,net:10}]});
  const legacy={...receipt!,hours:receipt!.hours.map(({products,...hour})=>hour)};
  const old=archivedBarReportDay(date,new Map([[date,first]]),undefined,undefined,readOvernightSales(legacy,next));
  expect(old).toMatchObject({net:125,checks:2,units:null});
  expect(old.hours[23].products).toBeNull();
  const final=archivedBarReportDay(date,new Map([[date,first],[next,second]]),undefined,undefined,receipt);
  expect(final).toMatchObject({net:125,checks:2,basis:'SAVED_ARCHIVE',units:2});
  expect(final.hours.map(h=>h.products)).toEqual(result.days[0].hours.map(h=>h.products));
  source.overnight.mockResolvedValue(new Map());
  expect((await getBarPerformanceReport(date,date,next)).days[0].net).toBeNull();
 });
 it('keeps quiet zero hours distinct from unknown and includes overnight calendar dates',()=>{
  const day=retainedBarDay('2026-11-28')!;expect(day.hours.find(h=>h.hour===18)).toBeDefined();expect(day.hours.find(h=>h.hour===0)?.calendarDate).toBe('2026-11-29');expect(day.hours.some(h=>h.net===0)).toBe(true);
  const missing=emptyBarDay('2026-12-03');expect(missing.hours.every(h=>h.net===null&&h.taps===null)).toBe(true);expect(barTotal([day,missing],d=>d.net)).toBeNull();
 });
 it('uses other same-weekday fully covered nights and leaves zero denominators unavailable',()=>{
  const current={...emptyBarDay('2026-11-28'),net:50},zero={...emptyBarDay('2026-11-21'),net:0};const wrong={...emptyBarDay('2026-11-27'),net:900};
  const o=barObservation(current,[zero,wrong,current,emptyBarDay('2026-11-14')]);expect(o.sample).toBe(1);expect(o.median).toBe(0);expect(o.gapPct).toBeNull();expect(barMedian([1,4,2,3])).toBe(2.5);
 });
 it('never counts a service-night figure as a calendar-goal result or crosses a missing streak date',()=>{
  const day={...emptyBarDay('2026-11-28'),net:50000,calendarNet:100};expect(barGoalStreak(day.date,[day],17000)).toEqual({count:1,complete:false});
  expect(barGoalStreak(day.date,[{...day,calendarNet:null}],17000)).toEqual({count:0,complete:false});
 });
 it('allocates saved finished orders by creation clock, preserves zero checks and joins active products once',()=>{
  const date='2026-11-28',next='2026-11-29',orders=[{uuid:'paid',status:'FINISHED',createdAt:date+'T23:30:00-06:00',total:100},{uuid:'zero',status:'FINISHED',createdAt:date+'T18:30:00-06:00',total:0}];
  const items=[{orderUuid:'paid',itemStatus:'ACTIVE',itemName:'Synthetic lager',quantity:2,total:100},{orderUuid:'zero',itemStatus:'ACTIVE',itemName:'Synthetic water',quantity:1,total:0},{orderUuid:'paid',itemStatus:'VOID',quantity:99,total:9999}];
  const d=archivedBarReportDay(date,new Map([[date,archive(date,orders,items)],[next,archive(next,[{uuid:'late',status:'FINISHED',createdAt:next+'T00:15:00-06:00',total:25}],[{orderUuid:'late',itemStatus:'ACTIVE',itemName:'Synthetic late item',quantity:1,total:25}])]]));
  expect(d.net).toBe(125);expect(d.checks).toBe(3);expect(d.hours.find(h=>h.hour===18)).toMatchObject({net:0,checks:1,zeroChecks:1,positiveChecks:0,zeroUnits:1});expect(d.hours.find(h=>h.hour===23)?.products?.[0].units).toBe(2);expect(d.hours.find(h=>h.hour===0)?.net).toBe(25);expect(d.calendarNet).toBe(100);
 });
 it('does not make overnight missing coverage zero or silently fill it from the historical reference',()=>{
  const d=archivedBarReportDay('2026-11-28',new Map([['2026-11-28',archive('2026-11-28')]]),retainedBarDay('2026-11-28')!);expect(d.net).toBeNull();expect(d.hours.find(h=>h.hour===0)?.net).toBeNull();expect(d.referenceNet).toBe(400);expect(d.referenceDifference).toBeNull();
 });
 it('rejects invalid/misdated order clocks instead of inventing hour zero',()=>{
  for(const createdAt of['invalid','2026-11-27T23:00:00-06:00']){const d=archivedBarReportDay('2026-11-28',new Map([['2026-11-28',archive('2026-11-28',[{uuid:'x',status:'FINISHED',createdAt,total:25}])]]));expect(d.hours.find(h=>h.hour===18)?.net).toBeNull();}
 });
 it('does not silently mix another store or an unknown/foreign currency into MXN',()=>{
  for(const change of[(o:any,i:any)=>o.storeUuid='foreign',(o:any,i:any)=>i.currencyCode='USD',(o:any,i:any)=>i.currencyCode=null]){const a=archive('2026-11-28',[{uuid:'x',status:'FINISHED',createdAt:'2026-11-28T18:00:00-06:00',total:25}],[{orderUuid:'x',itemStatus:'ACTIVE',quantity:1,total:25}]);change(a.itemDetail!.orders[0],a.itemDetail!.items[0]);const d=archivedBarReportDay(a.date,new Map([[a.date,a]]));expect(d.hours.find(h=>h.hour===18)?.net).toBeNull();expect(d.calendarNet).toBeNull();}
 });
 it('uses labelled retained context only on a failed archive read; never claims fresh confirmation',async()=>{
  source.read.mockRejectedValue(Error('synthetic unavailable'));const r=await getBarPerformanceReport('2026-11-28','2026-11-28','2026-12-03');expect(r.archiveRead).toBe('UNAVAILABLE');expect(r.days[0].net).toBe(400);expect(r.days[0].basis).toBe('RETAINED_STUDY');expect(r.comparisons).toHaveLength(29);expect(r.comparisons.every(d=>d.roster===null&&d.countries===null)).toBe(true);expect(source.read).toHaveBeenCalledOnce();
 });
 it('keeps later unavailable dates empty and reads saved archives once, including the boundary calendar day',async()=>{
  source.read.mockResolvedValue(new Map());const r=await getBarPerformanceReport('2026-12-02','2026-12-02','2026-12-03');expect(source.read).toHaveBeenCalledWith('2026-12-01','2026-12-03',true);expect(r.days[0]).toMatchObject({basis:'UNAVAILABLE',net:null,countries:null,events:null,roster:null,taps:null});
 });
 it('supports a cross-month selection without mixing the selected days into peers',async()=>{
  source.read.mockResolvedValue(new Map());const r=await getBarPerformanceReport('2026-11-28','2026-12-02','2026-12-03');expect(r.days).toHaveLength(5);expect(r.comparisons.every(d=>d.date<'2026-11-28')).toBe(true);
 });
 it('rejects another configured property before reading any source',async()=>{vi.stubEnv('CLOUDBEDS_PROPERTY_ID','another');await expect(getBarPerformanceReport('2026-11-28','2026-11-28','2026-12-03')).rejects.toThrow('Apapacho');expect(source.read).not.toHaveBeenCalled()});
});
