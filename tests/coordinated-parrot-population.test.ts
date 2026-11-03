import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),calls:[] as string[],writes:0}));
vi.mock('@/server/house-store',()=>({getSharedDocument:vi.fn(async(scope:string)=>structuredClone(f.docs.get(scope)||null)),saveSharedDocument:vi.fn(async(scope:string,state:any,revision:number)=>{if((f.docs.get(scope)?.revision||0)!==revision)return{ok:false};const document={revision:revision+1,state:structuredClone(state)};f.docs.set(scope,document);f.writes++;return{ok:true,document}})}));
vi.mock('@/server/integration-secrets',()=>({getIntegrationSecret:async()=>'synthetic-test-only'}));
vi.mock('@/server/shared-refresh-lease',()=>({tryAcquireSharedRefreshLease:async()=>({acquired:true}),releaseSharedRefreshLease:async()=>{},waitForSharedSnapshot:async()=>null}));
import {getParrotSoldItemsReport} from '@/server/parrot-report-items';
import {getFastParrotTodaySnapshot} from '@/server/parrot-today-fast';
import {getParrotSalesSnapshot} from '@/server/parrot';
import {getParrotDrinkGameTodaySnapshot} from '@/server/parrot-drink-game';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
import {parrotLiveScope} from '@/server/parrot-live-population';
const date='2026-11-03',asOf='2026-11-03T20:00:00Z';
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(asOf));f.docs.clear();f.calls=[];f.writes=0;f.docs.set('parrot-inventory-apapacho',{revision:1,state:{items:[]}});
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL)=>{const u=new URL(input);if(u.hostname!=='api.parrot.rest')throw Error('Unexpected provider');f.calls.push(u.pathname);const page=Number(u.searchParams.get('page')),size=Number(u.searchParams.get('pageSize'));
 const all=u.pathname.endsWith('/v1/orders')?[{uuid:'SYNTH-O',status:'FINISHED',total:50350,totalPrice:50350,totalDiscounts:0,createdAt:date+'T12:00:00-06:00'}]:Array.from({length:906},(_,i)=>({uuid:'SYNTH-I-'+i,orderUuid:'SYNTH-O',itemName:i%2?'Lager':'Juice',categoryName:i%2?'Beer':'Soft drinks',quantity:1+(i<101?1:0),total:50*(1+(i<101?1:0)),itemStatus:'ACTIVE',createdAt:date+'T12:30:00-06:00'}));
 return new Response(JSON.stringify({data:all.slice(page*size,(page+1)*size),pagination:{next:(page+1)*size<all.length?page+1:null}}),{headers:{'x-rate-limit-remaining':'50'}});
 }));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
it('ordinary missing reads remain Unknown and never start the provider',async()=>{
 await expect(getParrotSoldItemsReport(date)).rejects.toThrow('unknown');await expect(getFastParrotTodaySnapshot()).rejects.toThrow('unknown');expect(f.calls).toHaveLength(0);expect(f.writes).toBe(0);
});
it('atomically commits >600 rows once and shares identical 1007 units with all current-day readers',async()=>{
 const report=await withLiveSourceRefresh('8335835769864192','PARROT',()=>getParrotSoldItemsReport(date));expect(report.summary.quantity).toBe(1007);expect(report.coverage.itemsFetched).toBe(906);expect(f.docs.get(parrotLiveScope(date)).state.liveSales.summary.itemsSold).toBe(1007);expect(report).not.toHaveProperty('liveSales');expect(report).not.toHaveProperty('liveDrinkGame');expect(report).not.toHaveProperty('coordinatedVersion');expect(f.writes).toBe(1);expect(f.calls).toHaveLength(11);
 f.calls=[];const reads=await Promise.all([getFastParrotTodaySnapshot(),getParrotSalesSnapshot(date),getParrotSoldItemsReport(date)]);
 const drinks=await getParrotDrinkGameTodaySnapshot();expect(drinks.summary.drinks).toBe(503);expect(drinks.asOf).toBe(report.asOf);
 expect(reads[0].summary.itemsSold).toBe(1007);expect(reads[1].summary.itemsSold).toBe(1007);expect(reads[2].summary.quantity).toBe(1007);expect(reads[0].asOf).toBe(reads[2].asOf);expect(f.calls).toHaveLength(0);expect(f.writes).toBe(1);
});
it('does not expose an independently truncated legacy sales population as coordinated truth',async()=>{
 f.docs.set('parrot-sales-'+date,{state:{ok:true,source:'parrot',date,asOf,summary:{itemsSold:691},coverage:{itemsFetched:600,truncated:false}}});
 await expect(getFastParrotTodaySnapshot()).rejects.toThrow('unknown');expect(f.calls).toHaveLength(0);
});
it('keeps stale partial populations explicitly incomplete and never fills future hours',async()=>{
 const report=await withLiveSourceRefresh('8335835769864192','PARROT',()=>getParrotSoldItemsReport(date));report.coverage.itemsComplete=false;report.coverage.hourlyComplete=false;report.coverage.truncated=true;f.docs.get(parrotLiveScope(date)).state.coverage=report.coverage;
 vi.setSystemTime(new Date(Date.parse(asOf)+6*60000));const read=await getParrotSoldItemsReport(date);expect(read.freshness).toBe('STALE');expect(read.sourceState).toBe('INCOMPLETE');expect(read.asOf).toBe(report.asOf);expect(read.hourlyMix.some(h=>h.hour==='23:00')).toBe(false);
});
