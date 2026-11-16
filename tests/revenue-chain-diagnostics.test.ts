import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),writes:[] as string[],allowed:true,failRead:false,failSave:false,conflict:false,network:vi.fn(),finance:vi.fn(),business:vi.fn(),management:vi.fn(),pms:vi.fn(),guests:vi.fn(),turnover:vi.fn(),items:vi.fn(),sales:vi.fn(),drinks:vi.fn(),week:vi.fn()}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>{if(f.failRead&&scope.endsWith(':revenue-strategy-inputs-v1'))throw new Error(privateMarker);return structuredClone(f.docs.get(scope)??null);},
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(s=>f.docs.has(s)).map(s=>[s,structuredClone(f.docs.get(s))])),
 readSharedDocumentFields:async(scope:string,fields:string[])=>{const row=f.docs.get(scope);return row?{...row,state:Object.fromEntries(fields.map(k=>[k,row.state[k]]))}:null;},
 saveSharedDocument:async(scope:string,state:any,revision:number)=>{f.writes.push(scope);if(scope===snapshotScope){if(f.failSave)throw new Error(privateMarker);if(f.conflict)return{ok:false};}if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false};const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);return{ok:true,document};},
}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:f.pms,getCanonicalCloudbedsGuests:f.guests,getCanonicalCloudbedsNationalities:async()=>({sync:{freshness:'LIVE'}}),getCanonicalCloudbedsFinance:f.finance,getCanonicalCloudbedsBusiness:f.business,getCanonicalCloudbedsReporting:async(day:string)=>report(day)}));
vi.mock('@/server/cloudbeds-management',()=>({getCanonicalCloudbedsManagement:f.management}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>({date})}));
vi.mock('@/server/turnover-source-refresh',()=>({refreshTurnoverSource:f.turnover}));
vi.mock('@/server/front-desk-automation',()=>({runFrontDeskAutomation:async()=>({ok:true})}));
vi.mock('@/server/capacity-control',()=>({getCapacityControlView:async()=>({})}));
vi.mock('@/server/scheduled-guest-controls',()=>({refreshScheduledGuestControls:async()=>({guestDataControl:null,dobThreeS:null,nationalityThreeS:null})}));
vi.mock('@/server/cloudbeds-travel-party',()=>({getCloudbedsTravelPartySummary:async()=>({}),getBirthdayPartyContexts:async()=>({})}));
vi.mock('@/server/cloudbeds-capacity',()=>({getCloudbedsCapacitySnapshot:async()=>({freshness:'LIVE'})}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({DOB_REFRESH_MS:600000,getCloudbedsDobSnapshot:async(input:any)=>({status:'COMPLETE',refreshSucceeded:true,date:input.date,horizonEnd:input.horizonEnd,lastAttemptAt:new Date().toISOString(),birthdays:{upcomingBirthdays:[]}})}));
vi.mock('@/server/future-occupancy-three-s',()=>({syncFutureOccupancyThreeSIfActivated:async()=>({ok:true})}));
vi.mock('@/server/accommodation-performance',()=>({refreshOverviewAccommodationPerformance:async()=>({today:{freshness:'CURRENT'}})}));
vi.mock('@/server/overview-financial-pulse',()=>({refreshOverviewBedFinancialFacts:async()=>({required:0,confirmed:0})}));
vi.mock('@/server/accounting-expenses',()=>({generateEndedAccountingMonth:async()=>({status:'NOT_DUE'})}));
vi.mock('@/server/bar-replenishment',()=>({refreshBarStockAlarms:async()=>({ok:true})}));
vi.mock('@/server/parrot-report-items',async original=>({...await original<typeof import('@/server/parrot-report-items')>(),getParrotSoldItemsReport:f.items}));
vi.mock('@/server/parrot',async original=>({...await original<typeof import('@/server/parrot')>(),getParrotInventorySnapshot:async()=>({freshness:'LIVE'})}));
vi.mock('@/server/parrot-today-fast',()=>({getFastParrotTodaySnapshot:f.sales}));
vi.mock('@/server/parrot-drink-game',async original=>({...await original<typeof import('@/server/parrot-drink-game')>(),getParrotDrinkGameTodaySnapshot:f.drinks}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:f.week}));
vi.mock('@/server/data-access',()=>({revenueStrategyReadPermissions:['REVENUE_STRATEGY_VIEW'],authorizeDataAccess:async()=>f.allowed?{user:{id:privateMarker}}:{response:Response.json({ok:false},{status:403})}}));

import {GET as nativeGet} from '@/app/api/system/live-source-refresh/route';
import {GET as readerGet} from '@/app/api/revenue/opportunities/route';
import {normalizeParrotSoldItems} from '@/server/parrot-report-items';
import {normalizeParrotSnapshot} from '@/server/parrot';
import {normalizeParrotDrinkGame} from '@/server/parrot-drink-game';
import {withCanonicalSourceRequest,emitRevenueDiagnostic} from '@/server/canonical-refresh-diagnostics';
const property='8335835769864192',date='2026-11-16',now='2026-11-16T12:00:00.000Z',snapshotScope=`canonical:${property}:revenue-strategy-inputs-v1`;
const privateMarker='private-guest financial-123456789 api-key-secret actor-private';
const report=(day:string)=>({data:{date:day,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',today:{roomRevenue:1000,totalRevenue:1100},monthToDate:{roomRevenue:3000,totalRevenue:3300}},sync:{syncedAt:now,freshness:'LIVE'}});
const run=()=>nativeGet(new Request('https://isolated.invalid/api/system/live-source-refresh',{headers:{authorization:'Bearer synthetic-cron-only'}}));
let logs:ReturnType<typeof vi.spyOn>;
const events=()=>logs.mock.calls.flatMap(([line])=>{try{const row=JSON.parse(String(line));return row.event==='revenue_collection_chain'?[row]:[];}catch{return[];}});
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(now));vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-cron-only');vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-private-only');
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY','VERCEL'])vi.stubEnv(key,'');
 f.docs.clear();f.writes=[];f.allowed=true;f.failRead=false;f.failSave=false;f.conflict=false;vi.clearAllMocks();logs=vi.spyOn(console,'info').mockImplementation(()=>{});
 f.docs.set('tools',{revision:1,state:{standards:[],calendarEvents:[]}});
 const clock=()=>new Date().toISOString();
 f.pms.mockImplementation(async()=>({data:{date,counts:{inHouseGuests:0}},sync:{freshness:'LIVE',ageMs:0}}));
 f.guests.mockImplementation(async()=>({data:{date,birthdayHorizonEnd:date,guests:[]},sync:{freshness:'LIVE',ageMs:0}}));f.turnover.mockResolvedValue({});
 f.finance.mockResolvedValue({data:{revenueReporting:report(date).data},sync:{syncedAt:now,freshness:'LIVE'}});f.business.mockResolvedValue({data:{propertyId:property},sync:{syncedAt:now,freshness:'LIVE'}});
 f.management.mockResolvedValue({data:{asOf:now,currency:'MXN',today:{date,privateMarker},forward14:[]},sync:{syncedAt:now,freshness:'LIVE'}});
 const empty=()=>({date,asOf:clock(),orders:[],items:[],truncated:false,rateLimitRemaining:null});
 f.items.mockImplementation(async()=>normalizeParrotSoldItems(empty()));f.sales.mockImplementation(async()=>normalizeParrotSnapshot(empty()));f.drinks.mockImplementation(async()=>normalizeParrotDrinkGame(empty()));f.week.mockImplementation(async()=>({freshness:'LIVE',refreshSucceeded:true,asOf:clock(),days:[{date,status:'LIVE'}]}));
 vi.stubGlobal('fetch',f.network.mockReset().mockImplementation(async()=>Response.json({success:true,data:[]})));
});
afterEach(()=>{for(const marker of privateMarker.split(' '))expect(JSON.stringify(events())).not.toContain(marker);vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('links the actual configured native GET/default collector, accepted save and fresh authorized reader without extra IO',async()=>{
 const result=await run();expect(result.status).toBe(200);const sourceRequest=result.headers.get('x-houseos-source-request-id');
 const outcomes=events().filter(e=>e.requestId===sourceRequest).map(e=>e.outcome);expect(outcomes).toEqual(expect.arrayContaining(['NATIVE_ENTRY','FINANCIAL_STARTED','COLLECTOR_STARTED','COLLECTED','SAVE_ATTEMPT','SAVED']));
 const saved=events().find(e=>e.outcome==='SAVED');expect(saved).toMatchObject({propertyId:property,domain:'revenue-strategy-inputs-v1',revision:1,syncedAt:now,serviceDate:date,receiptConfirmed:true});
 expect(saved.snapshotKey).toMatch(/^[a-f0-9]{24}$/);const writes=f.writes.length,calls=f.network.mock.calls.length;
 const read=await readerGet();expect(read.status).toBe(200);const accepted=events().find(e=>e.requestId===read.headers.get('x-houseos-source-request-id')&&e.outcome==='READER_ACCEPTED');expect(accepted).toMatchObject({snapshotKey:saved.snapshotKey,revision:1,asOf:now,syncedAt:now});
 expect(f.writes).toHaveLength(writes);expect(f.network).toHaveBeenCalledTimes(calls);expect(events().some(e=>e.outcome==='NOT_REACHED')).toBe(false);
});
it('logs a declined budget gate, without calling the collector or changing core HTTP200',async()=>{
 f.guests.mockImplementation(async()=>{vi.setSystemTime(Date.parse(now)+190000);return{data:{date,birthdayHorizonEnd:date,guests:[]},sync:{freshness:'LIVE',ageMs:0}};});
 expect((await run()).status).toBe(200);expect(events()).toContainEqual(expect.objectContaining({outcome:'NOT_REACHED',reason:'ADMISSION_DECLINED',admitted:false,remainingMs:20000}));expect(f.finance).not.toHaveBeenCalled();expect(f.docs.has(snapshotScope)).toBe(false);
});
it('distinguishes an existing claimed slot and required-core rejection',async()=>{
 await run();logs.mockClear();expect((await run()).status).toBe(200);expect(events()).toContainEqual(expect.objectContaining({outcome:'NOT_REACHED',reason:'SLOT_NOT_DUE'}));
 f.docs.clear();logs.mockClear();f.turnover.mockResolvedValue({turnoverGovernance:{privateMarker}});expect((await run()).status).toBe(503);expect(events()).toContainEqual(expect.objectContaining({outcome:'NOT_REACHED',reason:'CORE_NOT_CONFIRMED'}));
});
it('shows the financial prerequisite or management read that prevents collector entry',async()=>{
 f.finance.mockRejectedValue(new Error(privateMarker));expect((await run()).status).toBe(200);expect(events()).toContainEqual(expect.objectContaining({outcome:'NOT_REACHED',reason:'FINANCIAL_PREREQUISITE',financeFulfilled:false,businessFulfilled:true}));
 f.docs.clear();logs.mockClear();f.finance.mockResolvedValue({data:{revenueReporting:report(date).data},sync:{syncedAt:now,freshness:'LIVE'}});f.management.mockRejectedValue(new Error(privateMarker));expect((await run()).status).toBe(200);expect(events()).toContainEqual(expect.objectContaining({outcome:'NOT_REACHED',reason:'MANAGEMENT_READ'}));
});
it('classifies canonical read failure before collection and a mandatory collector qualification rejection',async()=>{
 f.failRead=true;await run();expect(events()).toContainEqual(expect.objectContaining({outcome:'NOT_REACHED',reason:'CANONICAL_READ_FAILED',canonicalStage:'CACHE_READ'}));expect(events().some(e=>e.outcome==='COLLECTOR_STARTED')).toBe(false);
 f.failRead=false;f.docs.clear();logs.mockClear();f.management.mockResolvedValue({data:{asOf:'2026-11-16T11:54:00.000Z',today:{date}},sync:{freshness:'LIVE'}});await run();expect(events()).toContainEqual(expect.objectContaining({outcome:'COLLECTOR_REJECTED',reason:'MANAGEMENT_NOT_CURRENT',ageMs:360000}));expect(f.docs.has(snapshotScope)).toBe(false);
});
it.each(['write','cas'] as const)('distinguishes %s persistence failure from collection and never reports SAVED',async kind=>{
 f.failSave=kind==='write';f.conflict=kind==='cas';await run();expect(events().some(e=>e.outcome==='COLLECTED')).toBe(true);expect(events()).toContainEqual(expect.objectContaining({outcome:'SAVE_FAILED',canonicalStage:kind==='write'?'CACHE_WRITE':'CAS_RETRY'}));expect(events().some(e=>e.outcome==='SAVED')).toBe(false);expect(f.writes.filter(s=>s===snapshotScope)).toHaveLength(kind==='write'?1:2);
});
it.each(['schema','property','date','management-date','revenue-date','revenue-property','expired','future','clock','envelope','missing'] as const)('records the precise %s reader rejection using only the existing read',async kind=>{
 await run();const row=f.docs.get(snapshotScope),source=row.state.data;
 const reasons={schema:'SCHEMA_MISMATCH',property:'PROPERTY_MISMATCH',date:'DATE_MISMATCH','management-date':'MANAGEMENT_DATE_MISMATCH','revenue-date':'REVENUE_DATE_MISMATCH','revenue-property':'REVENUE_PROPERTY_MISMATCH',expired:'SOURCE_EXPIRED',future:'SOURCE_TIME_INVALID_OR_FUTURE',clock:'ENVELOPE_CLOCK_MISMATCH',envelope:'NO_USABLE_SOURCE',missing:'NO_USABLE_SOURCE'};
 if(kind==='schema')source.schemaVersion=2;if(kind==='property')source.propertyId=privateMarker;if(kind==='date')source.date='2026-11-15';if(kind==='management-date')source.management.today.date='2026-11-15';if(kind==='revenue-date')source.revenue.date='2026-11-15';if(kind==='revenue-property')source.revenue.propertyId=privateMarker;if(kind==='expired')source.asOf='2026-11-16T11:44:00.000Z';if(kind==='future')source.asOf='2026-11-16T12:01:00.000Z';if(kind==='clock')row.state.syncedAt='2026-11-16T11:59:00.000Z';if(kind==='envelope')row.state.schemaVersion=2;if(kind==='missing')f.docs.delete(snapshotScope);
 logs.mockClear();const writes=f.writes.length,calls=f.network.mock.calls.length;expect((await readerGet()).status).toBe(503);expect(events()).toContainEqual(expect.objectContaining({outcome:'READER_REJECTED',reason:reasons[kind]}));expect(events().find(e=>e.outcome==='READER_READ')).toMatchObject({documentPresent:kind!=='missing',envelopeValid:!['missing','envelope'].includes(kind)});expect(f.writes).toHaveLength(writes);expect(f.network).toHaveBeenCalledTimes(calls);
});
it('does not log unauthorized reads or let a broken diagnostic sink change success',async()=>{
 f.allowed=false;expect((await readerGet()).status).toBe(403);expect(events()).toEqual([]);logs.mockImplementation(()=>{throw Error(privateMarker);});expect((await run()).status).toBe(200);expect(f.docs.has(snapshotScope)).toBe(true);
});
it('allowlists metadata and suppresses malformed clocks, arbitrary errors, payloads and identities',async()=>{
 await withCanonicalSourceRequest(async()=>{emitRevenueDiagnostic(property,'READER_REJECTED',{reason:privateMarker,sourceDate:privateMarker,asOf:privateMarker,revision:-5,financialPayload:privateMarker,actor:privateMarker,remainingMs:1e20},new Error(privateMarker));return Response.json({ok:true});});
 expect(events()[0]).toMatchObject({sourceDate:null,asOf:null,revision:null,remainingMs:86400000,errorCode:'UNKNOWN'});expect(events()[0]).not.toHaveProperty('reason');expect(events()[0]).not.toHaveProperty('financialPayload');expect(events()[0]).not.toHaveProperty('actor');
});
it('rejects invalid calendar dates in diagnostic clocks without altering the request',async()=>{
 await withCanonicalSourceRequest(async()=>{emitRevenueDiagnostic(property,'READER_READ',{asOf:'2026-02-31T12:00:00Z',sourceDate:'2026-02-31',syncedAt:now,revision:1});return Response.json({ok:true});});
 expect(events()[0]).toMatchObject({asOf:null,sourceDate:null,syncedAt:now,revision:1});
});
