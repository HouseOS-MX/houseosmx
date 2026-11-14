import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultCommercialWave1Policy} from '@/domain/commercial-wave1';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
const f=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),readCanonical:vi.fn(),many:vi.fn(),canonical:vi.fn(),management:vi.fn(),report:vi.fn(),fetch:vi.fn(),source:null as any,policy:null as any,tools:null as any}));
vi.mock('@/server/house-store',()=>({getSharedDocument:f.read,readSharedDocumentFields:async(scope:string,fields:string[])=>{expect(scope).toBe('tools');expect(fields).toEqual(['standards','calendarEvents']);return{state:f.tools}},saveSharedDocument:f.save}));
vi.mock('@/server/canonical-data',()=>({getCanonicalData:f.canonical,readCanonicalData:f.readCanonical,readCanonicalDataMany:f.many}));
vi.mock('@/server/cloudbeds-management',()=>({getCanonicalCloudbedsManagement:f.management}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsReporting:f.report}));
import {getFinancialHealthV2ReadModel,saveFinancialHealthV2Policy} from '@/server/financial-health-v2';
import {getCommercialWave1ReadModel} from '@/server/commercial-wave1';
import {getRevenueStrategyReadModel,revenueDefinitionKey,revenueStandardSeed} from '@/server/revenue-strategy';
import {getSavedRevenueInputs,refreshSavedRevenueInputs} from '@/server/revenue-saved-inputs';

const property='8335835769864192',date='2026-11-14',asOf='2026-11-14T12:00:00.000Z';
const shift=(days:number)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86_400_000).toISOString().slice(0,10);
const delay=<T>(ms:number,value:T)=>new Promise<T>(resolve=>setTimeout(()=>resolve(value),ms));
const management=()=>({currency:'MXN',asOf,today:{date,roomRevenue:900,totalRevenue:1000,adr:120,revpar:60},monthToDate:{roomRevenue:600000,totalRevenue:650000,adr:120,revpar:60},forward14:Array.from({length:14},(_,i)=>({date:shift(i+1),bookedUnits:10,occupancyPct:50}))});
const report=(day:string)=>({data:{date:day,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',today:{totalRevenue:day.startsWith('2025')?900:1000,adr:100,revpar:50},monthToDate:{roomRevenue:day==='2025-11-30'?1000000:500000,adr:100,revpar:50}},sync:{syncedAt:asOf,freshness:'LIVE'}});
function source(){return{schemaVersion:1,propertyId:property,date,asOf,management:management(),revenue:{ok:true,status:'LIVE',asOf,date,propertyId:property,policy:{standardId:f.tools.standards[0].id,standardVersion:1,standardTitle:'Synthetic published policy',config:f.tools.standards[0].revenueStrategy},source:{},coverage:{},inventory:Array.from({length:14},(_,i)=>({date:shift(i),bookedUnits:10,occupancyPct:50})),upgradeOpportunities:[],eventCheckpoints:[],warnings:['Synthetic existing qualification']},revenueDefinitionKey:revenueDefinitionKey(f.tools),weekTotal:6000,priorDayReport:report('2025-11-14'),priorComparableResult:report('2025-11-14'),priorFullResult:report('2025-11-30'),privateRooms:{days:Array.from({length:61},(_,i)=>({date:shift(i),daysOut:i,bookedRooms:0,capacity:6,bookedPct:0,unknownAssignments:0,recommendation:null})),performance:[],bookedRoomIdsByDate:{}},history:{schemaVersion:1,snapshots:[{observedDate:shift(-1),observedAt:'2026-11-13T12:00:00.000Z',days:[{date,bookedUnits:8,occupancyPct:40}]}]},coverage:{management:'CONFIRMED',privateRooms:'CONFIRMED',history:'CONFIRMED',revenue:'LIVE'},sourceConfirmations:{management:asOf,forwardDemand:asOf,privateRooms:asOf}}}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(asOf));vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-isolated-key');
 for(const mock of [f.read,f.save,f.readCanonical,f.many,f.canonical,f.management,f.report,f.fetch])mock.mockReset();
 f.policy={...defaultCommercialWave1Policy(asOf),status:'PUBLISHED'};f.tools={standards:[revenueStandardSeed()],calendarEvents:[]};f.source=source();
 f.read.mockImplementation((scope:string)=>delay(10,{scope,revision:7,state:scope.startsWith('commercial-wave1:')?f.policy:scope==='tools'?f.tools:f.source.history}));
 f.readCanonical.mockImplementation(()=>delay(10,f.source?{data:f.source,sync:{syncedAt:f.source.asOf}}:null));
 f.many.mockResolvedValue(new Map());f.management.mockResolvedValue({data:management(),sync:{freshness:'LIVE',syncedAt:asOf}});f.report.mockImplementation((day:string)=>delay(30,report(day)));
 f.save.mockImplementation((scope:string,state:unknown,revision:number,actor:string)=>delay(5,{ok:true,document:{scope,state,revision:revision+1,updatedBy:actor}}));
 vi.stubGlobal('fetch',f.fetch.mockImplementation(()=>{throw Error('No provider call is allowed in a saved reader')}));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
const finish=async<T>(pending:Promise<T>)=>{const caught=pending.then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));await vi.runAllTimersAsync();const result=await caught;if(!result.ok)throw result.error;return result.value};

it.each(['normal','retained','missing','expired','wrong-property','wrong-date','future','schema','failure'] as const)('Revenue readers are provider/write-free with %s saved inputs',async state=>{
 if(state==='retained')f.source.asOf='2026-11-14T11:54:00.000Z';if(state==='missing')f.source=null;if(state==='expired')f.source.asOf='2026-11-14T11:44:00.000Z';if(state==='wrong-property')f.source.propertyId='other';if(state==='wrong-date')f.source.date=shift(-1);if(state==='future')f.source.asOf='2026-11-14T12:01:00.000Z';if(state==='schema')f.source.schemaVersion=2;if(state==='failure')f.readCanonical.mockRejectedValue(new Error('Synthetic saved storage unavailable'));
 const pending=Promise.allSettled([getFinancialHealthV2ReadModel(),getCommercialWave1ReadModel(),getRevenueStrategyReadModel()]);const results=await finish(pending);
 expect(results.map(r=>r.status)).toEqual(Array(3).fill(['normal','retained'].includes(state)?'fulfilled':'rejected'));
 for(const mock of [f.fetch,f.management,f.report,f.canonical,f.save])expect(mock).not.toHaveBeenCalled();
 if(state==='retained')for(const [index,result] of results.entries())if(result.status==='fulfilled'){expect(result.value).toMatchObject({asOf:index===2?asOf:'2026-11-14T11:54:00.000Z',freshness:{state:'LAST_CONFIRMED',confirmedAt:'2026-11-14T11:54:00.000Z'}})}
});

it('preserves existing math, source qualifications, pickup and policy revision using saved inputs',async()=>{
 const started=Date.now(),result=await finish(getFinancialHealthV2ReadModel());expect(Date.now()-started).toBe(10);
 expect(result.bedHealth).toMatchObject({floor:500000,priorYearFullMonth:1000000,growthTarget:1100000,governingTarget:1100000,actualMTD:600000,priorYearMTD:500000,historicalProgressPct:50,expectedByToday:550000,paceVariance:50000,remainingToTarget:500000,daysRemainingIncludingToday:17,requiredPerRemainingDay:29411.76,paceForecast:1200000,next14BookedRevenueEstimate:16800,actionableGapAtForecast:0,assessment:'FLOOR_SAFE_GROWTH_ON_TRACK'});
 expect(result.financial.actuals).toMatchObject({todayRevenue:1000,weekRevenue:6000,monthRevenue:650000,todayAdr:120});expect(result.demand.pickup[0]).toMatchObject({date,pickupUnits:2,bookedUnits:10,previousBookedUnits:8});expect(result.demand.warnings).toContain('Synthetic existing qualification');expect(result.policyRevision).toBe(7);expect(result.asOf).toBe(asOf);expect(f.save).not.toHaveBeenCalled();
});

it('uses the freshly saved policy/revision immediately without waiting for another provider cycle',async()=>{
 const first=await finish(getFinancialHealthV2ReadModel());f.policy.financial.monthlyBedRevenueFloor=1500000;f.read.mockImplementation((scope:string)=>delay(10,{scope,revision:8,state:f.policy}));
 const next=await finish(getFinancialHealthV2ReadModel());expect(first.bedHealth.governingTarget).toBe(1100000);expect(next.bedHealth.governingTarget).toBe(1500000);expect(next.policyRevision).toBe(8);expect(next.asOf).toBe(asOf);expect(f.management).not.toHaveBeenCalled();
});

it('keeps absent prior-year history unavailable and the original even-pace fallback',async()=>{
 f.source.priorComparableResult=null;f.source.priorFullResult=null;f.source.priorDayReport=null;const result=await finish(getFinancialHealthV2ReadModel());
 expect(result.bedHealth.priorYearFullMonth).toBeNull();expect(result.bedHealth.priorYearMTD).toBeNull();expect(result.bedHealth.growthTarget).toBeNull();expect(result.bedHealth.governingTarget).toBe(500000);expect(result.bedHealth.historicalProgressPct).toBe(46.67);expect(result.financial.growth.every(row=>row.priorYear===null)).toBe(true);
});

it('does not reuse recommendations after the published Standard or calendar input changes',async()=>{
 f.tools.standards[0].version=2;for(const read of [getRevenueStrategyReadModel,getFinancialHealthV2ReadModel,getCommercialWave1ReadModel])await expect(finish<unknown>(read())).rejects.toThrow('Published Revenue definitions changed');expect(f.fetch).not.toHaveBeenCalled();expect(f.save).not.toHaveBeenCalled();
});

it('returns 15 concurrent saved reads with independent fresh policy revisions and no provider or producer work',async()=>{
 let revision=10;f.read.mockImplementation((scope:string)=>delay(10,{scope,revision:revision++,state:f.policy}));const result=await finish(Promise.all(Array.from({length:15},()=>getFinancialHealthV2ReadModel())));
 expect(new Set(result.map(row=>row.policyRevision)).size).toBe(15);for(const mock of [f.fetch,f.management,f.report,f.canonical,f.save])expect(mock).not.toHaveBeenCalled();
});

it('does not collect or mutate Revenue outside the existing producer capability',async()=>{
 await expect(refreshSavedRevenueInputs()).rejects.toThrow('shared refresh');expect(f.canonical).not.toHaveBeenCalled();expect(f.fetch).not.toHaveBeenCalled();expect(f.save).not.toHaveBeenCalled();
});

it('keeps existing policy-save expected revision and real actor attribution unchanged',async()=>{
 const saved=await finish(saveFinancialHealthV2Policy(f.policy,23,'Synthetic authorized actor'));expect(saved.ok).toBe(true);expect(f.save.mock.calls[0]).toEqual([`commercial-wave1:${property}`,expect.objectContaining({updatedBy:'Synthetic authorized actor'}),23,'Synthetic authorized actor']);expect(f.fetch).not.toHaveBeenCalled();
});

it('runs collection once even when the existing canonical writer re-enters its failed loader',async()=>{
 f.tools={standards:[],calendarEvents:[]};
 f.read.mockImplementation((scope:string)=>Promise.resolve({scope,revision:7,state:scope==='tools'?{standards:[],calendarEvents:[]}:scope.startsWith('commercial-wave1:')?f.policy:f.source.history}));
 f.fetch.mockRejectedValue(new Error('Synthetic upstream failure'));
 f.canonical.mockImplementation(async options=>{for(let i=0;i<3;i++)await options.loader().catch(()=>null);throw Error('No new confirmation')});
 await expect(finish(withLiveSourceRefresh(property,'CLOUDBEDS',()=>refreshSavedRevenueInputs()))).rejects.toThrow('No new confirmation');expect(f.fetch).toHaveBeenCalledTimes(1);expect(f.management).toHaveBeenCalledTimes(1);expect(f.save).not.toHaveBeenCalled();
});
