import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),reads:0,writes:0}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:vi.fn(async(scope:string)=>{f.reads++;return structuredClone(f.docs.get(scope)||null)}),
 getSharedDocumentsRaw:vi.fn(async(scopes:string[])=>new Map(scopes.filter(s=>f.docs.has(s)).map(s=>[s,structuredClone(f.docs.get(s))]))),
 saveSharedDocument:vi.fn(async(scope:string,state:any,revision:number)=>{if((f.docs.get(scope)?.revision||0)!==revision)return{ok:false,current:f.docs.get(scope)};f.writes++;const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);return{ok:true,document}}),
}));
import {getCanonicalData} from '@/server/canonical-data';
import {LIVE_REFRESH_MS,withLiveSourceRefresh,liveSourceRefreshAllowed,retainedLiveValue} from '@/server/live-source-policy';
import {tryAcquireSharedRefreshLease} from '@/server/shared-refresh-lease';
const property='8335835769864192',scope=`canonical:${property}:pms-today`,now='2026-11-03T15:00:00Z';
const seed=(minutes=2)=>f.docs.set(scope,{revision:8,state:{schemaVersion:1,domain:'pms-today',source:'CLOUDBEDS_PMS',propertyId:property,syncedAt:new Date(Date.now()-minutes*60000).toISOString(),serviceDate:'2026-11-03',data:{count:65},attempts:1}});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(now));f.docs.clear();f.reads=0;f.writes=0});
afterEach(()=>vi.useRealTimers());
describe('saved operational reads',()=>{
 it('returns immediately without loader, lease, write or waiting even when force is requested',async()=>{
  seed();const loader=vi.fn(async()=>({count:99}));const started=performance.now();
  const result=await getCanonicalData({domain:'pms-today',source:'CLOUDBEDS_PMS',propertyId:property,ttlMs:30000,liveSource:'CLOUDBEDS',force:true,loader});
  expect(result.data.count).toBe(65);expect(result.sync.syncedAt).toBe('2026-11-03T14:58:00.000Z');expect(result.sync.freshness).toBe('LIVE');expect(loader).not.toHaveBeenCalled();expect(f.writes).toBe(0);expect(performance.now()-started).toBeLessThan(100);
 });
 it('retains original time as LAST CONFIRMED without renewing evidence',async()=>{
  seed(6);const loader=vi.fn();const result=await getCanonicalData({domain:'pms-today',source:'CLOUDBEDS_PMS',propertyId:property,ttlMs:30000,staleIfErrorMs:900000,liveSource:'CLOUDBEDS',loader});
  expect(result.sync.freshness).toBe('STALE');expect(result.sync.staleReason).toContain('LAST CONFIRMED');expect(result.sync.syncedAt).toBe('2026-11-03T14:54:00.000Z');expect(loader).not.toHaveBeenCalled();expect(f.writes).toBe(0);
 });
 it.each(['missing','expired','future','wrong-property'])('fails truthfully for %s without triggering providers',async kind=>{
  if(kind!=='missing')seed(kind==='expired'?16:2);if(kind==='future')f.docs.get(scope).state.syncedAt='2026-11-03T15:01:00Z';if(kind==='wrong-property')f.docs.get(scope).state.propertyId='another-property';
  const loader=vi.fn();await expect(getCanonicalData({domain:'pms-today',source:'CLOUDBEDS_PMS',propertyId:property,ttlMs:30000,liveSource:'CLOUDBEDS',loader})).rejects.toThrow('unavailable or expired');expect(loader).not.toHaveBeenCalled();expect(f.writes).toBe(0);
 });
 it('refreshes only within the correct server-side property/source capability',async()=>{
  const loader=vi.fn(async()=>({count:70})),options={domain:'pms-today',source:'CLOUDBEDS_PMS',propertyId:property,ttlMs:300000,liveSource:'CLOUDBEDS' as const,loader};
  await expect(withLiveSourceRefresh('wrong-property','CLOUDBEDS',()=>getCanonicalData(options))).rejects.toThrow();
  await expect(withLiveSourceRefresh(property,'PARROT',()=>getCanonicalData(options))).rejects.toThrow();
  await withLiveSourceRefresh(property,'CLOUDBEDS',()=>getCanonicalData(options));expect(loader).toHaveBeenCalledOnce();expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);
 });
 it('keeps historical/manual canonical reports on demand',async()=>{
  const loader=vi.fn(async()=>({revenue:500}));expect((await getCanonicalData({domain:'reporting-2026-10-31',source:'CLOUDBEDS_REPORTING',propertyId:property,ttlMs:300000,loader})).data.revenue).toBe(500);expect(loader).toHaveBeenCalledOnce();
 });
 it('does not renew an old upstream source timestamp inside the scheduled producer',async()=>{
  const loader=vi.fn(async()=>({asOf:'2026-11-03T14:54:00Z',count:65}));
  await expect(withLiveSourceRefresh(property,'CLOUDBEDS',()=>getCanonicalData({domain:'pms-today',source:'CLOUDBEDS_PMS',propertyId:property,ttlMs:300000,liveSource:'CLOUDBEDS',loader}))).rejects.toThrow('did not confirm current evidence');expect(f.writes).toBe(0);
 });
 it('uses the existing durable CAS lease for one job across concurrent instances and five-minute rollover',async()=>{
  const scope=`live:${property}:CLOUDBEDS`,first=await Promise.all(Array.from({length:12},()=>tryAcquireSharedRefreshLease(scope,LIVE_REFRESH_MS)));
  expect(first.filter(v=>v.acquired)).toHaveLength(1);vi.setSystemTime(new Date(Date.parse(now)+LIVE_REFRESH_MS-1));expect((await tryAcquireSharedRefreshLease(scope,LIVE_REFRESH_MS)).acquired).toBe(false);
  vi.setSystemTime(new Date(Date.parse(now)+LIVE_REFRESH_MS));expect((await tryAcquireSharedRefreshLease(scope,LIVE_REFRESH_MS)).acquired).toBe(true);
 });
 it('never turns expired or future Parrot evidence into a new confirmation',()=>{
  expect(()=>retainedLiveValue({asOf:'2026-11-03T14:44:59Z',freshness:'LIVE'},'Parrot')).toThrow('unknown');expect(()=>retainedLiveValue({asOf:'2026-11-03T15:01:00Z',freshness:'LIVE'},'Parrot')).toThrow();
 });
});
