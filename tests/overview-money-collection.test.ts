import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),delay:8000,saveDelay:500,failSave:false,failLedger:false,malformed:false,wrongForecast:false,pageForever:false,calls:[] as string[],commits:[] as number[]}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)??null),
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(key=>f.docs.has(key)).map(key=>[key,structuredClone(f.docs.get(key))])),
 saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{await new Promise(resolve=>setTimeout(resolve,f.saveDelay));if(f.failSave)throw Error('Synthetic persistence unavailable');if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false};const document={scope,state:structuredClone(state),revision:revision+1,updatedAt:new Date().toISOString()};f.docs.set(scope,document);f.commits.push(Date.now());return{ok:true,document};},
}));
const property='8335835769864192',date='2026-11-24',at=Date.parse('2026-11-24T18:00:00Z');
beforeEach(()=>{
 vi.resetModules();vi.useFakeTimers();vi.setSystemTime(at);vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);f.docs.clear();f.delay=8000;f.saveDelay=500;f.failSave=false;f.failLedger=false;f.malformed=false;f.wrongForecast=false;f.pageForever=false;f.calls=[];f.commits=[];
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL,init:RequestInit)=>{
  const url=new URL(input);expect(url.origin).toBe('https://api.cloudbeds.com');const body=init.body?JSON.parse(String(init.body)):null,kind=body?.filters?.field==='service_date'?'ledger':body?'cash':'forecast';f.calls.push(kind);
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{init.signal?.removeEventListener('abort',abort);resolve();},f.delay),abort=()=>{clearTimeout(timer);reject(new DOMException('Synthetic deadline','AbortError'));};if(init.signal?.aborted)abort();else init.signal?.addEventListener('abort',abort,{once:true});});
  if(f.failLedger&&kind==='ledger')return new Response('',{status:403});if(f.malformed)return Response.json({unrecognized:true});
  if(kind==='forecast')return Response.json({results:[{date:f.wrongForecast?'2026-11-23':date,room_revenue:100}]});
  if(f.pageForever)return Response.json({transactions:[{internalTransactionCode:'9300',amount:-10,currency:'MXN'}],nextPageToken:'page-'+f.calls.length});
  return Response.json({transactions:[{internalTransactionCode:'9300',amount:kind==='cash'?-10:-15,currency:'MXN'},{internalTransactionCode:'9300A',amount:kind==='cash'?2:3,currency:'MXN'}]});
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
async function run(coreMs=185287){
 const {withCloudbedsRequestBudget,withOptionalCloudbedsReads}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{refreshOverviewMoney}=await import('@/server/overview-money');
 let coreConfirmed=false;const work=withCloudbedsRequestBudget(async()=>{await new Promise(resolve=>setTimeout(resolve,coreMs));coreConfirmed=true;return withLiveSourceRefresh(property,'CLOUDBEDS',()=>withOptionalCloudbedsReads(()=>refreshOverviewMoney(date)));});
 const outcome=work.then(value=>({value,error:undefined}),error=>({value:undefined,error}));await vi.runAllTimersAsync();return{...await outcome,coreConfirmed};
}
it('durably captures three single-page 8s inputs after the observed 185.287s core within the original 210s provider budget',async()=>{
 const result=await run();expect(result.error).toBeUndefined();expect(result.coreConfirmed).toBe(true);expect(result.value).toEqual({ok:true,todaySaved:true,yesterdaySaved:true});expect(f.calls).toEqual(['cash','forecast','ledger']);expect(Math.max(...f.commits)-at).toBe(209787);
 const {getOverviewFinance,savedLedgerView}=await import('@/server/overview-money');const current=await getOverviewFinance();expect(current.collections.value).toMatchObject({collected:10,refunds:2,netCollected:8});expect(current.forecast.value).toBe(100);expect(current.collections.confirmedAt).not.toBe(current.forecast.confirmedAt);
 const ledger=savedLedgerView(f.docs.get(`canonical:${property}:overview-money-v1-2026-11-23`),'2026-11-23');expect(ledger).toMatchObject({state:'LAST_CONFIRMED',value:{collected:12,refunds:3,netCollected:12}});expect(fetch).toHaveBeenCalledTimes(3);
});
it('does not certify the third input when 188.098s core plus 3x8s cannot fit, even if a failure receipt saves after 210s',async()=>{
 const result=await run(188098);expect(result.coreConfirmed).toBe(true);expect(result.value?.ok).toBe(false);expect(f.commits.some(stamp=>stamp-at>210000)).toBe(true);
 const {getOverviewFinance,savedLedgerView}=await import('@/server/overview-money');const current=await getOverviewFinance();expect(current.collections.value?.collected).toBe(10);expect(current.forecast.value).toBe(100);expect(savedLedgerView(f.docs.get(`canonical:${property}:overview-money-v1-2026-11-23`),'2026-11-23')).toMatchObject({state:'UNAVAILABLE',value:null,confirmedAt:null});
});
it('does not call complete provider results durable when required storage fails',async()=>{f.delay=100;f.failSave=true;const result=await run(0);expect(result.value?.ok).toBe(false);expect(f.docs.size).toBe(0);});
it('never confirms a wrong-date forecast or a malformed response as zero',async()=>{f.delay=100;f.wrongForecast=true;expect((await run(0)).value?.ok).toBe(false);const {getOverviewFinance}=await import('@/server/overview-money');expect((await getOverviewFinance()).forecast.value).toBeNull();});
it('rejects incomplete pagination at the unchanged ten-page bound',async()=>{f.delay=10;f.pageForever=true;expect((await run(0)).value?.ok).toBe(false);expect(f.calls.filter(kind=>kind==='cash')).toHaveLength(10);expect(f.calls.filter(kind=>kind==='ledger')).toHaveLength(10);const {getOverviewFinance}=await import('@/server/overview-money');expect((await getOverviewFinance()).collections.value).toBeNull();});
it('reuses complete reads and rejected reads within one producer only, without a late fallback or cross-cycle cache',async()=>{
 f.delay=10;f.failLedger=true;
 const {withCloudbedsRequestBudget,withOptionalCloudbedsReads}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{readConfirmedCurrentCash}=await import('@/server/cloudbeds-finance'),{readConfirmedLedgerCollections,getCloudbedsCollectionsForDate}=await import('@/server/cloudbeds-collections'),{readConfirmedRoomForecast}=await import('@/server/cloudbeds-reporting-revenue');
 const work=withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',()=>withOptionalCloudbedsReads(async()=>{
  const first=await readConfirmedCurrentCash(date),second=await readConfirmedCurrentCash(date);expect(second).toBe(first);
  const forecast=await readConfirmedRoomForecast(date);expect(await readConfirmedRoomForecast(date)).toEqual(forecast);
  await expect(readConfirmedLedgerCollections('2026-11-23')).rejects.toMatchObject({httpStatus:403});expect((await getCloudbedsCollectionsForDate('2026-11-23')).status).toBe('AUTH_REQUIRED');
 })));await vi.runAllTimersAsync();await work;expect(f.calls).toEqual(['cash','forecast','ledger']);
 const next=withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',()=>withOptionalCloudbedsReads(()=>readConfirmedCurrentCash(date))));await vi.runAllTimersAsync();await next;expect(f.calls).toEqual(['cash','forecast','ledger','cash']);
});
it('preserves earlier confirmed values and original clocks on a later denied refresh, without extending current expiry',async()=>{
 f.delay=10;await run(0);const {getOverviewFinance,savedLedgerView}=await import('@/server/overview-money');const original=await getOverviewFinance(),ledger=structuredClone(savedLedgerView(f.docs.get(`canonical:${property}:overview-money-v1-2026-11-23`),'2026-11-23'));
 vi.setSystemTime(at+600000);f.malformed=true;expect((await run(0)).value?.ok).toBe(false);const next=await getOverviewFinance();expect(next.collections).toMatchObject({value:original.collections.value,confirmedAt:original.collections.confirmedAt,state:'LAST_CONFIRMED',outcome:'UNAVAILABLE'});expect(next.forecast.confirmedAt).toBe(original.forecast.confirmedAt);expect(savedLedgerView(f.docs.get(`canonical:${property}:overview-money-v1-2026-11-23`),'2026-11-23')?.confirmedAt).toBe(ledger?.confirmedAt);
 vi.setSystemTime(at+31*60000);expect((await getOverviewFinance()).collections.value).toBeNull();
});
it.each(['wrong-property','wrong-service-date','outside-window','currency','nonfinite','truncated'])('does not confirm %s Accounting evidence',async kind=>{
 f.delay=10;vi.mocked(fetch).mockImplementation(async(_input:any,init:any)=>{const ledger=JSON.parse(String(init.body??'{}')).filters?.field==='service_date',row:any={internalTransactionCode:'9300',amount:-10,currency:'MXN'};if(kind==='wrong-property')row.property_id='other';if(kind==='wrong-service-date')row.service_date='2026-11-22';if(kind==='outside-window')row.transaction_datetime='2026-11-23T05:59:00Z';if(kind==='currency')row.currency='USD';if(kind==='nonfinite')row.amount='NaN';if(!init.body)return Response.json({results:[{date,room_revenue:100}]});return Response.json({transactions:[row],...(kind==='truncated'?{hasMore:true}:{})});});
 const result=await run(0);expect(result.value?.ok).toBe(false);const {getOverviewFinance,savedLedgerView}=await import('@/server/overview-money');const cash=(await getOverviewFinance()).collections.value,ledger=savedLedgerView(f.docs.get(`canonical:${property}:overview-money-v1-2026-11-23`),'2026-11-23')?.value;
 if(kind==='wrong-service-date')expect(ledger).toBeNull();else if(kind==='outside-window')expect(cash).toBeNull();else{expect(cash).toBeNull();expect(ledger).toBeNull();}
});
it('shares the real queue with early accommodation and required DOB, while current Money starts only after required completion',async()=>{
 f.delay=100;f.saveDelay=0;const original=vi.mocked(fetch).getMockImplementation()!,starts:number[]=[];let active=0,maxActive=0;
 vi.mocked(fetch).mockImplementation(async(input:any,init:any)=>{starts.push(Date.now());active++;maxActive=Math.max(active,maxActive);try{
  const url=new URL(input);if(url.pathname.includes('/stock_reports/')||url.pathname.includes('/datasets/')){await new Promise(resolve=>setTimeout(resolve,100));return Response.json(url.pathname.includes('/datasets/')?{updated_at:'2026-11-24T18:00:00Z'}:{total:20,metrics:{room_revenue:{sum:1000},rooms_sold:{sum:5},adr:{aggregated:200},occupancy:{aggregated:25},capacity_count:{sum:20}}});}
  if(url.pathname.endsWith('/getGuests')){f.calls.push('required-dob');await new Promise(resolve=>setTimeout(resolve,100));return Response.json({success:true,data:[]});}
  return await original(input,init);
 }finally{active--;}});
 const {withCloudbedsRequestBudget,withOptionalCloudbedsReads,cloudbedsFetch}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{refreshOverviewAccommodationPerformance}=await import('@/server/accommodation-performance'),{refreshOverviewMoney}=await import('@/server/overview-money');let core=false;
 const work=withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',async()=>{
  const accommodation=withOptionalCloudbedsReads(refreshOverviewAccommodationPerformance);await cloudbedsFetch(new URL('https://api.cloudbeds.com/api/v1.2/getGuests?propertyID='+property),{headers:{'x-api-key':'synthetic-only'}});core=true;
  const money=await withOptionalCloudbedsReads(()=>refreshOverviewMoney(date));await accommodation;return money;
 }));await vi.runAllTimersAsync();expect(await work).toMatchObject({ok:true});expect(core).toBe(true);expect(f.calls.indexOf('required-dob')).toBeLessThan(f.calls.indexOf('cash'));expect(maxActive).toBe(1);expect(starts.slice(1).every((time,index)=>time-starts[index]>=250)).toBe(true);expect(Date.now()-at).toBeLessThan(210000);
});
it('confirms a complete empty Accounting read as genuine zero, not missing or truncated data',async()=>{
 f.delay=0;vi.mocked(fetch).mockImplementation(async(_input:any,init:any)=>Response.json(init.body?{transactions:[]}:{results:[{date,room_revenue:0}]}));expect((await run(0)).value?.ok).toBe(true);const {getOverviewFinance}=await import('@/server/overview-money');expect((await getOverviewFinance()).collections.value).toMatchObject({collected:0,refunds:0,netCollected:0});expect((await getOverviewFinance()).forecast.value).toBe(0);
});
it('the later full report reuses the critical exact-date forecast and preserves its original diagnostics',async()=>{
 f.delay=10;const {withCloudbedsRequestBudget,withOptionalCloudbedsReads}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{readConfirmedRoomForecast,getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const work=withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',()=>withOptionalCloudbedsReads(async()=>{const original=await readConfirmedRoomForecast(date),report=await getCloudbedsRevenueReporting(date);expect(report.forecastToday.roomRevenue).toBe(original.value);expect(report.forecastDiagnostics).toMatchObject({requestOutcome:'FULFILLED',httpStatus:200,selectedRowMatchesDate:true,mappedValueFinite:true});})));await vi.runAllTimersAsync();await work;expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('/room_revenue_14_days_forecast'))).toHaveLength(1);expect(fetch).toHaveBeenCalledTimes(4);
});
it.each([{delay:8000,pages:1,expected:true},{delay:100,pages:10,expected:true},{delay:8000,pages:10,expected:false}])('source-barrier feasibility with real accommodation/DOB/Money collectors: %j',async scenario=>{
 // Synthetic source-faithful workload, not measured Production phase timings.
 // FrontDesk's existing before-guests position is represented by DB work.
 vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');f.saveDelay=500;const starts:number[]=[],kinds:string[]=[],pages={cash:0,ledger:0};let active=0,maxActive=0;
 vi.mocked(fetch).mockImplementation(async(input:any,init:any)=>{
  const url=new URL(input),endpoint=url.pathname.split('/').at(-1)!,body=init.body?JSON.parse(String(init.body)):null;
  const kind=url.pathname.includes('/accounting/')?(body.filters.field==='service_date'?'ledger':'cash'):url.pathname.includes('forecast')?'forecast':endpoint;
  starts.push(Date.now());kinds.push(kind);active++;maxActive=Math.max(maxActive,active);
  try{await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{init.signal?.removeEventListener('abort',abort);resolve()},scenario.delay),abort=()=>{clearTimeout(timer);reject(new DOMException('Synthetic deadline','AbortError'))};if(init.signal?.aborted)abort();else init.signal?.addEventListener('abort',abort,{once:true});});
   if(kind==='cash'||kind==='ledger'){const page=++pages[kind];return Response.json({transactions:[{internalTransactionCode:'9300',amount:-1,currency:'MXN'}],...(page<scenario.pages?{nextPageToken:String(page)}:{})});}
   if(kind==='forecast')return Response.json({results:[{date,room_revenue:0}]});
   if(url.pathname.includes('/stock_reports/'))return Response.json({total:20,metrics:{room_revenue:{sum:1000},rooms_sold:{sum:5},adr:{aggregated:200},occupancy:{aggregated:25},capacity_count:{sum:20}}});
   if(endpoint==='updated_at')return Response.json({updated_at:new Date(at).toISOString()});
   if(endpoint==='getGuest')return Response.json({success:true,data:{guestID:'A',birthDate:'1990-11-24'}});
   if(endpoint==='getReservation')return Response.json({success:true,data:{propertyID:property,reservationID:'R',status:'checked_in',startDate:'2026-11-20',endDate:'2026-11-28',guestList:[{guestID:'A',guestName:'Synthetic A',guestStatus:'in_house'}]}});
   if(endpoint==='getReservations')return Response.json({success:true,data:url.searchParams.has('checkInFrom')?[]:[{propertyID:property,reservationID:'R',status:'checked_in',startDate:'2026-11-20',endDate:'2026-11-28',numberOfGuests:1,guestList:[{guestID:'A',guestName:'Synthetic A',guestStatus:'checked_in'}]}]});
   return Response.json({success:true,data:[]});
  }finally{active--;}
 });
 const {withCloudbedsRequestBudget,withOptionalCloudbedsReads}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{refreshOverviewAccommodationPerformance}=await import('@/server/accommodation-performance'),{getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{refreshOverviewMoney}=await import('@/server/overview-money');
 let boundaryAt=0,finishedAt=0,moneyAt=0;let nativeDob:any;
 const work=withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',async()=>{
  const accommodation=withOptionalCloudbedsReads(refreshOverviewAccommodationPerformance);
  await new Promise(resolve=>setTimeout(resolve,100000)); // unchanged prior operational DB work
  const {cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');
  // Canonical native-source fixtures spend their real queue costs before the barrier.
  await Promise.all([cloudbedsOperationalRequest('getReservations',{propertyID:property,status:'checked_in',includeGuestsDetails:true,includeAllRooms:true,pageNumber:1,pageSize:100}),cloudbedsOperationalRequest('getRoomTypes',{propertyID:property}),cloudbedsOperationalRequest('getGuest',{propertyID:property,guestID:'A',includeGuestRequirements:false})]);
  nativeDob=await getCloudbedsDobSnapshot({date,horizonEnd:'2026-11-30',fallbackGuests:[],expectedGuests:1,membership:{property:{id:property},date,asOf:new Date(at).toISOString(),inHouse:[{reservationID:'R',status:'checked_in',checkIn:'2026-11-20',checkOut:'2026-11-28',guestCount:1,guestCountEstimated:false}]} as any},false,{requireRefreshOutcome:true,deferHorizon:{}});
  expect(nativeDob.refreshSucceeded).toBe(true);expect(nativeDob.todayCheck).toMatchObject({status:'COMPLETE',scope:'VERIFIED_CURRENT_GUESTS'});
  expect(f.docs.get(`canonical:${property}:guest-dob-current-v1`)?.state.todayCheck.confirmedAt).toBe(nativeDob.todayCheck.confirmedAt);
  boundaryAt=Date.now()-at;
  const money=withOptionalCloudbedsReads(()=>refreshOverviewMoney(date)).then(value=>{moneyAt=Date.now()-at;return value;});
  await new Promise(resolve=>setTimeout(resolve,70000)); // governance work; no financial prerequisite
  const value=await money;await accommodation;finishedAt=Date.now()-at;return value;
 }));const settled=work.then(value=>({value}),error=>({error}));await vi.runAllTimersAsync();const result=await settled;
 expect((result as {error?:unknown}).error).toBeUndefined();expect(result).toHaveProperty('value.ok',scenario.expected);expect(maxActive).toBe(1);expect(starts.slice(1).every((time,i)=>time-starts[i]>=250)).toBe(true);
 expect(starts.every(time=>time-at<210000)).toBe(true);expect(kinds.filter(kind=>['cash','ledger','forecast'].includes(kind)).length).toBeLessThanOrEqual(21);
 if(scenario.delay===8000){expect(finishedAt).toBeGreaterThan(210000);expect(finishedAt).toBeLessThan(240000);} // late #504 boundary has no provider time in the slow workload
 if(scenario.expected){expect(moneyAt).toBeLessThanOrEqual(210000);expect(pages).toEqual({cash:scenario.pages,ledger:scenario.pages});}
 else{const {getOverviewFinance}=await import('@/server/overview-money');expect((await getOverviewFinance()).collections.value).toBeNull();}
 console.info('synthetic_money_barrier_capacity',JSON.stringify({delayMs:scenario.delay,pages:scenario.pages,boundaryMs:boundaryAt,moneySettledMs:moneyAt,leaseWorkSettledMs:finishedAt,complete:scenario.expected,requests:starts.length}));
});
it('exposes the same travel-party canonical proof once while standalone callers retain their original aggregate contract',async()=>{
 vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');f.saveDelay=0;vi.mocked(fetch).mockResolvedValue(Response.json({success:true,data:[{reservationID:'R',numberOfGuests:2}]}));
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{withLiveSourceRefresh}=await import('@/server/live-source-policy'),{getCloudbedsTravelPartySource,getCloudbedsTravelPartySummary}=await import('@/server/cloudbeds-travel-party');
 const work=withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',async()=>{const source=await getCloudbedsTravelPartySource();expect(source.sync).toMatchObject({scope:`canonical:${property}:travel-party-current`,source:'CLOUDBEDS_PMS',serviceDate:null,freshness:'LIVE'});const summary=await getCloudbedsTravelPartySummary();expect(summary).toEqual(source.data);expect(summary).not.toHaveProperty('date');expect((await getCloudbedsTravelPartySource()).sync.syncedAt).toBe(source.sync.syncedAt);return summary;}));await vi.runAllTimersAsync();const summary=await work;expect(summary).toMatchObject({basis:'CLOUDBEDS_RESERVATION_PARTY_SIZE',pair:{reservations:1,guests:2}});expect(fetch).toHaveBeenCalledOnce();expect(await getCloudbedsTravelPartySummary()).toEqual(summary);expect(fetch).toHaveBeenCalledOnce();
});

it('recognizes a November payment for a December stay, and a December refund on its own day',async()=>{
 vi.useRealTimers();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-12-02T18:00:00Z');
 f.saveDelay=0;
 const {collectMissingPnlDay}=await import('@/server/overview-money');
 const {withLiveSourceRefresh}=await import('@/server/live-source-policy');
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const calls:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(_input:unknown,init:RequestInit)=>{
  const {filters}=JSON.parse(String(init.body));
  const [from,to]=filters.and;
  expect(from.field).toBe('transaction_datetime');expect(to.field).toBe('transaction_datetime');
  calls.push(from.value);
  const rows=[
   {internalTransactionCode:'9300',amount:-600,transactionDatetime:'2026-12-01T05:59:59Z',serviceDate:'2026-12-03'},
   {internalTransactionCode:'9300R',amount:-600,transactionDatetime:'2026-12-01T05:59:59Z',serviceDate:'2026-12-03'},
   {internalTransactionCode:'1000',amount:1200,transactionDatetime:'2026-12-01T05:59:59Z',serviceDate:'2026-12-03'},
   {internalTransactionCode:'9300A',amount:75,transactionDatetime:'2026-12-01T06:00:00Z',serviceDate:'2026-12-03'},
  ];
  return Response.json({transactions:rows.filter(r=>Date.parse(r.transactionDatetime)>=Date.parse(from.value)&&Date.parse(r.transactionDatetime)<Date.parse(to.value))});
 }));
 for(let pass=0;pass<2;pass++)expect(await withCloudbedsRequestBudget(()=>withLiveSourceRefresh(property,'CLOUDBEDS',()=>collectMissingPnlDay('2026-12-02')))).toBe(true);
 expect(calls).toEqual(['2026-12-01T06:00:00Z','2026-11-30T06:00:00Z']);
 const amount=(day:string)=>f.docs.get('canonical:'+property+':overview-money-v1-'+day).state.data.cash.value.netCollected;
 expect(amount('2026-11-30')).toBe(600);expect(amount('2026-12-01')).toBe(-75);
});
