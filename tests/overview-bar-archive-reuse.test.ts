import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {getArchivedParrotDays} from '@/server/parrot-history-read';

const date='2026-11-16',options={reuseConfirmed:true};
let orders:any[],items:any[],syncs:any[],calls:URL[],methods:Map<URL,string>,sequence=0;
let onRead:((url:URL,init?:RequestInit)=>Response|undefined)|undefined;
const archive=()=>getArchivedParrotDays(date,date,false,options);
const response=(rows:any[],url:URL,head=false)=>{
 const column=url.pathname.endsWith('parrot_history_sync_runs')?'sync_date':'service_date';
 rows=rows.filter(row=>url.searchParams.getAll(column).every(filter=>filter.startsWith('gte.')?row[column]>=filter.slice(4):filter.startsWith('lte.')?row[column]<=filter.slice(4):true));
 const offset=Number(url.searchParams.get('offset')),limit=Number(url.searchParams.get('limit'));
 const page=rows.slice(offset,offset+limit);
 const headers={'content-range':`${page.length?`${offset}-${offset+page.length-1}`:'*'}/${rows.length}`};
 return head?new Response(null,{headers}):Response.json(page,{headers});
};
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-17T15:00:00Z'));
 vi.stubEnv('SUPABASE_URL',`https://synthetic-${++sequence}.invalid`);vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
 orders=[{service_date:date,parrot_order_uuid:'SYN-ORDER',status:'FINISHED',total:240,total_discounts:20,gross_total:260,customers_count:2,finished_at:`${date}T22:00:00-06:00`,created_at:`${date}T21:00:00-06:00`}];
 items=Array.from({length:1001},(_,i)=>({service_date:date,parrot_item_uuid:`SYN-ITEM-${i}`,parrot_order_uuid:'SYN-ORDER',item_status:'ACTIVE',quantity:1,total:1}));
 syncs=[{id:1,sync_date:date,completed_at:'2026-11-17T06:00:00Z',orders_seen:1,items_seen:items.length}];
 calls=[];methods=new Map();onRead=undefined;
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{const url=new URL(input);calls.push(url);methods.set(url,init?.method||'GET');const custom=onRead?.(url,init);if(custom)return custom;return response(url.pathname.endsWith('parrot_history_sync_runs')?syncs:url.pathname.endsWith('parrot_orders_history')?orders:items,url,init?.method==='HEAD')}));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
const rawCalls=()=>calls.filter(u=>methods.get(u)!=='HEAD'&&!u.pathname.endsWith('parrot_history_sync_runs'));
const countCalls=()=>calls.filter(u=>methods.get(u)==='HEAD');

it('revalidates both receipt fences while reusing only complete Overview aggregates and original clocks',async()=>{
 const first=await archive();expect(first.get(date)).toMatchObject({revenue:240,grossSales:260,discounts:20,itemsSold:1001,lastSyncAt:'2026-11-17T06:00:00Z'});
 expect(rawCalls()).toHaveLength(4);calls=[];
 const second=await archive();expect(second).toEqual(first);expect(calls).toHaveLength(4);expect(rawCalls()).toEqual([]);expect(countCalls()).toHaveLength(2);
 expect(second.get(date)!.revenueThrough('23:59:59')).toBe(240);
 expect(calls.filter(u=>methods.get(u)==='GET').every(u=>u.pathname.endsWith('parrot_history_sync_runs')&&u.searchParams.get('status')==='eq.SUCCESS')).toBe(true);
 expect(countCalls().every(u=>u.searchParams.get('limit')==='0'&&u.searchParams.getAll('service_date').join(',')===`gte.${date},lte.${date}`)).toBe(true);
 expect((fetch as any).mock.calls.filter(([,init]:[unknown,RequestInit])=>init.method==='HEAD').every(([,init]:[unknown,RequestInit])=>new Headers(init.headers).get('Prefer')==='count=exact')).toBe(true);
});
it('does not expose shared mutable maps, rows or hourly arrays to concurrent callers',async()=>{
 const [first,other]=await Promise.all([archive(),archive()]);
 first.get(date)!.revenue=999;first.get(date)!.hourlyRevenue[0].revenue=999;first.clear();
 expect(other.get(date)!.revenue).toBe(240);expect(other.get(date)!.hourlyRevenue[0].revenue).toBe(0);
 const reopened=await archive();expect(reopened.get(date)!.revenue).toBe(240);expect(reopened.get(date)!.hourlyRevenue[0].revenue).toBe(0);
});
it('invalidates on a new committed SUCCESS even when row counts are identical',async()=>{
 await archive();orders[0].total=300;syncs[0]={...syncs[0],id:2,completed_at:'2026-11-17T07:00:00Z'};calls=[];
 expect((await archive()).get(date)).toMatchObject({revenue:300,lastSyncAt:'2026-11-17T07:00:00Z'});expect(rawCalls()).toHaveLength(4);
});
it.each(['orders','items','both'] as const)('rejects cached revenue after canonical %s move to another service date without changing the old receipt',async moved=>{
 // ID allocation is not commit order: a lower-ID outside transaction may
 // commit after a higher-ID receipt already visible outside the range.
 syncs.push({id:999,sync_date:'2026-11-15',completed_at:'2026-11-17T07:00:00Z',orders_seen:0,items_seen:0});
 await archive();const oldReceipt={...syncs[0]};
 if(moved!=='items')orders[0].service_date='2026-11-17';
 if(moved!=='orders')for(const row of items)row.service_date='2026-11-17';
 syncs.push({id:2,sync_date:'2026-11-17',completed_at:'2026-11-17T14:00:00Z',orders_seen:1,items_seen:1001});
 calls=[];const reopened=await archive();
 expect(syncs[0]).toEqual(oldReceipt);expect(Math.max(...syncs.map(row=>row.id))).toBe(999);
 expect(reopened.has(date)).toBe(false);expect(countCalls()).toHaveLength(2);expect(rawCalls()).toHaveLength(moved==='orders'?4:2);
 expect(reopened).toEqual(await getArchivedParrotDays(date,date));
});
it.each(['orders','items'] as const)('fails closed when the fresh %s range count is unavailable or uncertified',async table=>{
 await archive();onRead=(url,init)=>{
  if(init?.method==='HEAD'&&url.pathname.endsWith(table==='orders'?'parrot_orders_history':'parrot_order_items_history'))return new Response(null,{status:503});
 };
 await expect(archive()).rejects.toThrow('count request failed');
 onRead=undefined;calls=[];await archive();expect(rawCalls()).toHaveLength(4);
 onRead=(_url,init)=>init?.method==='HEAD'?new Response(null):undefined;
 await expect(archive()).rejects.toThrow('coverage could not be established');
});
it('does not count unrelated service dates as membership of the cached range',async()=>{
 await archive();orders.push({...orders[0],parrot_order_uuid:'OUTSIDE',service_date:'2026-11-15'});items.push({...items[0],parrot_item_uuid:'OUTSIDE',service_date:'2026-11-15'});calls=[];
 expect((await archive()).get(date)!.revenue).toBe(240);expect(calls).toHaveLength(4);expect(rawCalls()).toHaveLength(0);
});
it.each(['unavailable','missing-count','changed-between-fences'] as const)('fails closed on a %s confirmation read rather than serving a remembered result',async mode=>{
 await archive();let reads=0;
 onRead=url=>{if(!url.pathname.endsWith('parrot_history_sync_runs'))return;reads++;
  if(mode==='unavailable')return Response.json({message:'Synthetic saved-storage outage'},{status:503});
  if(mode==='missing-count')return Response.json(syncs);
  if(reads===2)return response([{...syncs[0],id:2}],url);
 };
 await expect(archive()).rejects.toThrow(mode==='unavailable'?'outage':mode==='missing-count'?'coverage':'changed');
 onRead=undefined;calls=[];await archive();expect(rawCalls()).toHaveLength(4);
});
it('does not remember incomplete or missing coverage and recovers without a false zero',async()=>{
 syncs[0].items_seen++;expect((await archive()).has(date)).toBe(false);calls=[];
 syncs[0].items_seen--;expect((await archive()).get(date)!.revenue).toBe(240);expect(rawCalls()).toHaveLength(4);
 syncs=[];calls=[];expect((await archive()).has(date)).toBe(false);await archive();expect(rawCalls()).toHaveLength(8);
});
it('can reuse a certified empty closed day without confusing it with missing coverage',async()=>{
 orders=[];items=[];syncs[0]={...syncs[0],orders_seen:0,items_seen:0};expect((await archive()).get(date)).toMatchObject({revenue:0,itemsSold:0});calls=[];
 expect((await archive()).get(date)!.revenue).toBe(0);expect(calls).toHaveLength(4);expect(countCalls()).toHaveLength(2);
});
it.each(['project','credential','property'] as const)('isolates %s configuration without logging it or reusing another scope',async change=>{
 await archive();orders[0].total=500;calls=[];
 if(change==='project')vi.stubEnv('SUPABASE_URL','https://other-synthetic.invalid');
 if(change==='credential')vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_other_synthetic');
 if(change==='property')vi.stubEnv('CLOUDBEDS_PROPERTY_ID','OTHER-SYNTHETIC-PROPERTY');
 expect((await archive()).get(date)!.revenue).toBe(500);expect(rawCalls()).toHaveLength(4);
});
it('leaves ordinary and item-detail archive callers on their existing fresh-read path',async()=>{
 await archive();calls=[];orders[0].total=350;
 expect((await getArchivedParrotDays(date,date)).get(date)!.revenue).toBe(350);expect(rawCalls()).toHaveLength(4);calls=[];
 expect((await getArchivedParrotDays(date,date,true,options)).get(date)!.itemDetail).toBeDefined();expect(rawCalls()).toHaveLength(4);
 expect(calls.find(u=>u.pathname.endsWith('parrot_order_items_history'))!.searchParams.get('select')).toContain('item_name');
});
it('bounds retained configuration/range entries and rereads an evicted result',async()=>{
 await archive();const original=process.env.SUPABASE_URL;
 for(let i=0;i<4;i++){vi.stubEnv('SUPABASE_URL',`https://bounded-${sequence}-${i}.invalid`);await archive();}
 vi.stubEnv('SUPABASE_URL',original);calls=[];await archive();expect(rawCalls()).toHaveLength(4);
});
it('coalesces fifteen concurrent cold and warm readers without provider calls or additional schedules',async()=>{
 const cold=await Promise.all(Array.from({length:15},archive));expect(cold.every(r=>r.get(date)!.revenue===240)).toBe(true);expect(calls).toHaveLength(6);
 calls=[];const warm=await Promise.all(Array.from({length:15},archive));expect(warm.every(r=>r.get(date)!.lastSyncAt==='2026-11-17T06:00:00Z')).toBe(true);
 expect(calls).toHaveLength(4);expect(countCalls()).toHaveLength(2);expect(rawCalls()).toEqual([]);expect(calls.every(u=>u.hostname.endsWith('.invalid'))).toBe(true);
});
it('shares a cold raw read with an ordinary caller without making ordinary callers reuse completed results',async()=>{
 const ordinary=getArchivedParrotDays(date,date),overview=archive();
 const [first,second]=await Promise.all([ordinary,overview]);expect(first).toEqual(second);expect(calls).toHaveLength(6);
 calls=[];await getArchivedParrotDays(date,date);expect(rawCalls()).toHaveLength(4);
});
