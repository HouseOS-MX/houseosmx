import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),reads:0,writes:0}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>{f.reads++;return structuredClone(f.docs.get(scope)??null)},saveSharedDocument:async(scope:string,state:any,revision:number)=>{f.writes++;if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false};const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);return{ok:true,document};}}));
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-03T18:00:00Z'));f.docs.clear();f.reads=0;f.writes=0;});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
const init={headers:{'x-api-key':'synthetic'}},url=(i=0)=>new URL('https://synthetic.invalid/getGuest?i='+i);
it('uses no per-request database polling and retains cooldown for a fresh module/backend owner',async()=>{
 let leaseModule=await import('@/server/shared-refresh-lease'),m=await import('@/server/cloudbeds-request');
 const lease=await leaseModule.tryAcquireSharedRefreshLease('live-active:synthetic:CLOUDBEDS',300_000);vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:429,headers:{'retry-after':'120'}})));
 const first=m.withCloudbedsRequestBudget(()=>m.cloudbedsFetch(url(),init),{runtimeMs:1000,rememberCooldown:until=>leaseModule.rememberSharedRefreshCooldown(lease,until)}).catch(e=>e);await vi.runAllTimersAsync();expect((await first).category).toBe('RATE_LIMITED');await leaseModule.releaseSharedRefreshLease(lease);
 expect(f.reads).toBe(3);expect(f.writes).toBe(3);const retained=f.docs.get(lease.scope).state.cooldownUntil;expect(Date.parse(retained)).toBeGreaterThan(Date.now());
 vi.resetModules();leaseModule=await import('@/server/shared-refresh-lease');m=await import('@/server/cloudbeds-request');const next=await leaseModule.tryAcquireSharedRefreshLease('live-active:synthetic:CLOUDBEDS',300_000);expect(next.acquired).toBe(true);expect(next.cooldownUntil).toBe(retained);
 vi.mocked(fetch).mockClear();const reads=f.reads,writes=f.writes;const second=m.withCloudbedsRequestBudget(()=>m.cloudbedsFetch(url(),init),{runtimeMs:1000,cooldownUntil:next.cooldownUntil}).catch(e=>e);await vi.runAllTimersAsync();expect((await second).reason).toBe('DEADLINE_EXCEEDED');expect(fetch).not.toHaveBeenCalled();expect(f.reads).toBe(reads);expect(f.writes).toBe(writes);
});
it('keeps normal successful request volume independent of database volume',async()=>{
 const l=await import('@/server/shared-refresh-lease'),m=await import('@/server/cloudbeds-request'),lease=await l.tryAcquireSharedRefreshLease('live-active:synthetic:CLOUDBEDS',300_000);vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true})));
 const r=m.withCloudbedsRequestBudget(()=>Promise.all(Array.from({length:40},(_,i)=>m.cloudbedsFetch(url(i),init))),{rememberCooldown:until=>l.rememberSharedRefreshCooldown(lease,until)});await vi.runAllTimersAsync();await r;await l.releaseSharedRefreshLease(lease);expect(fetch).toHaveBeenCalledTimes(40);expect(f.reads).toBe(2);expect(f.writes).toBe(2);
 if(process.env.COORDINATION_EVIDENCE_DIR)writeFileSync(join(process.env.COORDINATION_EVIDENCE_DIR,'ownership-database-evidence.json'),JSON.stringify({environment:'ISOLATED_SYNTHETIC_FIXTURE — NOT PRODUCTION LOAD',networkRequests:40,leaseDatabaseReads:f.reads,leaseDatabaseWrites:f.writes,additionalPerRequestDatabasePolling:0,cadenceAndSourcePersistenceExcluded:true},null,2));
});
it('does not overwrite a newer owner or completed canonical work when saving cooldown',async()=>{
 const l=await import('@/server/shared-refresh-lease'),lease=await l.tryAcquireSharedRefreshLease('live-active:synthetic:CLOUDBEDS',300_000);f.docs.set(lease.scope,{revision:20,state:{owner:'new-owner',expiresAt:new Date(Date.now()+300000).toISOString(),cooldownUntil:new Date(Date.now()+180000).toISOString()}});const before=structuredClone(f.docs.get(lease.scope));await expect(l.rememberSharedRefreshCooldown(lease,new Date(Date.now()+120000).toISOString())).rejects.toThrow('ownership');await l.releaseSharedRefreshLease(lease);expect(f.docs.get(lease.scope)).toEqual(before);
});
it('prevents simultaneous producers from creating independent request pools',async()=>{
 const l=await import('@/server/shared-refresh-lease');const leases=await Promise.all(Array.from({length:8},()=>l.tryAcquireSharedRefreshLease('live-active:synthetic:CLOUDBEDS',300_000)));expect(leases.filter(x=>x.acquired)).toHaveLength(1);
});
