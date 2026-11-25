import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),reads:[] as string[],commits:[] as string[],secret:vi.fn(),mode:'ok',holdFetch:false,releaseFetch:null as null|(()=>void),holdSave:false,releaseSave:null as null|(()=>void),casConflict:false,storageFailure:false,allowed:true,signedIn:true,weekReady:true,pages:[] as number[],active:0,maxActive:0,standard:null as any}));
vi.mock('@/server/integration-secrets',()=>({getIntegrationSecret:f.secret}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:async()=>f.allowed,permissionDenied:()=>Response.json({ok:false},{status:403}),resolvedAccessProfileForUser:async()=>null}));
vi.mock('@/server/house-store',()=>({
 sessionUser:async()=>f.signedIn?{id:'synthetic-owner',role:'Owner',active:true}:null,
 getSharedDocument:async(scope:string)=>{f.reads.push(scope);return structuredClone(f.docs.get(scope)??null)},
 saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{
  if(scope==='parrot-inventory-apapacho'){
   if(f.holdSave)await new Promise<void>(resolve=>{f.releaseSave=resolve});
   if(f.storageFailure)throw Error('Synthetic storage unavailable');
   if(f.casConflict)return{ok:false,current:structuredClone(f.docs.get(scope)??null)};
  }
  if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false,current:structuredClone(f.docs.get(scope)??null)};
  const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);f.commits.push(scope);return{ok:true,document};
 }
}));
vi.mock('@/server/bar-inventory-standard',()=>({APAPACHO_INVENTORY_PROPERTY:'8335835769864192',inventoryProperty:()=>'8335835769864192',readBarInventoryStandard:async()=>({state:f.standard})}));
vi.mock('@/server/bar-replenishment',()=>({refreshBarStockAlarms:async()=>({ok:true}),readBarStockAlarmView:async()=>({active:[],asOf:null,available:false})}));
vi.mock('@/server/bar-automatic-draft',()=>({prepareAutomaticBarDraft:async()=>({status:'NOT_DUE'})}));
vi.mock('@/server/parrot-report-items',()=>({getParrotSoldItemsReport:async()=>({freshness:'LIVE',coverage:{itemsComplete:true,hourlyComplete:true}})}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:async()=>({freshness:f.weekReady?'LIVE':'STALE',refreshSucceeded:f.weekReady,asOf:new Date().toISOString(),days:[{date:'2026-11-25',status:'LIVE'}]})}));
// Other source readiness is independent; the actual producer/cadence/inventory
// cache, shared CAS leases, request/page loop and saved route below are real.
vi.mock('@/server/live-core-readiness',()=>({liveCalendarDate:()=>'2026-11-25',readLiveCoreReadiness:async()=>({date:'2026-11-25',savedEvidenceReady:true})}));
import {getParrotInventorySnapshot,normalizeParrotInventory,APAPACHO_PARROT_SUPPLY_CENTER} from '@/server/parrot';
import {refreshLiveSource,LIVE_PROPERTY} from '@/server/live-source-refresh';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
import {GET} from '@/app/api/integrations/parrot/inventory/route';
import {BarStockParBar} from '@/components/BarStockParBar';
import {barUnitConfirmationTargets} from '@/domain/bar-count-units';
const scope='parrot-inventory-apapacho',start='2026-11-25T12:15:23.366Z',old='2026-11-25T12:10:24.319Z';
const uuid='68946f30-c548-40f8-b9b4-e7f740730be4',supplyId=barUnitConfirmationTargets[uuid].supplyId;
const rows=()=>[{uuid,supplyId,name:'Synthetic stock',supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid,currentCountPresentation:19,currentCountRecipe:19,presentationUnit:'UNIT',lastCountDate:'2026-11-24T12:00:00Z'}];
const inventory=(asOf=old)=>normalizeParrotInventory({asOf,rows:rows(),rateLimitRemaining:50,truncated:false});
const threshold=()=>({supplyUuid:uuid,supplyId,name:'Synthetic stock',unitLabel:'boxes',minimum:10,ideal:25,updatedAt:old,unitConfirmation:{unit:'BOX',confirmedAt:old,rawPresentationName:null,rawPresentationUnit:'UNIT',pricePerUnitConfirmed:true,actor:{actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorRole:'Owner',actorUserCode:'XX'}}});
const run=()=>refreshLiveSource(LIVE_PROPERTY,'PARROT');
const phase=(r:Awaited<ReturnType<typeof run>>)=>r.phases.find(p=>p.name==='inventory');
async function reached(check:()=>boolean){for(let n=0;n<400&&!check();n++)await Promise.resolve();expect(check()).toBe(true)}
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});vi.setSystemTime(new Date(start));vi.clearAllMocks();
 f.docs.clear();f.reads=[];f.commits=[];f.mode='ok';f.holdFetch=false;f.releaseFetch=null;f.holdSave=false;f.releaseSave=null;f.casConflict=false;f.storageFailure=false;f.allowed=true;f.signedIn=true;f.weekReady=true;f.pages=[];f.active=0;f.maxActive=0;
 f.secret.mockResolvedValue('synthetic-only');f.docs.set(scope,{scope,revision:7376,state:inventory()});
 f.standard={published:{version:1,status:'PUBLISHED',createdAt:old,updatedAt:old,thresholds:[threshold()]},draft:null,history:[]};
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL,init?:RequestInit)=>{
  const u=new URL(String(input));expect(u.origin).toBe('https://api.parrot.rest');expect(u.pathname).toBe('/external/v1/supplies');expect(u.searchParams.get('pageSize')).toBe('100');
  expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer synthetic-only');
  const page=Number(u.searchParams.get('page'));f.pages.push(page);f.active++;f.maxActive=Math.max(f.maxActive,f.active);
  try{
   if(f.holdFetch)await new Promise<void>(resolve=>{f.releaseFetch=resolve});
   if(f.mode==='timeout')await new Promise<void>((_,reject)=>init!.signal!.addEventListener('abort',()=>reject(new DOMException('Synthetic timeout','AbortError')),{once:true}));
   if(f.mode==='http403')return Response.json({error:'Synthetic denied'},{status:403});
   if(f.mode==='http429')return Response.json({error:'Synthetic rate limit'},{status:429,headers:{'retry-after':'60'}});
   if(f.mode==='malformed')return new Response('not JSON',{status:200});
   if(f.mode==='missing-data')return Response.json({pagination:{next:null}});
   if(f.mode==='invalid-next')return Response.json({data:rows(),pagination:{next:'https://invalid.example'}});
   if(f.mode==='second-page-failed'&&page===1)throw Error('Synthetic second page failed');
   return Response.json({data:f.mode==='zero'?[]:rows(),pagination:{next:f.mode==='truncated'?page+1:f.mode==='two-pages'&&page===0||f.mode==='second-page-failed'&&page===0?1:null}},{headers:{'x-rate-limit-remaining':'50'}});
  }finally{f.active--;}
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
it('reproduces the 299047ms cache-hit/grey-bar gap, then the actual scheduled caller commits a new source clock in place',async()=>{
 expect(Date.now()-Date.parse(old)).toBe(299047);
 const legacy=await withLiveSourceRefresh(LIVE_PROPERTY,'PARROT',()=>getParrotInventorySnapshot());expect(legacy.asOf).toBe(old);expect(legacy.freshness).toBe('LIVE');expect(fetch).not.toHaveBeenCalled();
 vi.setSystemTime(new Date(Date.parse(start)+1000));const stale=await getParrotInventorySnapshot();
 expect(stale).toMatchObject({asOf:old,freshness:'STALE'});
 const before=renderToStaticMarkup(<BarStockParBar item={stale.items[0]} threshold={threshold() as any} standardAvailable freshness={stale.freshness}/>);
 expect(before).toContain('data-band="neutral"');expect(before).toContain('Source stale / unavailable');
 vi.setSystemTime(new Date(start));const result=await run();expect(phase(result)?.ok).toBe(true);expect(result.status).toBe('CONFIRMED');
 expect(f.docs.get(scope).revision).toBe(7377);expect(f.docs.get(scope).state.asOf).toBe(start);expect(f.pages).toEqual([0]);expect(f.commits.filter(x=>x===scope)).toHaveLength(1);
 const response=await GET(new Request('https://synthetic.invalid/api/integrations/parrot/inventory?refresh=true'));expect(response.status).toBe(200);const body=await response.json();
 expect(body).toMatchObject({asOf:start,freshness:'LIVE',coverage:{truncated:false}});
 const after=renderToStaticMarkup(<BarStockParBar item={body.items[0]} threshold={threshold() as any} standardAvailable freshness={body.freshness}/>);
 expect(after).toContain('data-band="green"');expect(after).toContain('76% PAR');expect(fetch).toHaveBeenCalledOnce();
});
it('captures once per claimed interval, including 15 concurrent jobs, then advances on the next genuine interval',async()=>{
 const results=await Promise.all(Array.from({length:15},run));expect(results.filter(r=>r.status==='CONFIRMED')).toHaveLength(1);expect(f.pages).toEqual([0]);expect(f.commits.filter(x=>x===scope)).toHaveLength(1);
 expect((await run()).status).toBe('NOT_DUE');expect(fetch).toHaveBeenCalledOnce();
 vi.setSystemTime(new Date('2026-11-25T12:20:22.000Z'));expect(Date.now()-Date.parse(start)).toBeLessThan(300000);
 expect(phase(await run())?.ok).toBe(true);expect(f.docs.get(scope)).toMatchObject({revision:7378,state:{asOf:'2026-11-25T12:20:22.000Z'}});
 expect(f.pages).toEqual([0,0]);expect(f.maxActive).toBe(1);
});
it('does not expose the fetched source before its durable save, and keeps its original attempt clock after confirmation',async()=>{
 f.holdSave=true;let done=false;const job=run().then(x=>{done=true;return x});await reached(()=>f.releaseSave!==null);
 vi.setSystemTime(new Date(Date.parse(start)+2000));
 expect((await getParrotInventorySnapshot()).asOf).toBe(old);expect((await getParrotInventorySnapshot()).freshness).toBe('STALE');expect(done).toBe(false);
 f.releaseSave!();expect(phase(await job)?.ok).toBe(true);expect((await getParrotInventorySnapshot()).asOf).toBe(start);expect(f.docs.get(scope).state.asOf).not.toBe(new Date().toISOString());expect(fetch).toHaveBeenCalledOnce();
});
it.each(['http403','http429','malformed','missing-data','invalid-next','second-page-failed','truncated'])('qualifies %s without replacing old stock or falsely confirming the interval',async mode=>{
 f.mode=mode;const original=structuredClone(f.docs.get(scope));const result=await run();expect(result.status).toBe('FAILED');expect(phase(result)?.ok).toBe(false);expect(f.docs.get(scope)).toEqual(original);
 expect(f.pages.length).toBe(mode==='truncated'?6:mode==='second-page-failed'?2:1);expect(f.maxActive).toBe(1);
 expect((await run()).status).toBe('NOT_DUE');const calls=f.pages.length;
 vi.setSystemTime(new Date(Date.parse(start)+2000));expect(await getParrotInventorySnapshot()).toMatchObject({asOf:old,freshness:'STALE'});expect(f.pages).toHaveLength(calls);
});
it('preserves the existing 12-second request timeout and releases both leases after failure',async()=>{
 f.mode='timeout';const job=run();await reached(()=>f.pages.length===1);await vi.advanceTimersByTimeAsync(12000);expect(phase(await job)?.ok).toBe(false);
 expect(f.docs.get(scope).state.asOf).toBe(old);for(const key of [`refresh-lease-${scope}`,`refresh-lease-live-active:${LIVE_PROPERTY}:PARROT`])expect(Date.parse(f.docs.get(key).state.expiresAt)).toBe(0);
 expect(f.pages).toEqual([0]);
});
it.each(['conflict','unavailable','initial-conflict'])('does not return unsaved LIVE stock after %s persistence failure',async kind=>{
 if(kind==='initial-conflict')f.docs.delete(scope);f.casConflict=kind!=='unavailable';f.storageFailure=kind==='unavailable';
 const result=await run();expect(result.status).toBe('FAILED');expect(phase(result)?.ok).toBe(false);expect(f.commits).not.toContain(scope);expect(f.pages).toEqual([0]);
 if(kind==='initial-conflict')await expect(getParrotInventorySnapshot()).rejects.toThrow('unknown');else expect(f.docs.get(scope).state.asOf).toBe(old);
});
it('keeps an existing inventory lease authoritative without polling or starting another provider read',async()=>{
 f.docs.set('refresh-lease-'+scope,{revision:2,state:{owner:'synthetic-other',expiresAt:new Date(Date.now()+30000).toISOString()}});
 expect(phase(await run())?.ok).toBe(false);expect(fetch).not.toHaveBeenCalled();expect(f.secret).not.toHaveBeenCalled();expect(f.docs.get(scope).state.asOf).toBe(old);
 expect(f.reads.filter(x=>x===scope)).toHaveLength(1);
});
it('accepts a genuine complete zero and sequential multi-page collection without inventing counts or changing the page cap',async()=>{
 f.mode='zero';expect(phase(await run())?.ok).toBe(true);expect(f.docs.get(scope).state.summary.supplies).toBe(0);
 vi.setSystemTime(new Date(Date.now()+300000));f.mode='two-pages';expect(phase(await run())?.ok).toBe(true);expect(f.pages).toEqual([0,0,1]);expect(f.maxActive).toBe(1);expect(f.docs.get(scope).state.coverage.truncated).toBe(false);
});
it('cannot grant producer authority through refresh options, property/source context, on-demand flags or a page URL',async()=>{
 await getParrotInventorySnapshot({refresh:true});await getParrotInventorySnapshot({onDemand:true,refresh:true});
 await withLiveSourceRefresh('other','PARROT',()=>getParrotInventorySnapshot({refresh:true}));
 await withLiveSourceRefresh(LIVE_PROPERTY,'CLOUDBEDS',()=>getParrotInventorySnapshot({refresh:true}));
 await withLiveSourceRefresh(LIVE_PROPERTY,'PARROT',()=>getParrotInventorySnapshot({refresh:true,savedOnly:true}));
 expect((await GET(new Request('https://synthetic.invalid/api/integrations/parrot/inventory?refresh=true'))).status).toBe(200);
 expect(fetch).not.toHaveBeenCalled();expect(f.secret).not.toHaveBeenCalled();expect(f.commits).toEqual([]);
});
it.each([401,403])('denies an unauthorized route read (%s) before source/secret/work and leaves saved state alone',async status=>{
 f.signedIn=status!==401;f.allowed=status!==403;expect((await GET(new Request('https://synthetic.invalid/api/integrations/parrot/inventory'))).status).toBe(status);
 expect(f.reads).toEqual([]);expect(fetch).not.toHaveBeenCalled();expect(f.secret).not.toHaveBeenCalled();expect(f.commits).toEqual([]);
});
it('preserves an unrelated archive failure and never turns missing unit confirmation into a colored bar',async()=>{
 f.weekReady=false;const result=await run();expect(phase(result)?.ok).toBe(true);expect(result.status).toBe('FAILED');expect(result.phases).toContainEqual({name:'archive-first-week',ok:false});
 const current=await getParrotInventorySnapshot();const html=renderToStaticMarkup(<BarStockParBar item={{...current.items[0],uuid:'synthetic-unconfirmed'}} threshold={threshold() as any} standardAvailable freshness={current.freshness}/>);
 expect(html).toContain('data-band="neutral"');expect(html).toContain('Unit unconfirmed');
});
