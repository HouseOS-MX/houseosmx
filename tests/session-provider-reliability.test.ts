import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const fixture=vi.hoisted(()=>({token:'synthetic-opaque-token'}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:fixture.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({id:'synthetic-owner',label:'Synthetic Owner',mode:'USER',permissions:['ALL'],properties:['8335835769864192']}),permissionDenied:()=>Response.json({error:'Denied'},{status:403})}));
import {GET as status} from '@/app/api/auth/status/route';
import {PUT} from '@/app/api/shared/[scope]/route';
let providerStatus:number;
beforeEach(()=>{
 for(const name of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(name,'');
 vi.stubEnv('SUPABASE_URL','https://session.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_only');providerStatus=200;
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
  if(!input.startsWith('https://session.synthetic.invalid/rest/v1/'))throw new Error('Non-synthetic request blocked');
  if(providerStatus)return providerStatus===200?Response.json([{expires_at:'2099-01-01T00:00:00Z',user:{id:'synthetic-owner',user_code:'01',display_name:'Synthetic Owner',role:'Owner',pin_salt:'synthetic',pin_hash:'synthetic',active:true,created_at:'2026-10-14T00:00:00Z'}}]):new Response('Private origin error',{status:providerStatus});
  return new Promise<Response>((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(new DOMException('Timeout','AbortError'))));
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe('real session-store provider boundary',()=>{
 it.each([503,520,521])('classifies origin HTTP %i as unavailable, preserves identity and recovers',async code=>{
  expect((await (await status()).json()).user.id).toBe('synthetic-owner');providerStatus=code;
  const response=await status(),body=await response.json();expect(response.status).toBe(503);expect(body).toMatchObject({code:'AUTH_PROVIDER_UNAVAILABLE',providerCode:'SUPABASE_ORIGIN_UNAVAILABLE'});expect(body.authenticated).not.toBe(true);expect(JSON.stringify(body)).not.toContain('Private origin error');
  providerStatus=200;expect((await (await status()).json()).user.id).toBe('synthetic-owner');
 });
 it.each([503,520,521])('denies a privileged server write before mutation when origin returns %i',async code=>{
  providerStatus=code;const response=await PUT(new Request('http://house.test/api/shared/tools',{method:'PUT',body:JSON.stringify({state:{people:[]},expectedRevision:0})}),{params:Promise.resolve({scope:'tools'})});
  expect(response.status).toBe(503);expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
 });
 it('reports a real request deadline as unavailable and leaves the cookie/session intact',async()=>{
  vi.useFakeTimers();providerStatus=0;const pending=status();const assertion=expect(pending).resolves.toBeInstanceOf(Response);await vi.advanceTimersByTimeAsync(8_000);await assertion;
  const response=await pending;expect(response.status).toBe(503);expect(await response.json()).toMatchObject({providerCode:'SUPABASE_TIMEOUT'});expect(response.headers.get('set-cookie')).toBeNull();
 });
});
