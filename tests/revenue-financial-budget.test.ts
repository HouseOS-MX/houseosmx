import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultCommercialWave1Policy} from '@/domain/commercial-wave1';
const f=vi.hoisted(()=>({fetch:vi.fn(),managementSource:vi.fn(),report:vi.fn(),business:vi.fn()}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsFinance:f.managementSource,getCanonicalCloudbedsReporting:f.report,getCanonicalCloudbedsBusiness:f.business}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>null,saveSharedDocument:vi.fn()}));
const property='8335835769864192',date='2026-11-14',now='2026-11-14T12:00:00.000Z';
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date(now));for(const key of ['CLOUDBEDS_API_KEY','CLOUDBEDS_ACCOUNTING_TOKEN'])vi.stubEnv(key,'synthetic-budget-only');for(const mock of Object.values(f))mock.mockReset();
 f.managementSource.mockResolvedValue({data:{financial:{currency:'MXN',collected:0,refunds:0},operations:{availableUnits:120,configuredBedCapacity:122},revenueReporting:{status:'LIVE',today:{},monthToDate:{}}},sync:{syncedAt:now}});f.report.mockResolvedValue({data:{status:'LIVE',today:{}},sync:{syncedAt:now}});f.business.mockResolvedValue({data:{balances:{currency:'MXN'}},sync:{syncedAt:now}});vi.stubGlobal('fetch',f.fetch);
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
async function finish<T>(promise:Promise<T>){const settled=promise.then(value=>({value}),error=>({error}));await vi.runAllTimersAsync();return settled}
const init=(value:string)=>({method:'POST',headers:{authorization:'Bearer synthetic-budget-only','x-property-id':property},body:JSON.stringify({filters:{date:value},limit:100})});

it('puts real management forward/collection, private-room and business source reads in the same bounded producer queue',async()=>{
 const {withLiveSourceRefresh}=await import('@/server/live-source-policy'),{withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{getCloudbedsManagementView}=await import('@/server/cloudbeds-management'),{privateRoomReadModel}=await import('@/server/commercial-wave1'),{getCloudbedsBusinessData}=await import('@/server/cloudbeds-business');
 const starts:number[]=[],methods:string[]=[];let active=0,maxActive=0;
 f.fetch.mockImplementation(async(input:URL,options:RequestInit)=>{const url=new URL(input);expect(url.hostname).toBe('api.cloudbeds.com');starts.push(Date.now());methods.push(options.method??'GET');expect(options.signal).toBeDefined();active++;maxActive=Math.max(maxActive,active);await new Promise(resolve=>setTimeout(resolve,100));active--;return Response.json(url.pathname.endsWith('getDashboard')?{data:{percentageOccupied:50,roomsOccupied:60}}:{data:[]})});
 const started=Date.now(),result=await finish(withLiveSourceRefresh(property,'CLOUDBEDS',()=>withCloudbedsRequestBudget(()=>Promise.all([getCloudbedsManagementView(),privateRoomReadModel(date,60,defaultCommercialWave1Policy(now).demand),getCloudbedsBusinessData()]),{runtimeMs:40000})));
 expect(result).toHaveProperty('value');expect(starts.length).toBeGreaterThanOrEqual(19);expect(methods).toContain('POST');expect(maxActive).toBe(1);expect(starts.slice(1).every((time,i)=>time-starts[i]>=250)).toBe(true);expect(Date.now()-started).toBeLessThan(40000);
});

it('does not coalesce different Accounting filters, while identical active query bodies share one response',async()=>{
 const {withCloudbedsRequestBudget,cloudbedsProducerReadFetch}=await import('@/server/cloudbeds-request');
 f.fetch.mockImplementation(async(_input:URL,options:RequestInit)=>{await new Promise(resolve=>setTimeout(resolve,100));return Response.json({filter:JSON.parse(options.body as string).filters.date})});
 const url='https://api.cloudbeds.com/accounting/v1.0/transactions';
 const result=await finish(withCloudbedsRequestBudget(()=>Promise.all([cloudbedsProducerReadFetch(url,init('today')),cloudbedsProducerReadFetch(url,init('today')),cloudbedsProducerReadFetch(url,init('yesterday'))]).then(rows=>Promise.all(rows.map(row=>row.json())))));
 expect(result).toEqual({value:[{filter:'today'},{filter:'today'},{filter:'yesterday'}]});expect(f.fetch).toHaveBeenCalledTimes(2);
});

it('aborts a slow financial query at the existing shared deadline and never starts the queued lookup',async()=>{
 const {withCloudbedsRequestBudget,cloudbedsProducerReadFetch}=await import('@/server/cloudbeds-request');
 f.fetch.mockImplementation((_url:URL,options:RequestInit)=>new Promise((_resolve,reject)=>options.signal!.addEventListener('abort',()=>reject(new Error('Synthetic deadline abort')),{once:true})));
 const began=Date.now(),result=await finish(withCloudbedsRequestBudget(()=>Promise.allSettled([cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/transactions',init('today')),cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/transactions',init('yesterday'))]),{runtimeMs:1000}));
 expect(result).toHaveProperty('value');expect((result as any).value.every((row:any)=>row.status==='rejected')).toBe(true);expect(f.fetch).toHaveBeenCalledTimes(1);expect(Date.now()-began).toBeLessThanOrEqual(1000);
});

it('honors long financial Retry-After without an early retry or a new deadline',async()=>{
 const {withCloudbedsRequestBudget,cloudbedsProducerReadFetch}=await import('@/server/cloudbeds-request'),remember=vi.fn(async()=>{});
 f.fetch.mockResolvedValue(new Response('',{status:429,headers:{'retry-after':'60'}}));
 const result=await finish(withCloudbedsRequestBudget(()=>cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/transactions',init('today')),{runtimeMs:1000,rememberCooldown:remember}));
 expect(result).toHaveProperty('error');expect(f.fetch).toHaveBeenCalledTimes(1);expect(remember).toHaveBeenCalledTimes(1);
});

it('rejects financial mutation paths and bodies before any fetch',async()=>{
 const {cloudbedsProducerReadFetch}=await import('@/server/cloudbeds-request');
 await expect(cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/transactions',{...init('today'),body:JSON.stringify({amount:100,payee:'synthetic'})})).rejects.toThrow('Unsupported');
 await expect(cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/transfers',init('today'))).rejects.toThrow('Unsupported');expect(f.fetch).not.toHaveBeenCalled();
});

it.each([401,403])('contains optional API denial %s without poisoning valid PMS or another allowed API',async status=>{
 const {withCloudbedsRequestBudget,withOptionalCloudbedsReads,cloudbedsProducerReadFetch,cloudbedsFetch}=await import('@/server/cloudbeds-request');
 f.fetch.mockImplementation(async(input:URL)=>{await new Promise(resolve=>setTimeout(resolve,700));return Response.json({}, {status:input.pathname.endsWith('/deposits/balance')?status:200})});
 const account={headers:{authorization:'Bearer synthetic-optional-credential'}},pms={headers:{'x-api-key':'synthetic-original-pms'}};
 const outcome=await finish(withCloudbedsRequestBudget(async()=>{
  await expect(withOptionalCloudbedsReads(()=>cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/deposits/balance',account))).rejects.toMatchObject({code:'CLOUDBEDS_AUTHENTICATION_FAILED'});
  await expect(withOptionalCloudbedsReads(()=>cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/deposits/balance',account))).rejects.toMatchObject({deferred:true});
  return Promise.all([cloudbedsFetch(new URL('https://api.cloudbeds.com/api/v1.3/getReservations'),pms),withOptionalCloudbedsReads(()=>cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/transactions',{...init('today'),...account}))]);
 }));
 expect((outcome as any).value.map((r:Response)=>r.status)).toEqual([200,200]);expect(f.fetch).toHaveBeenCalledTimes(3);
});

it('preserves the original fail-closed PMS authentication guard and does not fetch queued work',async()=>{
 const {withCloudbedsRequestBudget,withOptionalCloudbedsReads,cloudbedsProducerReadFetch,cloudbedsFetch}=await import('@/server/cloudbeds-request');
 f.fetch.mockResolvedValue(Response.json({}, {status:401}));
 const outcome=await finish(withCloudbedsRequestBudget(()=>Promise.allSettled([cloudbedsFetch(new URL('https://api.cloudbeds.com/api/v1.3/getReservations'),{headers:{'x-api-key':'synthetic-original-pms'}}),withOptionalCloudbedsReads(()=>cloudbedsProducerReadFetch('https://api.cloudbeds.com/accounting/v1.0/transactions',init('today')))])));
 expect((outcome as any).value.every((r:any)=>r.status==='rejected'&&r.reason.code==='CLOUDBEDS_AUTHENTICATION_FAILED')).toBe(true);expect(f.fetch).toHaveBeenCalledOnce();
});

it('uses same-cycle confirmed finance/business after their read TTL without collecting them twice',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{getCloudbedsManagementView}=await import('@/server/cloudbeds-management');
 const finance=await f.managementSource(),business=await f.business();f.managementSource.mockClear();f.business.mockClear();vi.setSystemTime(Date.now()+61000);
 f.fetch.mockImplementation(async()=>{await new Promise(resolve=>setTimeout(resolve,700));return Response.json({data:[]})});
 const result=await finish(withCloudbedsRequestBudget(()=>getCloudbedsManagementView({finance,business})));
 expect(result).toHaveProperty('value');expect(f.managementSource).not.toHaveBeenCalled();expect(f.business).not.toHaveBeenCalled();expect((result as any).value.asOf).toBe(now);
});
