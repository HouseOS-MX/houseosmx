import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),calls:[] as string[],delay:8000,failPrivate:false,missingClock:false}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)??null),
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(scope=>f.docs.has(scope)).map(scope=>[scope,structuredClone(f.docs.get(scope))])),
 saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false};const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);return{ok:true,document};},
}));
const property='8335835769864192',date='2026-11-24',sourceAt='2026-11-24T18:00:00Z';
const metrics={room_revenue:{sum:1000},rooms_sold:{sum:5},adr:{aggregated:200},occupancy:{aggregated:25},capacity_count:{sum:20}};
beforeEach(async()=>{
 vi.resetModules();vi.useFakeTimers();vi.setSystemTime('2026-11-24T18:06:00Z');vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 f.docs.clear();f.calls=[];f.delay=8000;f.failPrivate=false;f.missingClock=false;
 vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{const controller=new AbortController();setTimeout(()=>controller.abort(new DOMException('Synthetic timeout','TimeoutError')),ms);return controller.signal;});
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL,init:RequestInit)=>{
  const url=new URL(input);expect(url.origin).toBe('https://api.cloudbeds.com');
  const clock=url.pathname.endsWith('/datasets/7/updated_at'),category=clock?'FRESHNESS':String(init.body).includes('Double Bed Private')?'PRIVATE':'DORM';f.calls.push(category);
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{init.signal?.removeEventListener('abort',abort);resolve();},f.delay);const abort=()=>{clearTimeout(timer);reject(new DOMException('Synthetic abort','AbortError'));};if(init.signal?.aborted)abort();else init.signal?.addEventListener('abort',abort,{once:true});});
  if(category==='PRIVATE'&&f.failPrivate)return new Response('',{status:403});
  return Response.json(clock?f.missingClock?{}:{updated_at:sourceAt}:{total:20,metrics});
 }));
 const {buildFilteredAccommodation}=await import('@/domain/accommodation-performance');
 const yesterday='2026-11-23',domain=`accommodation-report-v2-${yesterday}-${yesterday}`;
 const facts={revenue:1000,soldAccommodations:5,rate:200,occupancyPct:25,sourceCapacity:20};
 const closed=buildFilteredAccommodation({scope:{propertyId:property,startDate:yesterday,endDate:yesterday,currency:'MXN'},serviceState:'CLOSED',asOf:sourceAt,retrievedAt:sourceAt,dorm:facts,private:facts});
 f.docs.set(`canonical:${property}:${domain}`,{revision:1,state:{schemaVersion:1,domain,propertyId:property,source:'CLOUDBEDS_FILTERED_REPORT_110',syncedAt:sourceAt,serviceDate:yesterday,data:closed}});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
async function collect(runtimeMs=210000){
 const {withCloudbedsRequestBudget,withOptionalCloudbedsReads}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{refreshOverviewAccommodationPerformance}=await import('@/server/accommodation-performance');
 const outcome=withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',()=>withOptionalCloudbedsReads(refreshOverviewAccommodationPerformance)),{runtimeMs}).then(value=>({value,error:undefined}),error=>({value:undefined,error}));
 await vi.runAllTimersAsync();return outcome;
}
it('collects both categories and the original provider clock when the third read waits more than fifteen seconds in the existing serialized queue',async()=>{
 const before=structuredClone(f.docs);const result=await collect();expect(result).toHaveProperty('value');
 expect(result.value?.today).toMatchObject({startDate:date,asOf:sourceAt,completeness:'COMPLETE',coverage:{dormComplete:true,privateComplete:true}});
 expect(f.calls).toEqual(['DORM','PRIVATE','FRESHNESS']);
 const {getOverviewAccommodationPerformance}=await import('@/server/accommodation-performance');const calls=vi.mocked(fetch).mock.calls.length,view=await getOverviewAccommodationPerformance();
 // The raw report remains intact, but its net rate cannot supply the stay-night ADR.
 expect(view.today).toMatchObject({asOf:sourceAt,dorm:{abr:200},private:{adr:null,stay:null}});expect(fetch).toHaveBeenCalledTimes(calls);
 const yesterday=[...before.keys()][0];expect(f.docs.get(yesterday)).toEqual(before.get(yesterday));
});
it('preserves source-qualified partial evidence and the source clock when Private authority is rejected',async()=>{
 f.delay=100;f.failPrivate=true;const result=await collect();expect(result.value?.today).toMatchObject({asOf:sourceAt,completeness:'PARTIAL',dorm:{abr:200},private:{adr:null}});
 const {getOverviewAccommodationPerformance}=await import('@/server/accommodation-performance');expect((await getOverviewAccommodationPerformance()).today).toMatchObject({asOf:sourceAt,completeness:'PARTIAL',dorm:{abr:200},private:{adr:null}});
});
it('does not replace a missing provider clock with the retrieval or wrapper clock',async()=>{
 f.delay=100;f.missingClock=true;const result=await collect();expect(result.value?.today.asOf).toBeNull();
 const {getOverviewAccommodationPerformance}=await import('@/server/accommodation-performance');expect((await getOverviewAccommodationPerformance()).today).toMatchObject({asOf:null,freshness:'UNAVAILABLE',dorm:{abr:null},private:{adr:null}});
});
it('keeps the existing admitted-attempt timeout and total budget authoritative without launching queued calls after expiry',async()=>{
 f.delay=13000;const result=await collect(20000);expect(result).toHaveProperty('value');expect(result.value?.today.asOf).toBeNull();expect(result.value?.today.completeness).toBe('UNAVAILABLE');expect(f.calls).toEqual(['DORM','PRIVATE']);
 const {getOverviewAccommodationPerformance}=await import('@/server/accommodation-performance');expect((await getOverviewAccommodationPerformance()).today.freshness).toBe('UNAVAILABLE');
});
it('collects genuinely missing yesterday evidence once as well, coalescing only the identical in-flight freshness read',async()=>{
 f.docs.clear();f.delay=100;const result=await collect();expect(result.value?.today.completeness).toBe('COMPLETE');expect(result.value?.yesterday).toMatchObject({serviceState:'CLOSED',completeness:'COMPLETE',asOf:sourceAt});
 expect(f.calls).toEqual(['DORM','PRIVATE','FRESHNESS','DORM','PRIVATE']);
 const reports=[...f.docs.keys()].filter(key=>key.startsWith(`canonical:${property}:accommodation-report-v2-`));expect(reports).toHaveLength(2);
});
it('preserves the standalone fifteen-second limit outside a producer budget',async()=>{
 f.delay=16000;const {getAccommodationPerformance}=await import('@/server/accommodation-performance');const pending=getAccommodationPerformance(date);await vi.runAllTimersAsync();const result=await pending;
 expect(result).toMatchObject({asOf:null,completeness:'UNAVAILABLE',dorm:{abr:null},private:{adr:null}});expect(f.calls).toEqual(['DORM','PRIVATE','FRESHNESS']);
});
