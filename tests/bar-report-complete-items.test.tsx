// Producer regression: scheduled refresh capability; saved-only reads are covered separately.
vi.mock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {BarHourlyMixChart} from '@/components/BarHourlyMixChart';
const shared=vi.hoisted(()=>({docs:new Map<string,any>()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:vi.fn(async(scope:string)=>shared.docs.get(scope)),saveSharedDocument:vi.fn(async()=>({ok:true}))}));
vi.mock('@/server/integration-secrets',()=>({getIntegrationSecret:vi.fn(async()=> 'synthetic-test-key')}));
vi.mock('@/server/shared-refresh-lease',()=>({tryAcquireSharedRefreshLease:vi.fn(async()=>({acquired:true})),releaseSharedRefreshLease:vi.fn(async()=>{}),waitForSharedSnapshot:vi.fn()}));
import {getParrotSoldItemsReport,normalizeParrotSoldItems} from '@/server/parrot-report-items';
import {calculateAlcoholEconomics} from '@/domain/bar-alcohol';
import {parrotLiveScope} from '@/server/parrot-live-population';

const date='2026-11-01';
const order={uuid:'SYNTH-O',status:'FINISHED',total:50350,totalPrice:50350,totalDiscounts:0};
// Synthetic, intentionally reproduces the incident's 600/691 versus 906/1007 shape.
const items=()=>Array.from({length:906},(_,i)=>({uuid:`SYNTH-I-${i}`,orderUuid:order.uuid,itemName:i%2?'Lager':'Juice',categoryName:i%2?'Beer':'Soft drinks',itemStatus:'ACTIVE',quantity:1+(i<91||i>=896?1:0),total:50*(1+(i<91||i>=896?1:0)),createdAt:`${date}T${String(i<600?Math.floor(i/34):18+i%6).padStart(2,'0')}:30:00-06:00`}));
let calls:URL[],rows:ReturnType<typeof items>,sync:any[],badCount:boolean;
function archiveFetch(input:string|URL){
 const u=new URL(input);calls.push(u);
 if(u.hostname!=='synthetic.invalid')throw new Error('Unexpected provider access');
 const orders=[{service_date:date,parrot_order_uuid:order.uuid,status:'FINISHED',total:order.total,total_discounts:0,gross_total:order.total,created_at:`${date}T12:00:00-06:00`,finished_at:`${date}T23:00:00-06:00`,customers_count:1}];
 const archived=rows.map(r=>({service_date:date,parrot_item_uuid:r.uuid,parrot_order_uuid:r.orderUuid,item_name:r.itemName,category_name:r.categoryName,item_status:r.itemStatus,quantity:r.quantity,total:r.total,created_at:r.createdAt}));
 const all=u.pathname.endsWith('sync_runs')?sync:u.pathname.endsWith('parrot_orders_history')?orders:archived;
 const offset=Number(u.searchParams.get('offset')),limit=Number(u.searchParams.get('limit'));
 return Promise.resolve(new Response(JSON.stringify(all.slice(offset,offset+limit)),{headers:{'content-range':`*/${all.length+(badCount&&offset?1:0)}`}}));
}
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-02T15:00:00Z'));vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');rows=items();calls=[];badCount=false;sync=[{id:1,sync_date:date,completed_at:'2026-11-02T13:15:00Z',orders_seen:1,items_seen:906}];shared.docs.clear();shared.docs.set('parrot-inventory-apapacho',{state:{items:[]}});vi.stubGlobal('fetch',vi.fn(archiveFetch))});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals()});

describe('complete archived Bar item population',()=>{
 it('reproduces 600 rows / 691 units, then reads all 906 rows / 1007 units without Parrot or writes',async()=>{
  const partial=normalizeParrotSoldItems({date,asOf:new Date().toISOString(),orders:[order],items:rows.slice(0,600),truncated:true,rateLimitRemaining:17});
  expect(partial.summary.quantity).toBe(691);expect(partial.sourceState).toBe('INCOMPLETE');
  const full=await getParrotSoldItemsReport(date);
  expect(full.coverage).toMatchObject({source:'ARCHIVE',itemsFetched:906,itemsComplete:true,hourlyComplete:true,truncated:false});
  expect(full.sourceState).toBe('CLOSED');expect(full.summary.quantity).toBe(1007);expect(full.financial.itemsSold).toBe(1007);
  expect(full.hourlyMix.reduce((n,h)=>n+h.beer+h.other,0)).toBe(1007);
  expect(full.items.reduce((n,i)=>n+i.quantity,0)).toBe(1007);
  expect(full.hourlyMix.find(h=>h.hour==='23:00')!.beer+full.hourlyMix.find(h=>h.hour==='23:00')!.other).toBeGreaterThan(0);
  expect(calls).toHaveLength(5);expect(calls.filter(u=>u.pathname.endsWith('parrot_order_items_history'))).toHaveLength(2);
  expect(calls.every(u=>!u.searchParams.get('select')?.split(',').includes('raw'))).toBe(true);
  expect((await import('@/server/house-store')).saveSharedDocument).not.toHaveBeenCalled();
  const economics=calculateAlcoholEconomics({items:full.items,supplies:[{name:'Lager',price:20,priceWithTaxes:20,presentationUnit:'piece',recipeUnit:'piece',presentationToRecipeMultiplier:1}],costSource:{status:'CURRENT',asOf:null,message:'Synthetic'}});
  expect(economics.beer.units).toBe(full.hourlyMix.reduce((n,h)=>n+h.beer,0));expect(economics.beer.matchedSales).toBe(economics.beer.sales);expect(economics.beer.estimatedGrossProfit).toBe(economics.beer.matchedSales-economics.beer.estimatedCost!);
 });
 it('rechecks the archive rather than returning a retained truncated report',async()=>{
  shared.docs.set(`parrot-report-items-${date}`,{state:{schemaVersion:4,coverage:{truncated:true},summary:{quantity:691}}});
  expect((await getParrotSoldItemsReport(date)).summary.quantity).toBe(1007);
  expect((await getParrotSoldItemsReport(date)).summary.quantity).toBe(1007);
 });
 it('keeps untimeable items in item totals but marks hourly coverage incomplete',()=>{
  rows[900].createdAt='invalid';const r=normalizeParrotSoldItems({date,asOf:new Date().toISOString(),orders:[order],items:rows,truncated:false,rateLimitRemaining:null});
  expect(r.summary.quantity).toBe(1007);expect(r.coverage.itemsComplete).toBe(true);expect(r.coverage.hourlyComplete).toBe(false);expect(r.sourceState).toBe('INCOMPLETE');
 });
 it('does not certify an active orphan item when its order population is missing',()=>{
  rows[900].orderUuid='missing';const r=normalizeParrotSoldItems({date,asOf:new Date().toISOString(),orders:[order],items:rows,truncated:false,rateLimitRemaining:null});expect(r.coverage.itemsComplete).toBe(false);
 });
 it('uses CDMX creation hours on the calendar day, including UTC midnight crossover',()=>{
  const r=normalizeParrotSoldItems({date,asOf:new Date().toISOString(),orders:[order],items:[{...rows[0],quantity:1,createdAt:'2026-11-02T05:59:00Z'}],truncated:false,rateLimitRemaining:null});expect(r.hourlyMix[0].hour).toBe('23:00');
 });
});

describe('bounded documented provider pagination',()=>{
 function provider(options:{loop?:boolean;duplicate?:boolean;remaining?:number;count?:number;rateLimit?:boolean}={}){
  let retried=false;vi.stubGlobal('fetch',vi.fn(async(input:string|URL)=>{const u=new URL(input);calls.push(u);const page=Number(u.searchParams.get('page'));if(options.rateLimit&&!retried){retried=true;return new Response('{"message":"wait at least 0 seconds"}',{status:429,headers:{'retry-after':'0'}})}
   const all=u.pathname.endsWith('/v1/orders')?[order]:Array.from({length:options.count??906},(_,i)=>({...rows[i%rows.length],uuid:options.duplicate?'duplicate':`SYNTH-I-${i}`}));const data=all.slice(page*100,(page+1)*100);const next=(page+1)*100<all.length?(options.loop?0:page+1):null;
   return new Response(JSON.stringify({pagination:{next,current:page,pageSize:100},data}),{headers:{'x-rate-limit-remaining':String(options.remaining??20)}});
  }));
 }
 it('follows next through ten item pages beyond the old six-page cap',async()=>{provider();const r=await getParrotSoldItemsReport('2026-11-02');expect(r.coverage.itemsFetched).toBe(906);expect(calls).toHaveLength(11);expect(r.coverage.itemsComplete).toBe(true)});
 it('caps each feed at 20 pages and truthfully reports truncation',async()=>{provider({count:2500});const r=await getParrotSoldItemsReport('2026-11-02');expect(r.coverage.itemsFetched).toBe(2000);expect(r.sourceState).toBe('INCOMPLETE');expect(calls).toHaveLength(21)});
 it('does not start the item feed after the order feed exhausts the provider budget',async()=>{provider({remaining:0});const r=await getParrotSoldItemsReport('2026-11-02');expect(r.coverage.itemsFetched).toBe(0);expect(r.coverage.truncated).toBe(true);expect(calls).toHaveLength(1)});
 it('preserves INCOMPLETE when serving a current-day cached partial report',async()=>{const report=normalizeParrotSoldItems({date:'2026-11-02',asOf:new Date().toISOString(),orders:[order],items:rows.slice(0,600),truncated:true,rateLimitRemaining:0});shared.docs.set(parrotLiveScope('2026-11-02'),{state:{...report,coordinatedVersion:1,propertyId:'8335835769864192'}});expect((await getParrotSoldItemsReport('2026-11-02')).sourceState).toBe('INCOMPLETE');expect(fetch).not.toHaveBeenCalled()});
 it('rejects continuation loops and duplicate identities rather than double-counting',async()=>{provider({loop:true});await expect(getParrotSoldItemsReport('2026-11-02')).rejects.toThrow('repeated');provider({duplicate:true});await expect(getParrotSoldItemsReport('2026-11-02')).rejects.toThrow('duplicate')});
 it('retains the bounded 429 retry without dropping a page',async()=>{provider({rateLimit:true});const r=await getParrotSoldItemsReport('2026-11-02');expect(r.coverage.itemsFetched).toBe(906);expect(calls).toHaveLength(12)});
 it('does not shorten a long provider cooldown to fit a retry budget',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:429,headers:{'retry-after':'120'}})));await expect(getParrotSoldItemsReport('2026-11-02')).rejects.toThrow('cooldown');expect(fetch).toHaveBeenCalledTimes(1)});
 it('fails on missing pagination metadata instead of certifying an empty population',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>new Response('{"data":[]}')));await expect(getParrotSoldItemsReport('2026-11-02')).rejects.toThrow('metadata')});
});

describe('chart coverage next to data',()=>{
 it('exposes incomplete coverage and does not draw a line through missing hours',()=>{const html=renderToStaticMarkup(<BarHourlyMixChart rows={[{hour:'01:00',beer:3,other:2}]} complete={false} itemRows={600}/>);expect(html).toContain('INCOMPLETE ITEM');expect(html).toContain('Missing hours are unavailable, not zero');expect(html).not.toContain('polyline');expect(html).toContain('including other drinks, food');expect(html).toContain('00:00–23:59')});
 it('only labels complete hourly population as confirmed zero',()=>{const html=renderToStaticMarkup(<BarHourlyMixChart rows={[]} complete/>);expect(html).toContain('Empty hours are confirmed zero')});
});
