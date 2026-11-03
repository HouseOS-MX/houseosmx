import {writeFileSync} from 'node:fs';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),calls:0,writes:0,archive:new Map<string,any>(),afterRead:null as null|((scope:string)=>void)}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>{const value=structuredClone(f.docs.get(scope)??null);f.afterRead?.(scope);return value;},saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false,current:f.docs.get(scope)};const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);f.writes++;return{ok:true,document};}}));
vi.mock('@/server/integration-secrets',()=>({getIntegrationSecret:async()=>'synthetic-only'}));
vi.mock('@/server/backend-revision-bus',()=>({privateRevisionReadiness:async()=>true}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>({sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-03'}}),getCanonicalCloudbedsGuests:async()=>({sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-03'}})}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:async()=>f.archive}));
import {getParrotSoldItemsReport,normalizeParrotSoldItems} from '@/server/parrot-report-items';
import {normalizeParrotSnapshot} from '@/server/parrot';
import {getFastParrotTodaySnapshot} from '@/server/parrot-today-fast';
import {getParrotDrinkGameTodaySnapshot,normalizeParrotDrinkGame} from '@/server/parrot-drink-game';
import {refreshLiveSource,LIVE_PROPERTY} from '@/server/live-source-refresh';
import {GET} from '@/app/api/system/live-source-refresh/route';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
const date='2026-11-03',legacyScope='parrot-report-items-'+date,liveScope='parrot-live-population-v1:8335835769864192:'+date;
const orders=[{uuid:'SYNTH-O',status:'FINISHED',total:50350,totalPrice:50350,totalDiscounts:0,createdAt:date+'T12:00:00-06:00'}];
const items=Array.from({length:906},(_,i)=>({uuid:'SYNTH-I-'+i,orderUuid:'SYNTH-O',itemName:i%2?'Lager':'Juice',categoryName:i%2?'Beer':'Soft drinks',quantity:1+(i<91||i>=600&&i<610?1:0),total:50,itemStatus:'ACTIVE',createdAt:date+'T12:30:00-06:00'}));
const ready=()=>GET(new Request('https://synthetic.invalid/api/system/live-source-refresh?status=1',{headers:{authorization:'Bearer synthetic-only'}}));
async function bootstrap(){
 for(const at of ['20:00:02','20:05:00']){
  vi.setSystemTime(new Date('2026-11-03T'+at+'Z'));
  expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',async()=>[{name:'synthetic-pms',ok:true}])).status).toBe('CONFIRMED');
  expect((await refreshLiveSource(LIVE_PROPERTY,'PARROT',async()=>{const report=await getParrotSoldItemsReport(date,{refresh:true});return[{name:'current-day-items-and-orders',ok:report.coverage.itemsComplete&&report.coverage.hourlyComplete}];})).status).toBe('CONFIRMED');
 }
}
function oldWriter(){const report=normalizeParrotSoldItems({date,asOf:new Date().toISOString(),orders,items,truncated:false,rateLimitRemaining:50});f.docs.set(legacyScope,{revision:25,state:report});return structuredClone(report);}
function population(asOf:string,subset=items,truncated=false,orderRows=orders){
 const input={date,asOf,orders:orderRows,items:subset,truncated,rateLimitRemaining:50};
 return{...normalizeParrotSoldItems(input),coordinatedVersion:1,propertyId:LIVE_PROPERTY,liveSales:normalizeParrotSnapshot(input),liveDrinkGame:normalizeParrotDrinkGame(input)};
}
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-03T20:00:02Z'));vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');
 f.docs.clear();f.calls=0;f.writes=0;f.archive.clear();f.afterRead=null;f.docs.set('parrot-inventory-apapacho',{revision:1,state:{items:[]}});
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL)=>{const url=new URL(input);if(url.hostname!=='api.parrot.rest')throw Error('External access forbidden');f.calls++;const rows=url.pathname.endsWith('/v1/orders')?orders:items,page=Number(url.searchParams.get('page')),size=Number(url.searchParams.get('pageSize'));return Response.json({data:rows.slice(page*size,(page+1)*size),pagination:{next:(page+1)*size<rows.length?page+1:null}});}));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
it.each(['bootstrap','after promotion'])('an older deployment report cannot destroy coordinated readers during %s',async stage=>{
 await bootstrap();expect((await ready()).status).toBe(200);vi.setSystemTime(new Date('2026-11-03T20:05:02Z'));const legacy=oldWriter(),calls=f.calls,writes=f.writes;
 const readers=await Promise.allSettled([getFastParrotTodaySnapshot(),getParrotDrinkGameTodaySnapshot(),getParrotSoldItemsReport(date)]),activation=await ready();
 const evidence={stage,legacySchema:legacy.schemaVersion,legacyHasProjections:'liveSales' in legacy||'liveDrinkGame' in legacy,readerStates:readers.map(r=>r.status),activationStatus:activation.status,activation:await activation.json(),salesUnits:readers[0].status==='fulfilled'?readers[0].value.summary.itemsSold:null,drinkUnits:readers[1].status==='fulfilled'?readers[1].value.summary.drinks:null,reportUnits:readers[2].status==='fulfilled'?readers[2].value.summary.quantity:null,providerCallsDuringReads:f.calls-calls,writesDuringReads:f.writes-writes};
 if(process.env.PARROT_CUTOVER_EVIDENCE)writeFileSync(process.env.PARROT_CUTOVER_EVIDENCE,JSON.stringify(evidence,null,2));
 expect(evidence).toMatchObject({readerStates:['fulfilled','fulfilled','fulfilled'],activationStatus:200,providerCallsDuringReads:0,writesDuringReads:0});
 expect((readers[0] as PromiseFulfilledResult<any>).value.summary.itemsSold).toBe(1007);expect((readers[1] as PromiseFulfilledResult<any>).value.summary.drinks).toBe(503);
 expect(f.docs.get(legacyScope).state).toEqual(legacy);
});
const corruptions:Array<[string,(state:any)=>void]>=[
 ['missing sales',s=>{delete s.liveSales;}],['missing Drink Game',s=>{delete s.liveDrinkGame;}],
 ['wrong report date',s=>{s.date='2026-11-02';}],['wrong sales date',s=>{s.liveSales.date='2026-11-02';}],['wrong Drink Game date',s=>{s.liveDrinkGame.date='2026-11-02';}],
 ['wrong sales timestamp',s=>{s.liveSales.asOf='2026-11-03T20:04:59Z';}],['wrong Drink Game timestamp',s=>{s.liveDrinkGame.asOf='2026-11-03T20:04:59Z';}],
 ['wrong property',s=>{s.propertyId='another-property';}],['missing version marker',s=>{delete s.coordinatedVersion;}],
 ['sales has a different population',s=>{s.liveSales.coverage.itemsFetched=600;}],['Drink Game has a different population',s=>{s.liveDrinkGame.coverage.itemsFetched=600;}],
 ['mismatched sales units',s=>{s.liveSales.summary.itemsSold=691;}],['mismatched drink totals',s=>{s.liveDrinkGame.summary.drinks=999;}],
 ['incomplete item coverage',s=>{s.coverage.itemsComplete=false;}],['incomplete hourly coverage',s=>{s.coverage.hourlyComplete=false;}],
 ['sales truncated',s=>{s.liveSales.coverage.truncated=true;}],['Drink Game truncated',s=>{s.liveDrinkGame.coverage.truncated=true;}],
 ['stale sales response',s=>{s.liveSales.freshness='STALE';}],['stale Drink Game response',s=>{s.liveDrinkGame.freshness='STALE';}],
 ['missing sales hourly population',s=>{s.liveSales.hourly=[];}],['missing Drink Game hourly population',s=>{s.liveDrinkGame.hourly=[];}],['missing report hourly population',s=>{s.hourlyMix=[];}],
];
it.each(corruptions)('readiness rejects %s despite successful producer intervals',async(_name,corrupt)=>{
 await bootstrap();expect((await ready()).status).toBe(200);corrupt(f.docs.get(liveScope).state);const calls=f.calls,writes=f.writes;
 const result=await ready();expect(result.status).toBe(503);expect(await result.json()).toMatchObject({ok:false,cadenceReady:true,parrotReadersReady:false,savedEvidenceReady:false});
 expect(f.calls).toBe(calls);expect(f.writes).toBe(writes);
});
it.each([6,16,-1])('does not certify a %s minute source clock even with fresh producer completion',async minutes=>{
 await bootstrap();f.docs.get(liveScope).state=population(new Date(Date.now()-minutes*60000).toISOString());expect((await ready()).status).toBe(503);
});
it('retains partial observed units without certifying complete coverage or future hours',async()=>{
 await bootstrap();f.docs.get(liveScope).state=population(new Date().toISOString(),items.slice(0,600),true);
 expect((await getParrotSoldItemsReport(date)).summary.quantity).toBe(691);expect((await getFastParrotTodaySnapshot()).summary.itemsSold).toBe(691);
 expect((await getParrotDrinkGameTodaySnapshot()).summary.drinks).toBe(345);
 expect((await getParrotSoldItemsReport(date)).sourceState).toBe('INCOMPLETE');expect((await ready()).status).toBe(503);
 expect((await getParrotSoldItemsReport(date)).hourlyMix.some(h=>h.hour==='23:00')).toBe(false);
});
it('rejects mixed consumer revisions during a concurrent producer commit and recovers on a coherent reread',async()=>{
 await bootstrap();vi.setSystemTime(new Date('2026-11-03T20:05:02Z'));let swapped=false;
 f.afterRead=scope=>{if(scope===liveScope&&!swapped){swapped=true;f.docs.get(liveScope).state=population('2026-11-03T20:05:01.000Z');}};
 expect((await ready()).status).toBe(503);f.afterRead=null;expect((await ready()).status).toBe(200);
});
it('preserves legacy reports and archived closed days for rollback without copying new data into old scopes',async()=>{
 const legacy=oldWriter(),legacyDocument=structuredClone(f.docs.get(legacyScope));await bootstrap();
 expect(f.docs.get(legacyScope)).toEqual(legacyDocument);expect(legacy).not.toHaveProperty('liveSales');
 const prior='2026-11-02',archive={lastSyncAt:'2026-11-03T06:30:00Z',itemDetail:{orders:orders.map(o=>({...o,createdAt:o.createdAt.replace(date,prior)})),items:items.map(i=>({...i,createdAt:i.createdAt.replace(date,prior)}))}};
 f.archive.set(prior,archive);const before=JSON.stringify([...f.docs]),calls=f.calls,writes=f.writes;
 const closed=await getParrotSoldItemsReport(prior);expect(closed.sourceState).toBe('CLOSED');expect(closed.summary.quantity).toBe(1007);expect(closed.coverage.source).toBe('ARCHIVE');
 expect(JSON.stringify([...f.docs])).toBe(before);expect(f.calls).toBe(calls);expect(f.writes).toBe(writes);expect(f.archive.get(prior)).toEqual(archive);
});
it('treats genuinely complete zero populations as available, not as missing evidence',async()=>{
 await bootstrap();f.docs.get(liveScope).state=population(new Date().toISOString(),[],false,[]);expect((await ready()).status).toBe(200);
 expect((await getFastParrotTodaySnapshot()).summary.itemsSold).toBe(0);expect((await getParrotDrinkGameTodaySnapshot()).summary.drinks).toBe(0);
});
it('fails activation when only a compatible legacy report remains, without provider fallback',async()=>{
 await bootstrap();oldWriter();f.docs.delete(liveScope);const calls=f.calls,writes=f.writes;
 expect((await ready()).status).toBe(503);await expect(getFastParrotTodaySnapshot()).rejects.toThrow('unknown');await expect(getParrotDrinkGameTodaySnapshot()).rejects.toThrow('unknown');
 expect(f.calls).toBe(calls);expect(f.writes).toBe(writes);
});
it('keeps the internal compatibility namespace unavailable through generic shared-state access',()=>{
 expect(isAllowedSharedScope(liveScope)).toBe(false);
});
it('keeps readiness reads provider-free across midnight and inside a producer context',async()=>{
 await bootstrap();const calls=f.calls,writes=f.writes;
 await withLiveSourceRefresh(LIVE_PROPERTY,'PARROT',()=>getParrotSoldItemsReport(date,{savedOnly:true,refresh:true}));
 vi.setSystemTime(new Date('2026-11-04T06:00:00Z'));await expect(getParrotSoldItemsReport(date,{savedOnly:true})).rejects.toThrow('unknown');
 expect((await ready()).status).toBe(503);expect(f.calls).toBe(calls);expect(f.writes).toBe(writes);
});
