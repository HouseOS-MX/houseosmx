import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const url=(path:string)=>new URL('https://synthetic.invalid/'+path),init=()=>({headers:{'x-api-key':'SYNTH-private-credential'}});
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-03T18:00:00Z'));vi.spyOn(Math,'random').mockReturnValue(0);vi.stubEnv('CLOUDBEDS_API_KEY','SYNTH-private-credential');});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
const settle=async<T>(work:Promise<T>)=>{const result=work.then(value=>({value}),error=>({error}));await vi.runAllTimersAsync();return result;};
it('observes only an existing open budget without reserving attempts or changing queue timing',async()=>{
 const m=await import('@/server/cloudbeds-request'),starts:number[]=[];vi.stubGlobal('fetch',vi.fn(async()=>{starts.push(Date.now());return Response.json({success:true});}));expect(m.cloudbedsBudgetOpen()).toBe(false);
 const result=await settle(m.withCloudbedsRequestBudget(async()=>{for(let i=0;i<100;i++)expect(m.cloudbedsBudgetOpen()).toBe(true);expect(fetch).not.toHaveBeenCalled();await m.cloudbedsFetch(url('first'),init());expect(m.cloudbedsBudgetOpen()).toBe(true);await m.cloudbedsFetch(url('second'),init());expect(m.cloudbedsBudgetOpen()).toBe(false);},{maxAttempts:2}));
 expect(result).toHaveProperty('value');expect(fetch).toHaveBeenCalledTimes(2);expect(starts[1]-starts[0]).toBe(250);expect(m.cloudbedsBudgetOpen()).toBe(false);
});
it('observes global authentication blocks while preserving optional authentication isolation',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn());await m.withCloudbedsRequestBudget(async()=>{await m.withOptionalCloudbedsReads(async()=>m.rejectCloudbedsBudgetAuthentication());expect(m.cloudbedsBudgetOpen()).toBe(true);m.rejectCloudbedsBudgetAuthentication();expect(m.cloudbedsBudgetOpen()).toBe(false);});expect(fetch).not.toHaveBeenCalled();
});
it('observes closed and elapsed budgets without reviving their timers or async context',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn());let late!:Promise<boolean>;
 await m.withCloudbedsRequestBudget(async()=>{expect(m.cloudbedsBudgetOpen()).toBe(true);late=new Promise(resolve=>setTimeout(()=>resolve(m.cloudbedsBudgetOpen()),1));});await vi.runAllTimersAsync();expect(await late).toBe(false);
 await m.withCloudbedsRequestBudget(async()=>{const began=Date.now();vi.setSystemTime(began+210000);expect(m.cloudbedsBudgetOpen()).toBe(false);});expect(fetch).not.toHaveBeenCalled();
});
it('observes coordination failure without retrying or granting another provider attempt',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:429,headers:{'retry-after':'1'}})));
 const result=await settle(m.withCloudbedsRequestBudget(async()=>{await expect(m.cloudbedsFetch(url('getGuest'),init())).rejects.toMatchObject({reason:'COORDINATION_FAILED'});expect(m.cloudbedsBudgetOpen()).toBe(false);},{rememberCooldown:async()=>{throw Error('Synthetic cooldown save failure');}}));expect(result).toHaveProperty('value');expect(fetch).toHaveBeenCalledOnce();
});
it('uses one conservative budget across concurrent PMS, roster, profile, nationality, capacity and travel-party callers',async()=>{
 const m=await import('@/server/cloudbeds-request'),starts:number[]=[];let running=0,peak=0;
 vi.stubGlobal('fetch',vi.fn(async()=>{starts.push(Date.now());peak=Math.max(peak,++running);await new Promise(r=>setTimeout(r,40));running--;return Response.json({success:true,data:[]});}));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.all(['getDashboard','getGuestsByFilter','getGuest','getReservation','getRooms','getReservations'].map(path=>m.cloudbedsFetch(url(path),init())))));
 expect(r).toHaveProperty('value');expect(starts).toHaveLength(6);expect(peak).toBe(1);expect(starts.slice(1).every((t,i)=>t-starts[i]>=250)).toBe(true);
});
it('pauses all queued callers after 429, honors Retry-After plus positive jitter, and accepts a recovered retry',async()=>{
 const m=await import('@/server/cloudbeds-request'),starts:Array<{at:number;path:string}>=[],remember=vi.fn(async()=>{});let first=true;
 vi.stubGlobal('fetch',vi.fn(async(u:URL)=>{starts.push({at:Date.now(),path:u.pathname});if(first){first=false;return new Response('',{status:429,headers:{'retry-after':'2'}})}return Response.json({success:true});}));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.all(['getGuest','getReservation','getRooms'].map(x=>m.cloudbedsFetch(url(x),init()))),{rememberCooldown:remember}));
 expect(r).toHaveProperty('value');expect(starts).toHaveLength(4);expect(starts[1].path).toBe('/getGuest');expect(starts[1].at-starts[0].at).toBeGreaterThanOrEqual(2100);expect(starts[2].at-starts[1].at).toBeGreaterThanOrEqual(250);expect(remember).toHaveBeenCalledOnce();
});
it('honors an HTTP-date Retry-After and never shortens a retained cross-instance cooldown',async()=>{
 const m=await import('@/server/cloudbeds-request'),start=Date.now(),times:number[]=[];let n=0;
 vi.stubGlobal('fetch',vi.fn(async()=>{times.push(Date.now());return ++n===1?new Response('',{status:429,headers:{'retry-after':new Date(start+8000).toUTCString()}}):Response.json({success:true});}));
 const r=await settle(m.withCloudbedsRequestBudget(()=>m.cloudbedsFetch(url('getGuest'),init()),{cooldownUntil:new Date(start+3000).toISOString()}));expect(r).toHaveProperty('value');expect(times[0]-start).toBe(3000);expect(times[1]).toBeGreaterThanOrEqual(start+8100);
});
it('bounds persistent rate limits to three attempts and shares the resulting cooldown with another queued request',async()=>{
 const m=await import('@/server/cloudbeds-request'),times:number[]=[],remember=vi.fn(async()=>{});
 vi.stubGlobal('fetch',vi.fn(async()=>{times.push(Date.now());return new Response('',{status:429,headers:{'retry-after':'1'}});}));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.allSettled([m.cloudbedsFetch(url('getGuest'),init()),m.cloudbedsFetch(url('getReservation'),init())]),{maxAttempts:3,rememberCooldown:remember}));
 expect(fetch).toHaveBeenCalledTimes(3);expect(times[1]-times[0]).toBeGreaterThanOrEqual(1100);expect(times[2]-times[1]).toBeGreaterThanOrEqual(2100);expect(remember).toHaveBeenCalledTimes(3);expect((r as any).value.every((x:any)=>x.status==='rejected')).toBe(true);
});
it('defers rather than retrying early when Retry-After exceeds the remaining runtime',async()=>{
 const m=await import('@/server/cloudbeds-request'),remember=vi.fn(async()=>{});
 vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:429,headers:{'retry-after':'120'}})));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.allSettled([m.cloudbedsFetch(url('getGuest'),init()),m.cloudbedsFetch(url('getReservation'),init())]),{runtimeMs:10_000,rememberCooldown:remember}));expect(fetch).toHaveBeenCalledOnce();expect(remember).toHaveBeenCalledOnce();expect((r as any).value[0].reason).toMatchObject({category:'RATE_LIMITED'});expect((r as any).value[1].reason).toMatchObject({reason:'DEADLINE_EXCEEDED',attemptCount:0});
});
it('fails closed before any provider call when a durable cooldown outlasts the new owner budget',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn());const r=await settle(m.withCloudbedsRequestBudget(()=>m.cloudbedsFetch(url('getGuest'),init()),{runtimeMs:1000,cooldownUntil:new Date(Date.now()+2000).toISOString()}));expect(r).toMatchObject({error:{reason:'DEADLINE_EXCEEDED'}});expect(fetch).not.toHaveBeenCalled();
});
it('keeps a total attempt bound shared across successful calls and retries',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true})));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.allSettled(Array.from({length:20},(_,i)=>m.cloudbedsFetch(url('getGuest?i='+i),init()))),{maxAttempts:4}));expect(fetch).toHaveBeenCalledTimes(4);expect((r as any).value.filter((x:any)=>x.status==='fulfilled')).toHaveLength(4);expect((r as any).value[4].reason).toMatchObject({reason:'BUDGET_EXHAUSTED',attemptCount:0});
});
it.each([401,403])('does not retry authentication %s or launch queued fallback/profile requests',async status=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status})));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.allSettled(['getGuest','getReservation','getRooms'].map(x=>m.cloudbedsFetch(url(x),init())))));expect(fetch).toHaveBeenCalledOnce();expect((r as any).value.every((x:any)=>x.reason.category==='AUTHENTICATION')).toBe(true);
});
it('coalesces identical authenticated reads despite irrelevant property-header differences and preserves body independence',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true})));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.all([m.cloudbedsFetch(url('getGuest?propertyID=p&guestID=g'),init()),m.cloudbedsFetch(url('getGuest?guestID=g&propertyID=p'),{headers:{...init().headers,'X-PROPERTY-ID':'p'}})])));expect(fetch).toHaveBeenCalledOnce();expect(await (r as any).value[0].json()).toEqual(await (r as any).value[1].json());
});
it('does not coalesce across credentials or different source queries',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true})));
 await settle(m.withCloudbedsRequestBudget(()=>Promise.all([m.cloudbedsFetch(url('getGuest?guestID=a'),init()),m.cloudbedsFetch(url('getGuest?guestID=a'),{headers:{'x-api-key':'another-synthetic-key'}}),m.cloudbedsFetch(url('getGuest?guestID=b'),init())])));expect(fetch).toHaveBeenCalledTimes(3);
});
it('cancels queued work without a provider request',async()=>{
 const m=await import('@/server/cloudbeds-request'),c=new AbortController();c.abort();vi.stubGlobal('fetch',vi.fn());const r=await settle(m.withCloudbedsRequestBudget(()=>m.cloudbedsFetch(url('getGuest'),{...init(),signal:c.signal})));expect(r).toMatchObject({error:{reason:'CANCELLED',attemptCount:0}});expect(fetch).not.toHaveBeenCalled();
});
it.each([['CANCELLED',1000,200],['DEADLINE_EXCEEDED',200,0]])('aborts an in-flight request for %s and never leaks queued work after ownership ends',async(reason,runtime,cancelAt)=>{
 const m=await import('@/server/cloudbeds-request'),controller=new AbortController();
 vi.stubGlobal('fetch',vi.fn(async(_url:URL,init:RequestInit)=>new Promise<Response>((_resolve,reject)=>init.signal!.addEventListener('abort',()=>reject(new DOMException('SYNTH-private','AbortError')),{once:true}))));
 const work=m.withCloudbedsRequestBudget(()=>m.cloudbedsFetch(url('getGuest'),{...init(),signal:controller.signal}),{runtimeMs:Number(runtime)});if(cancelAt)setTimeout(()=>controller.abort(),Number(cancelAt));const r=await settle(work);expect(r).toMatchObject({error:{reason}});expect(fetch).toHaveBeenCalledOnce();
});
it('does not launch more calls when durable cooldown persistence fails',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:429,headers:{'retry-after':'1'}})));
 const r=await settle(m.withCloudbedsRequestBudget(()=>Promise.allSettled(['getGuest','getReservation'].map(x=>m.cloudbedsFetch(url(x),init()))),{rememberCooldown:async()=>{throw Error('synthetic storage failure')}}));expect(fetch).toHaveBeenCalledOnce();expect((r as any).value.every((x:any)=>x.reason.reason==='COORDINATION_FAILED')).toBe(true);
});
it('preserves recovered retry diagnostics without turning a valid response into an unresolved failure',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request'),{captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');let n=0;
 vi.stubGlobal('fetch',vi.fn(async()=>++n===1?new Response('',{status:429,headers:{'retry-after':'1'}}):Response.json({success:true,data:{guestID:'synthetic',birthDate:'1990-01-01'}})));
 const r=await settle(withCloudbedsRequestBudget(()=>captureSupportingRefresh(()=>cloudbedsOperationalRequest('getGuest',{},true))));expect((r as any).value.succeeded).toBe(true);expect((r as any).value.failures).toEqual([expect.objectContaining({httpStatus:429,category:'RATE_LIMITED',attemptCount:1})]);expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([
 ['User who approved this connection is not active anymore','CONNECTION_INACTIVE'],
 ["None of the included property id's match the access_token user's property id",'PROPERTY_ACCESS_DENIED'],
 ['Your request could not be fully completed. The property(ies) you are accessing have an invalid status. See details: canceled: SYNTH-private','PROPERTY_INACTIVE'],
 ['SYNTH-private unexplained rejection','UNKNOWN'],
])('retains only documented rejection category %s',async(message,category)=>{
 const {cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request'),{captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:false,message})));
 const result=await captureSupportingRefresh(async()=>{try{await cloudbedsOperationalRequest('getGuestsByFilter',{propertyIDs:'synthetic',status:'in_house'},true)}catch{return null}});expect(result.succeeded).toBe(false);expect(result.failures[0]).toMatchObject({httpStatus:200,category});expect(JSON.stringify(result.failures)).not.toContain('SYNTH-private');expect(JSON.stringify(result.failures)).not.toContain(message);expect(fetch).toHaveBeenCalledOnce();
});
it('does not falsely accept incomplete reservation pagination',async()=>{
 const {getCloudbedsInHouseGuestRoster}=await import('@/server/cloudbeds-inhouse-guest-roster'),{captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');
 const urls:URL[]=[];vi.stubGlobal('fetch',vi.fn(async(u:URL)=>{urls.push(new URL(u));return Response.json({success:true,data:[],hasMore:true,total:150});}));
 const result=await captureSupportingRefresh(()=>getCloudbedsInHouseGuestRoster([],'2026-11-03',0));expect(result.succeeded).toBe(false);expect(result.value.populationComplete).toBe(false);expect(urls).toHaveLength(1);expect([...urls[0].searchParams.keys()].sort()).toEqual(['includeAllRooms','includeGuestsDetails','pageNumber','pageSize','propertyID','status']);expect(urls[0].searchParams.get('status')).toBe('checked_in');
});

it('paginates 142 checked-in reservations through the existing shared request budget',async()=>{
 const {getCloudbedsInHouseGuestRoster}=await import('@/server/cloudbeds-inhouse-guest-roster');const guests=Array.from({length:142},(_,i)=>({guestID:'synthetic-'+i,reservationID:'synthetic-r-'+i,guestName:'Synthetic '+i,birthDate:'1990-01-01',status:'in_house'}));vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const n=Number(input.searchParams.get('pageNumber'));return Response.json({success:true,data:guests.slice((n-1)*100,n*100).map(g=>({reservationID:g.reservationID,status:'checked_in',numberOfGuests:1,guestList:[g]}))})}));const result=await getCloudbedsInHouseGuestRoster([],'2026-11-03',142);expect(result.guests).toHaveLength(142);expect(result.populationComplete).toBe(true);expect(fetch).toHaveBeenCalledTimes(2);
});
it('retains COALESCED attempt provenance for duplicate supporting callers without duplicate network attempts',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request'),{captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:429,headers:{'retry-after':'1'}})));
 const r=await settle(withCloudbedsRequestBudget(()=>Promise.all([captureSupportingRefresh(async()=>{try{await cloudbedsOperationalRequest('getGuest',{guestID:'synthetic'},true)}catch{}}),captureSupportingRefresh(async()=>{try{await cloudbedsOperationalRequest('getGuest',{guestID:'synthetic'},true)}catch{}})])));
 expect(fetch).toHaveBeenCalledTimes(3);expect((r as any).value[0].succeeded).toBe(false);expect((r as any).value[1].succeeded).toBe(false);expect((r as any).value[0].failures.map((x:any)=>x.attemptCount)).toEqual([1,2,3]);expect((r as any).value[1].failures.every((x:any)=>x.origin==='COALESCED')).toBe(true);
});
it('stops a queued request after a preceding HTTP-200 property-access rejection is classified',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:false,message:"None of the included property id's match the access_token user's property id"})));
 const r=await settle(withCloudbedsRequestBudget(()=>Promise.allSettled([cloudbedsOperationalRequest('getGuestsByFilter',{propertyIDs:'synthetic',status:'in_house'},true),cloudbedsOperationalRequest('getGuest',{guestID:'synthetic'},true)])));expect(fetch).toHaveBeenCalledOnce();expect((r as any).value.every((x:any)=>x.status==='rejected')).toBe(true);
});
it('reuses the existing credential cooldown rather than creating a second budget-specific cooldown',async()=>{
 const m=await import('@/server/cloudbeds-request');vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:429,headers:{'retry-after':'120'}})));await m.cloudbedsFetch(url('getGuest'),init()).catch(()=>{});vi.mocked(fetch).mockClear();const r=await settle(m.withCloudbedsRequestBudget(()=>m.cloudbedsFetch(url('getReservation'),{headers:{...init().headers,'X-PROPERTY-ID':'synthetic'}}),{runtimeMs:1000}));expect(fetch).not.toHaveBeenCalled();expect(r).toMatchObject({error:{reason:'DEADLINE_EXCEEDED'}});
});
it('shares a live producer budget with same-credential transport callers outside its async context',async()=>{
 const m=await import('@/server/cloudbeds-request');let started!:()=>void,finish!:()=>void;const began=new Promise<void>(r=>started=r),gate=new Promise<void>(r=>finish=r),times:number[]=[];
 vi.stubGlobal('fetch',vi.fn(async()=>{times.push(Date.now());started();return Response.json({success:true});}));const owner=m.withCloudbedsRequestBudget(async()=>{await m.cloudbedsFetch(url('getGuest'),init());await gate;});await began;const outside=m.cloudbedsFetch(url('getRooms'),{headers:{...init().headers,'X-PROPERTY-ID':'synthetic'}});await vi.advanceTimersByTimeAsync(250);await outside;finish();await owner;expect(times).toHaveLength(2);expect(times[1]-times[0]).toBeGreaterThanOrEqual(250);
});
