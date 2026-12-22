import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const input=vi.hoisted(()=>({token:'private-synthetic-token'}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>input.token?{value:input.token}:undefined})}));
import {GET} from '@/app/api/auth/status/route';
import {sessionUser} from '@/server/house-store';
import {createSessionToken} from '@/server/session-token';
import {measureActionPhase,recordAuthProviderAttempt,withAuthReadTiming} from '@/server/action-timing';

const privateValue='PRIVATE_IDENTITY_CONTACT_TOKEN',upstream='ab5792b0-443e-4b02-9051-51698f8f9100';
let session:Record<string,unknown>|null,assignment:Record<string,unknown>,failure:'headers'|'body'|'network'|'origin'|'permissions'|null;
const summaries=()=>vi.mocked(console.info).mock.calls.flatMap(([text])=>{try{const value=JSON.parse(String(text));return value.event==='auth_read_timing'?[value]:[]}catch{return[]}});
beforeEach(()=>{
 for(const key of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(key,'');
 vi.stubEnv('SUPABASE_URL','https://auth.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_'+privateValue);
 input.token='private-synthetic-token';failure=null;assignment={permissions:[],properties:[]};
 session={expires_at:'2099-01-01T00:00:00Z',user:{id:privateValue,user_code:'01',display_name:privateValue,role:'Reception',pin_hash:'private-credential',pin_salt:privateValue,active:true,created_at:'2026-01-01'}};
 vi.spyOn(console,'info').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(raw:string,init:RequestInit={})=>{
  const url=new URL(raw);if(url.origin!=='https://auth.synthetic.invalid')throw Error('Non-fixture network blocked');
  const resource=url.pathname.split('/').at(-1);
  const untilAbort=()=>new Promise<Response>((_,reject)=>init.signal?.addEventListener('abort',()=>reject(new DOMException(privateValue,'AbortError'))));
  if(resource==='houseos_sessions'){
   if(init.method==='DELETE')return new Response(null,{status:204});
   if(failure==='headers')return untilAbort();
   if(failure==='network')throw new TypeError(privateValue);
   if(failure==='origin')return new Response(privateValue,{status:521});
   if(failure==='body')return {status:200,ok:true,headers:new Headers({'sb-request-id':upstream}),text:()=>untilAbort()} as unknown as Response;
   return Response.json(session?[session]:[],{headers:{'sb-request-id':upstream}});
  }
  if(resource==='houseos_shared_documents'){
   if(failure==='permissions')return new Response(privateValue,{status:503});
   if(url.searchParams.get('scope')==='eq.tools')return Response.json([{scope:'tools',revision:1,field0:[],updated_at:'2026-01-01',updated_by:privateValue}]);
   return Response.json([{scope:'access',revision:1,state_json:{assignments:{[privateValue]:assignment}},updated_at:'2026-01-01',updated_by:privateValue}]);
  }
  if(resource==='houseos_users')return Response.json([{id:privateValue}]);
  throw Error('Unexpected fixture resource');
 }));
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs()});

describe('request-local authentication diagnostics',()=>{
 it.each(['Reception','Bar'])('%s keeps current resolved permissions and response contract; logs no identity, query or credential',async role=>{
  (session!.user as Record<string,unknown>).role=role;
  const calls=role==='Reception'?3:2;
  const response=await GET(),body=await response.json();expect(response.status).toBe(200);expect(body).toMatchObject({authenticated:true,user:{id:privateValue},profile:{permissions:[],properties:[]},needsBootstrap:false});
  expect(response.headers.get('cache-control')).toBe('no-store');expect(response.headers.get('server-timing')).toBeNull();
  const log=summaries()[0];expect(log).toMatchObject({status:200,phases:{session:{calls:1,failures:0},authorization:{calls:1,failures:0},auth_provider_headers:{calls},auth_provider_body:{calls}},attempts:[{resource:'houseos_sessions',status:200,upstreamRequestId:upstream},...Array(calls-1).fill({resource:'houseos_shared_documents',status:200})]});
  expect(JSON.stringify(summaries())).not.toMatch(/PRIVATE_|sb_secret|private-|token_hash|query|https|user_code|display_name|pin_hash|permissions/);
  expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);
 });
 it.each(['headers','body'] as const)('identifies a timeout during %s without retry, logout or access',async phase=>{
  vi.useFakeTimers();failure=phase;const pending=GET();await vi.advanceTimersByTimeAsync(8000);const response=await pending;
  expect(response.status).toBe(503);expect(await response.json()).toMatchObject({code:'AUTH_PROVIDER_UNAVAILABLE',providerCode:'SUPABASE_TIMEOUT'});expect(response.headers.get('set-cookie')).toBeNull();
  const log=summaries()[0];expect(log.phases[phase==='headers'?'auth_provider_headers':'auth_provider_body']).toMatchObject({calls:1,failures:1});expect(log.phases.authorization).toBeUndefined();expect(log.attempts[0].status).toBe(phase==='headers'?null:200);expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
  failure=null;expect((await GET()).status).toBe(200);
 });
 it.each(['origin','network','permissions'] as const)('preserves %s failure classification and recovery',async mode=>{
  failure=mode;const response=await GET();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({providerCode:mode==='network'?'SUPABASE_NETWORK_FAILURE':'SUPABASE_ORIGIN_UNAVAILABLE'});
  expect(summaries()[0].phases[mode==='permissions'?'authorization':'session'].failures).toBe(1);failure=null;expect((await GET()).status).toBe(200);
 });
 it('does not retain authorization or revoked/inactive sessions between requests',async()=>{
  expect((await (await GET()).json()).profile.permissions).toEqual([]);assignment={permissions:['OPERATIONS_VIEW'],properties:['8335835769864192']};
  expect((await (await GET()).json()).profile.permissions).toContain('OPERATIONS_VIEW');
  (session!.user as Record<string,unknown>).active=false;expect((await (await GET()).json()).authenticated).toBe(false);
  session=null;expect((await (await GET()).json()).authenticated).toBe(false);
 });
 it('preserves expiry cleanup and credential-change invalidation',async()=>{
  input.token=createSessionToken(privateValue,'old-credential');expect((await (await GET()).json()).authenticated).toBe(false);
  input.token='private-synthetic-token';session!.expires_at='2000-01-01T00:00:00Z';expect((await (await GET()).json()).authenticated).toBe(false);
  expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='DELETE')).toHaveLength(1);
 });
 it('identifies missing-token bootstrap separately without session or permission reads',async()=>{
  input.token='';const body=await (await GET()).json();expect(body).toMatchObject({authenticated:false,user:null,profile:null,needsBootstrap:false});
  expect(summaries()[0].phases.auth_bootstrap.calls).toBe(1);expect(summaries()[0].phases.authorization).toBeUndefined();expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
 });
 it('separates concurrent request summaries and records coalesced waiting without a second session query',async()=>{
  let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve}),original=vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async(...args)=>{if(String(args[0]).includes('houseos_sessions'))await gate;return original(...args)});
  const first=GET(),second=GET();await vi.waitFor(()=>expect(fetch).toHaveBeenCalledTimes(1));release();await Promise.all([first,second]);
  expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('houseos_sessions'))).toHaveLength(1);
  expect(summaries()).toHaveLength(2);expect(summaries().filter(log=>log.phases.session_shared_wait)).toHaveLength(1);
  expect(summaries().flatMap(log=>log.attempts).filter(attempt=>attempt.resource==='houseos_sessions')).toHaveLength(1);
 });
 it('emits no auth telemetry outside the status request context',async()=>{await sessionUser(input.token);expect(summaries()).toHaveLength(0)});
 it('bounds attempts, rejects unsafe metadata and never logs unknown phase names',async()=>{
  await withAuthReadTiming(async()=>{
   await measureActionPhase(privateValue,async()=>{});
   recordAuthProviderAttempt({requestId:privateValue,resource:'houseos_sessions',method:'GET',status:200});
   recordAuthProviderAttempt({requestId:upstream,resource:'houseos_sessions?token_hash='+privateValue,method:'GET',status:200});
   for(let i=0;i<20;i++)recordAuthProviderAttempt({requestId:upstream,resource:'houseos_sessions',method:'GET',status:200,upstreamRequestId:privateValue});
   return Response.json({ok:true});
  });
  expect(summaries()[0].attempts).toHaveLength(8);expect(JSON.stringify(summaries())).not.toContain(privateValue);
 });
 it('clock/logger failures cannot repeat a read, change a response or replace an original error',async()=>{
  vi.spyOn(performance,'now').mockImplementation(()=>{throw Error(privateValue)});vi.mocked(console.info).mockImplementation(()=>{throw Error(privateValue)});
  expect((await GET()).status).toBe(200);expect(fetch).toHaveBeenCalledTimes(3);
  const original=Error(privateValue);await expect(withAuthReadTiming(async()=>{throw original})).rejects.toBe(original);
 });
});
