import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultCommercialWave1Policy} from '@/domain/commercial-wave1';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),read:vi.fn(),save:vi.fn(),management:vi.fn(),report:vi.fn(),collector:vi.fn(),fetch:vi.fn(),historyConflict:false}));
vi.mock('@/server/house-store',()=>({getSharedDocument:f.read,getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(scope=>f.docs.has(scope)).map(scope=>[scope,structuredClone(f.docs.get(scope))])),saveSharedDocument:f.save}));
vi.mock('@/server/cloudbeds-management',()=>({getCanonicalCloudbedsManagement:f.management}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsReporting:f.report,getCanonicalCloudbedsFinance:vi.fn(),getCanonicalCloudbedsBusiness:vi.fn()}));
vi.mock('@/server/revenue-strategy',()=>({collectRevenueStrategyReadModel:f.collector}));
vi.mock('@/server/future-occupancy-three-s',()=>({syncFutureOccupancyThreeSIfActivated:vi.fn()}));
import {getSavedRevenueInputs,refreshSavedRevenueInputs,REVENUE_INPUT_DOMAIN} from '@/server/revenue-saved-inputs';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
const property='8335835769864192',date='2026-11-14',now='2026-11-14T12:00:00.000Z',scope=`canonical:${property}:${REVENUE_INPUT_DOMAIN}`,historyScope=`commercial-demand-history:${property}`;
const report=(day:string)=>({data:{date:day,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',today:{totalRevenue:1000},monthToDate:{roomRevenue:day.endsWith('-30')?1000000:500000}},sync:{syncedAt:now,freshness:'LIVE'}});
const run=()=>withLiveSourceRefresh(property,'CLOUDBEDS',()=>refreshSavedRevenueInputs());
async function finish<T>(promise:Promise<T>){const caught=promise.then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));await vi.runAllTimersAsync();const result=await caught;if(!result.ok)throw result.error;return result.value}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(now));vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-producer-key');f.docs.clear();f.historyConflict=false;
 for(const mock of [f.read,f.save,f.management,f.report,f.collector,f.fetch])mock.mockReset();
 f.docs.set(`commercial-wave1:${property}`,{revision:7,state:defaultCommercialWave1Policy(now)});f.docs.set(historyScope,{revision:8,state:{schemaVersion:1,snapshots:[{observedDate:'2026-11-13',observedAt:'2026-11-13T12:00:00Z',days:[]}]}});
 f.read.mockImplementation(async(key:string)=>structuredClone(f.docs.get(key)??null));
 f.save.mockImplementation(async(key:string,state:unknown,revision:number,actor:string)=>{if(key===historyScope&&f.historyConflict)return{ok:false,current:structuredClone(f.docs.get(key))};if((f.docs.get(key)?.revision??0)!==revision)return{ok:false,current:structuredClone(f.docs.get(key))};const document={scope:key,state:structuredClone(state),revision:revision+1,updatedBy:actor};f.docs.set(key,document);return{ok:true,document}});
 f.management.mockResolvedValue({data:{asOf:now,today:{date},forward14:[]},sync:{syncedAt:now,freshness:'LIVE'}});f.report.mockImplementation(async(day:string)=>report(day));
 f.collector.mockResolvedValue({ok:true,asOf:now,date,propertyId:property,status:'LIVE',inventory:[{date,bookedUnits:12,occupancyPct:50}],warnings:[],definitionKey:'synthetic-published-v1'});
 vi.stubGlobal('fetch',f.fetch.mockImplementation(async(input:URL,init:RequestInit)=>{expect(input.hostname).toBe('api.cloudbeds.com');expect(init.method??'GET').toBe('GET');return Response.json({data:[]})}));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});

it('publishes one governed source snapshot and preserves the independent daily demand history',async()=>{
 const result=await finish(run());expect(result.sync.freshness).toBe('LIVE');expect(result.sync.syncedAt).toBe(now);expect(f.management).toHaveBeenCalledTimes(1);expect(f.collector).toHaveBeenCalledTimes(1);expect(f.fetch).toHaveBeenCalledTimes(1);
 const saved=await getSavedRevenueInputs();expect(saved).toMatchObject({asOf:now,freshness:'CURRENT',propertyId:property,coverage:{history:'CONFIRMED'}});
 const history=f.docs.get(historyScope);expect(history.state.snapshots.map((row:any)=>row.observedDate)).toEqual(['2026-11-13',date]);expect(history.updatedBy).toBe('SYSTEM · Revenue demand snapshot');
 expect(f.save.mock.calls.filter(([key])=>key===scope)).toHaveLength(1);expect(f.report.mock.calls.filter(([day])=>day==='2025-11-14')).toHaveLength(1);
});

it('retains the prior confirmation after provider failure and does not repeat collection on canonical retry',async()=>{
 await finish(run());const original=structuredClone(f.docs.get(scope));vi.setSystemTime(new Date('2026-11-14T12:06:00Z'));
 f.fetch.mockClear().mockRejectedValue(new Error('Synthetic private demand unavailable'));f.management.mockResolvedValue({data:{asOf:new Date().toISOString(),today:{date}},sync:{freshness:'LIVE'}});f.collector.mockRejectedValue(new Error('Synthetic required forward source unavailable'));
 const result=await finish(run());expect(result.sync.freshness).toBe('STALE');expect(result.sync.syncedAt).toBe(now);expect(f.docs.get(scope)).toEqual(original);expect(f.fetch).toHaveBeenCalledTimes(1);
 expect(await getSavedRevenueInputs()).toMatchObject({asOf:now,freshness:'LAST_CONFIRMED'});
});

it('does not overwrite history or publish a new confirmation after a history CAS conflict',async()=>{
 await finish(run());const original=structuredClone(f.docs.get(scope)),history=structuredClone(f.docs.get(historyScope));vi.setSystemTime(new Date('2026-11-14T12:06:00Z'));
 f.historyConflict=true;f.management.mockResolvedValue({data:{asOf:new Date().toISOString(),today:{date}},sync:{freshness:'LIVE'}});f.collector.mockResolvedValue({asOf:new Date().toISOString(),date,propertyId:property,status:'LIVE',inventory:[{date,bookedUnits:13,occupancyPct:55}],definitionKey:'same'});
 const result=await finish(run());expect(result.sync.freshness).toBe('STALE');expect(f.docs.get(scope)).toEqual(original);expect(f.docs.get(historyScope)).toEqual(history);
});

it('reuses all established completed reports without repeating immutable historical provider reads',async()=>{
 for(const day of ['2026-11-09','2026-11-10','2026-11-11','2026-11-12','2026-11-13','2025-11-14','2025-11-30'])f.docs.set(`canonical:${property}:reporting-${day}`,{revision:3,state:{schemaVersion:1,domain:`reporting-${day}`,propertyId:property,source:'CLOUDBEDS_REPORTING',syncedAt:now,serviceDate:day,attempts:1,data:report(day).data}});
 await finish(run());expect(f.report.mock.calls.map(([day])=>day)).toEqual([date]);
});

it('does not duplicate observed-date history when a later normal cycle updates the same day',async()=>{
 await finish(run());await finish(run());expect(f.docs.get(historyScope).state.snapshots.filter((row:any)=>row.observedDate===date)).toHaveLength(1);expect(f.docs.get(historyScope).state.snapshots[0].observedDate).toBe('2026-11-13');
});

it('preserves usable saved financial inputs when optional private-room demand fails',async()=>{
 f.fetch.mockRejectedValue(new Error('Synthetic private demand unavailable'));
 await finish(run());const value=await getSavedRevenueInputs();
 expect(value.privateRooms).toBeNull();expect(value.coverage.privateRooms).toBe('UNAVAILABLE');expect(value.sourceConfirmations.privateRooms).toBeNull();expect(value.management).toMatchObject({today:{date}});expect(value.asOf).toBe(now);
});

it.each(['stale','wrong-date'] as const)('does not publish financial actuals from %s management even if recommendations are explicitly unavailable',async state=>{
 const asOf=state==='stale'?'2026-11-14T11:54:00.000Z':now;
 f.management.mockResolvedValue({data:{asOf,today:{date:state==='wrong-date'?'2026-11-13':date}},sync:{freshness:'LIVE',syncedAt:asOf}});
 f.collector.mockResolvedValue({ok:true,asOf:now,date,propertyId:property,status:'UNAVAILABLE',inventory:[],warnings:['Synthetic unavailable inventory'],definitionKey:'synthetic-published-v1'});
 await expect(finish(run())).rejects.toThrow('did not confirm current inputs');
 expect(f.docs.has(scope)).toBe(false);expect(f.save).not.toHaveBeenCalled();
});
