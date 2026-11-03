// Producer regression: scheduled refresh capability; saved-only reads are covered separately.
vi.mock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {barReportingFixture,expectedDays} from './parrot-reporting-fixture';
const state=vi.hoisted(()=>({docs:new Map<string,any>(),today:{summary:{revenue:60,grossSales:60,discounts:0,finishedOrders:1,itemsSold:1,averageOrder:60},coverage:{ordersFetched:1,itemsFetched:1,truncated:false,rateLimitRemaining:10},freshness:'LIVE'}}));
vi.mock('@/server/house-store',()=>({getSharedDocument:vi.fn(async(scope:string)=>state.docs.get(scope)),saveSharedDocument:vi.fn(async(scope:string,value:any)=>{state.docs.set(scope,{state:value,revision:2});return{ok:true}})}));
vi.mock('@/server/parrot-today-fast',()=>({getFastParrotTodaySnapshot:vi.fn(async()=>state.today),getRetainedParrotDaySnapshot:vi.fn(async(date:string)=>{const value=state.docs.get(`parrot-sales-${date}`)?.state;return value?.source==='parrot'&&value?.date===date&&value?.coverage?.truncated===false?value:null})}));
vi.mock('@/server/shared-refresh-lease',()=>({tryAcquireSharedRefreshLease:vi.fn(async()=>({acquired:true})),releaseSharedRefreshLease:vi.fn(async()=>{}),waitForSharedSnapshot:vi.fn()}));
import {getArchivedParrotDays} from '@/server/parrot-history-read';
import {getFastParrotWeekSnapshot} from '@/server/parrot-week-fast';
import {saveSharedDocument} from '@/server/house-store';
let data:ReturnType<typeof barReportingFixture>;
let calls:URL[];
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-09-08T08:00:00Z'));
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
 data=barReportingFixture();calls=[];state.docs.clear();state.today.coverage.truncated=false;state.today.freshness='LIVE';
 vi.stubGlobal('fetch',vi.fn(async(input:string)=>{
  const u=new URL(input);calls.push(u);const rows=u.pathname.endsWith('parrot_history_sync_runs')?data.syncs:u.pathname.endsWith('parrot_orders_history')?data.orders:data.items;
  const offset=Number(u.searchParams.get('offset')),limit=Number(u.searchParams.get('limit'));
  const page=rows.slice(offset,offset+limit);
  return new Response(JSON.stringify(page),{headers:{'content-range':`${page.length?`${offset}-${offset+page.length-1}`:'*'}/${rows.length}`}});
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
it('reads every page: Sep 7 10105/115/196, Sep 5 345, previous revenues unchanged',async()=>{
 const result=await getArchivedParrotDays('2026-08-31','2026-09-07');
 for(const [date,revenue,orders,,itemsSold] of expectedDays)expect(result.get(date)).toMatchObject({revenue,orders,itemsSold});
 expect(calls.some(u=>u.pathname.endsWith('parrot_orders_history')&&u.searchParams.get('offset')==='1000')).toBe(true);
 expect(calls.some(u=>u.pathname.endsWith('parrot_order_items_history')&&u.searchParams.get('offset')==='1500')).toBe(true);
 expect(calls.every(u=>u.searchParams.get('order')?.includes('uuid')||u.searchParams.get('order')?.includes('id.desc'))).toBe(true);
 const orderSelect=calls.find(u=>u.pathname.endsWith('parrot_orders_history'))?.searchParams.get('select')||'';expect(orderSelect).toContain('gross_total:raw->>totalPrice');expect(orderSelect.split(',')).not.toContain('raw');
});
it('ignores old COMPLETE cache and intraday daily cache when full-day sync is absent',async()=>{
 data.syncs=data.syncs.filter(s=>s.sync_date!=='2026-09-07');
 state.docs.set('parrot-week-2026-09-07',{revision:1,state:{ok:true,source:'parrot',asOf:new Date().toISOString(),week:{monday:'2026-09-07'},days:[{date:'2026-09-07',status:'COMPLETE',revenue:60,orders:1,itemsSold:1}]}});
 state.docs.set('parrot-sales-2026-09-07',{state:{ok:true,date:'2026-09-07',summary:{revenue:600}}});
 const result=await getFastParrotWeekSnapshot();
 expect(result.days[0]).toMatchObject({status:'INCOMPLETE',revenue:null,orders:null,itemsSold:null});
 expect(result.summary).toMatchObject({closedRevenue:null,closedDaysAvailable:0,revenue:null});expect(result.freshness).toBe('PARTIAL');
 expect(result.days[1]).toMatchObject({status:'LIVE',revenue:60});
});
it('keeps a complete retained Sep 19-equivalent snapshot provisional until archive arrival',async()=>{
 data.syncs=data.syncs.filter(s=>s.sync_date!=='2026-09-07');
 state.docs.set('parrot-sales-2026-09-07',{state:{ok:true,source:'parrot',date:'2026-09-07',asOf:'2026-09-08T05:55:00Z',freshness:'LIVE',summary:{revenue:600,grossSales:700,discounts:100,finishedOrders:6,itemsSold:10,averageOrder:100},coverage:{ordersFetched:6,itemsFetched:10,truncated:false,rateLimitRemaining:9}}});
 const result=await getFastParrotWeekSnapshot();
 expect(result.days[0]).toMatchObject({status:'INCOMPLETE',sourceState:'PROVISIONAL',revenue:600,orders:6,itemsSold:10});
 expect(result.summary).toMatchObject({revenue:660,closedRevenue:null,closedDaysAvailable:0});
 expect(result.warning).toContain('await closed-day archive');
});
it('records successful execution separately from a genuinely provisional prior-day archive',async()=>{
 data.syncs=data.syncs.filter(s=>s.sync_date!=='2026-09-07');state.docs.set('parrot-sales-2026-09-07',{state:{ok:true,source:'parrot',date:'2026-09-07',asOf:'2026-09-08T05:55:00Z',freshness:'LIVE',summary:{revenue:600,grossSales:700,discounts:100,finishedOrders:6,itemsSold:10,averageOrder:100},coverage:{ordersFetched:6,itemsFetched:10,truncated:false,rateLimitRemaining:9}}});
 const result=await getFastParrotWeekSnapshot({requireRefreshOutcome:true});expect(result.refreshSucceeded).toBe(true);expect(result.freshness).toBe('PARTIAL');expect(result.days[0]).toMatchObject({sourceState:'PROVISIONAL',status:'INCOMPLETE'});expect(result.summary.closedRevenue).toBeNull();
});
it('does not mask an archive-read error as successful partial coverage',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({message:'synthetic unavailable'},{status:503})));const result=await getFastParrotWeekSnapshot({requireRefreshOutcome:true});expect(result.refreshSucceeded).toBe(false);expect(result.warning).toContain('archive read failed');
});
it('does not certify weekly persistence after a rejected CAS',async()=>{
 vi.mocked(saveSharedDocument).mockResolvedValueOnce({ok:false} as any);const result=await getFastParrotWeekSnapshot({requireRefreshOutcome:true});expect(result.refreshSucceeded).toBe(false);
});
// Intentional full-volume reconciliation coverage can exceed the global 5s budget under CI runner load.
// This integration-style allowance is scoped to the test and does not relax runtime or product behavior.
it('reconciles completed coverage on refresh and preserves current-day intraday semantics',async()=>{
 const result=await getFastParrotWeekSnapshot();expect(result.days[0]).toMatchObject({status:'COMPLETE',sourceState:'CLOSED',revenue:10105,orders:115,itemsSold:196});
 expect(result.days[1]).toMatchObject({status:'LIVE',revenue:60});expect(result.summary.closedRevenue).toBe(10105);
 expect(result.paceModel).toMatchObject({basis:'GENERAL_COMPLETED_PARROT_DAYS',sampleDays:8,firstDate:'2026-08-31',lastDate:'2026-09-07'});
 expect(result.summary.lastFullWeekRevenue).toBe(102490);
 vi.setSystemTime(new Date('2026-09-08T08:02:00Z'));expect((await getFastParrotWeekSnapshot()).days).toEqual(result.days);
},15000);
it('does not count a stale intraday zero as a live confirmed zero',async()=>{
 state.today={...state.today,freshness:'STALE'};
 const result=await getFastParrotWeekSnapshot();
 expect(result.days[1]).toMatchObject({status:'INCOMPLETE',sourceState:'LAST CONFIRMED',revenue:60});
 expect(result.summary).toMatchObject({revenue:10165,availableElapsedDays:2});
 expect(result.freshness).toBe('STALE');
});
it('does not certify intraday or mismatched sync runs',async()=>{
 data.orders=data.orders.filter(row=>row.service_date==='2026-09-07');
 data.items=data.items.filter(row=>row.service_date==='2026-09-07');
 data.syncs=data.syncs.filter(row=>row.sync_date==='2026-09-07');
 data.syncs.at(-1)!.completed_at='2026-09-07T20:00:00Z';expect((await getArchivedParrotDays('2026-08-31','2026-09-07')).has('2026-09-07')).toBe(false);
 data.syncs.at(-1)!.completed_at='invalid';expect((await getArchivedParrotDays('2026-08-31','2026-09-07')).has('2026-09-07')).toBe(false);
 data.syncs.at(-1)!.completed_at='2026-09-08T06:00:00Z';data.syncs.at(-1)!.orders_seen++;
 expect((await getArchivedParrotDays('2026-08-31','2026-09-07')).has('2026-09-07')).toBe(false);
});
it('accepts a proven empty closed day as zero, never missing coverage as zero',async()=>{
 data.orders=[];data.items=[];data.syncs=[{id:1,sync_date:'2026-09-07',completed_at:'2026-09-08T06:00:00Z',orders_seen:0,items_seen:0}];
 expect((await getArchivedParrotDays('2026-09-07','2026-09-07')).get('2026-09-07')).toMatchObject({revenue:0,orders:0,itemsSold:0});
});
it('fails closed on missing count headers and archive failure',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>new Response('[]')));await expect(getArchivedParrotDays('2026-09-07','2026-09-07')).rejects.toThrow('coverage');
 vi.stubGlobal('fetch',vi.fn(async()=>new Response('{"message":"storage unavailable"}',{status:503})));
 const result=await getFastParrotWeekSnapshot();expect(result.days[0].status).toBe('INCOMPLETE');expect(result.warning).toContain('archive read failed');
});
it('rejects count changes and duplicates across pages',async()=>{
 const original=fetch;vi.stubGlobal('fetch',vi.fn(async(input:string)=>{if(input.includes('offset=500')&&input.includes('parrot_orders_history'))return new Response('[]',{headers:{'content-range':'*/9999'}});return original(input)}));
 await expect(getArchivedParrotDays('2026-08-31','2026-09-07')).rejects.toThrow('changed');
 vi.stubGlobal('fetch',original);data.orders[500]={...data.orders[0]};await expect(getArchivedParrotDays('2026-08-31','2026-09-07')).rejects.toThrow('changed');
});

it('shares identical in-flight archive reads and preserves hourly/through totals',async()=>{
 const [a,b]=await Promise.all([getArchivedParrotDays('2026-08-31','2026-09-07'),getArchivedParrotDays('2026-08-31','2026-09-07')]);
 expect(a).toBe(b);const count=calls.length;
 for(const day of a.values()){
  expect(Math.round(day.hourlyRevenue.reduce((n,h)=>n+h.revenue,0)*100)/100).toBe(day.revenue);
  expect(day.revenueThrough('23:59:59')).toBe(day.revenue);
 }
 await getArchivedParrotDays('2026-08-31','2026-09-07');expect(calls.length).toBe(count*2);
});
