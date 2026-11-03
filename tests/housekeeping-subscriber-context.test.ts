import {AsyncLocalStorage} from 'node:async_hooks';
import {beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({context:null as import('node:async_hooks').AsyncLocalStorage<{token:string}>|null,listeners:[] as any[],managerAllowed:true}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:f.context!.getStore()?.token})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async(token:string)=>token?{id:token,role:token==='cleaner'?'Cleaning':'General Manager',displayName:'Synthetic '+token}:null}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async(user:any)=>({id:user.id,permissions:user.id==='manager'&&!f.managerAllowed?[]:['HOUSEKEEPING_VIEW'],properties:['8335835769864192']}),permissionDenied:()=>new Response(null,{status:403})}));
vi.mock('@/server/housekeeping-changes',()=>({watchHousekeeping:(_date:string,listener:any)=>{f.listeners.push(listener);return()=>{}}}));
import {GET} from '@/app/api/housekeeping/changes/route';
beforeEach(()=>{f.context=new AsyncLocalStorage();f.listeners=[];f.managerAllowed=true});
it('reauthorizes each subscriber in its own request context when the shared observer belongs to another account',async()=>{
 const cleanerAbort=new AbortController(),managerAbort=new AbortController();
 const cleaner=await f.context!.run({token:'cleaner'},()=>GET(new Request('https://synthetic.invalid/api/housekeeping/changes?date=2026-11-03',{signal:cleanerAbort.signal})));
 const manager=await f.context!.run({token:'manager'},()=>GET(new Request('https://synthetic.invalid/api/housekeeping/changes?date=2026-11-03',{signal:managerAbort.signal})));
 const reader=manager.body!.getReader();
 f.context!.run({token:'cleaner'},()=>f.listeners[1].change({scope:'housekeeping-2026-11-03',fromRevision:7,revision:8,keys:['synthetic-unit']}));
 const first=new TextDecoder().decode((await reader.read()).value);expect(first).toContain('event: revision');expect(first).not.toContain('restricted');
 f.managerAllowed=false;f.context!.run({token:'cleaner'},()=>f.listeners[1].change({scope:'housekeeping-2026-11-03',fromRevision:8,revision:9,keys:['hidden-unit']}));
 const revoked=new TextDecoder().decode((await reader.read()).value);expect(revoked).toContain('event: restricted');expect(revoked).not.toContain('hidden-unit');cleanerAbort.abort();managerAbort.abort();await cleaner.body?.cancel();
});
