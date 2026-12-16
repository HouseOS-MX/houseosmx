import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({document:vi.fn(),retained:vi.fn(),archive:vi.fn(),auth:true,permission:true}));
vi.mock('@/server/parrot-today-fast',()=>({getRetainedParrotDaySnapshot:f.retained}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:f.archive}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({getSharedDocument:f.document,sessionUser:async()=>f.auth?{id:'synthetic'}:null}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:async()=>f.permission,permissionDenied:()=>Response.json({ok:false},{status:403})}));
import {GET} from '@/app/api/integrations/parrot/yesterday/route';
import {assessClosedBarKpi} from '@/domain/overview-kpi-performance';
const saved=()=>({ok:true,source:'parrot',date:'2026-10-20',asOf:'2026-10-21T06:01:00Z',freshness:'LIVE',summary:{revenue:1234,finishedOrders:12,itemsSold:20},coverage:{truncated:false}});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-21T18:00:00Z'));f.document.mockReset().mockResolvedValue(null);f.auth=true;f.permission=true;f.retained.mockReset().mockResolvedValue(saved());f.archive.mockReset().mockResolvedValue(new Map());vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Provider reads are forbidden')}));});
afterEach(()=>{expect(fetch).not.toHaveBeenCalled();vi.useRealTimers();vi.unstubAllGlobals()});
it('open, refresh and retry reuse the same saved closed day without changing its source timestamp',async()=>{for(let i=0;i<3;i++){const response=await GET();expect(response.status).toBe(200);expect(await response.json()).toEqual(saved());}expect(f.retained.mock.calls).toEqual(Array(3).fill(['2026-10-20']));expect(f.archive).not.toHaveBeenCalled();});
it('reads a complete archive when no saved closed snapshot is available and preserves net order revenue',async()=>{f.retained.mockResolvedValue(null);f.archive.mockResolvedValue(new Map([['2026-10-20',{lastSyncAt:'2026-10-21T06:02:00Z',revenue:500,grossSales:600,discounts:100,orders:5,itemsSold:8,averageOrder:100,customers:4}]]));expect(await(await GET()).json()).toMatchObject({asOf:'2026-10-21T06:02:00Z',summary:{revenue:500,grossSales:600,discounts:100,finishedOrders:5},coverage:{truncated:false}});expect(f.archive).toHaveBeenCalledExactlyOnceWith('2026-10-20','2026-10-20');});
it('shows only full post-close detail until archive confirmation, then replaces it',async()=>{
 const date='2026-10-20';
 f.retained.mockResolvedValue(null);
 const report={...saved(),schemaVersion:5,sourceState:'PROVISIONAL',financial:{netSales:1200,finishedOrders:10},coverage:{truncated:false,source:'PROVIDER',itemsComplete:true,hourlyComplete:true}};
 for(const bad of [{date:'2026-10-19'},{asOf:'2026-10-21T05:59:59Z'},{coverage:{...report.coverage,truncated:true}},{coverage:{...report.coverage,hourlyComplete:false}}]){
  f.document.mockResolvedValue({state:{...report,...bad}});
  expect((await GET()).status).toBe(502);
 }
 f.document.mockResolvedValue({state:report});
 f.archive.mockRejectedValueOnce(Error('Archive unavailable'));
 expect(await(await GET()).json()).toMatchObject({date,provisional:true,freshness:'STALE',summary:{revenue:1200,finishedOrders:10}});
 expect(await(await GET()).json()).toMatchObject({date,provisional:true,freshness:'STALE',summary:{revenue:1200,finishedOrders:10}});
 f.archive.mockResolvedValue(new Map([[date,{lastSyncAt:'2026-10-21T13:15:00Z',revenue:1250,orders:11}]]));
 expect(await(await GET()).json()).toMatchObject({date,freshness:'LIVE',summary:{revenue:1250,finishedOrders:11}});
});
it('accepts a genuine complete zero instead of inventing missing sales',async()=>{f.retained.mockResolvedValue({...saved(),summary:{revenue:0,finishedOrders:0,itemsSold:0}});expect(await(await GET()).json()).toMatchObject({summary:{revenue:0}});});
it.each(['missing','intraday','future'] as const)('%s evidence remains unavailable without provider fallback',async kind=>{f.retained.mockResolvedValue(kind==='missing'?null:{...saved(),asOf:kind==='future'?'2026-10-22T06:01:00Z':'2026-10-21T05:59:00Z'});const response=await GET();expect(response.status).toBe(502);expect(await response.json()).toMatchObject({ok:false});});
it('preserves a failed saved read as an explicit error without launching an archive or provider recovery',async()=>{f.retained.mockRejectedValue(Error('Synthetic saved storage failure'));expect((await GET()).status).toBe(502);expect(f.archive).not.toHaveBeenCalled();});
it.each([401,403])('denies %i before reading any saved financial source',async status=>{f.auth=status!==401;f.permission=false;expect((await GET()).status).toBe(status);expect(f.retained).not.toHaveBeenCalled();expect(f.archive).not.toHaveBeenCalled();});
it('keeps calendar Yesterday through midnight and the 07:00 House boundary, then recovers from a genuine saved archive without renewing its clock',async()=>{
 const date='2026-11-17',asOf='2026-11-18T13:15:00.031Z';
 // The last complete live population was captured at 23:55 CDMX, before close.
 f.retained.mockResolvedValue({...saved(),date,asOf:'2026-11-18T05:55:25.985Z'});
 for(const at of ['2026-11-18T06:00:00Z','2026-11-18T12:35:00Z','2026-11-18T12:59:59Z','2026-11-18T13:00:00Z']){
  vi.setSystemTime(at);
  expect((await GET()).status).toBe(502);
  expect(f.retained).toHaveBeenLastCalledWith(date);
  expect(assessClosedBarKpi(null,date,'UNAVAILABLE',new Date())).toMatchObject({actual:null,status:'NEUTRAL',reason:'Saved closed-day Bar sales are not available yet.'});
 }
 // Fixture persistence only: no producer or provider is called by a reader.
 const archive={lastSyncAt:asOf,revenue:18000,grossSales:19000,discounts:1000,orders:50,itemsSold:70,averageOrder:360,customers:40};
 f.archive.mockResolvedValue(new Map([[date,archive]]));
 for(const at of ['2026-11-18T13:16:00Z','2026-11-18T13:21:00Z']){
  vi.setSystemTime(at);
  const response=await GET();expect(response.status).toBe(200);
  const readback=await response.json();
  expect(readback).toMatchObject({date,asOf,summary:{revenue:18000,grossSales:19000,discounts:1000},coverage:{truncated:false}});
  expect(assessClosedBarKpi(JSON.parse(JSON.stringify(readback)),date,'CURRENT',new Date())).toMatchObject({actual:18000,status:'GREEN',evidence:{date,asOf,complete:true}});
 }
});
