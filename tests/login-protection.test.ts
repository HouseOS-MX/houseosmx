import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createHash,scryptSync} from 'node:crypto';
import {LOGIN_FAILURE,loginSource,UNKNOWN_LOGIN_SOURCE} from '@/server/login-protection';

let directory:string,events:ReturnType<typeof vi.spyOn>;
beforeEach(()=>{
 vi.resetModules();directory=mkdtempSync(join(tmpdir(),'houseos-login-limit-'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_REQUIRE_MANAGED_DB','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_DB_PATH',join(directory,'synthetic.sqlite'));events=vi.spyOn(console,'info').mockImplementation(()=>{});
});
afterEach(()=>{const globalDb=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};globalDb.__houseOsDb?.close();delete globalDb.__houseOsDb;vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();rmSync(directory,{recursive:true,force:true});});
const source=(i=1)=>createHash('sha256').update('synthetic-source-'+i).digest('hex');
async function fixture(){const store=await import('@/server/house-store');const owner=await store.createUser('Synthetic Owner','Owner','2468','01'),staff=await store.createUser('Synthetic Reception','Reception','1357','02');return{store,owner,staff};}
const database=()=>new DatabaseSync(join(directory,'synthetic.sqlite'));
describe('durable local login protection and HTTP boundary',()=>{
 it('bounds distributed guesses, survives database reopen, recovers after the real deadline and preserves valid sessions',async()=>{
  const {store,owner}=await fixture(),session=await store.createSession(owner.id);
  for(let i=0;i<5;i++)expect(await store.authenticateUser('01','0000',source(i))).toBeNull();
  expect(await store.authenticateUser('01','2468',source(99))).toBeNull();expect((await store.sessionUser(session.token))?.id).toBe(owner.id);
  const globalDb=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};globalDb.__houseOsDb?.close();delete globalDb.__houseOsDb;
  expect(await store.authenticateUser('01','2468',source(100))).toBeNull();
  const db=database();const lock=db.prepare("SELECT locked_until FROM login_limits WHERE bucket='a:01'").get() as {locked_until:number};expect(lock.locked_until).toBeGreaterThan(Date.now());
  db.prepare("UPDATE login_limits SET locked_until=? WHERE bucket='a:01'").run(Date.now()-1);db.close();
  expect((await store.authenticateUser('01','2468',source(101)))?.id).toBe(owner.id);
 });
 it('does not erase earlier failures on success; other employees on the same network can log in',async()=>{
  const {store,staff}=await fixture();
  for(let i=0;i<4;i++)expect(await store.authenticateUser('01','0000',source())).toBeNull();
  expect(await store.authenticateUser('01','2468',source())).not.toBeNull();
  expect(await store.authenticateUser('01','0000',source())).toBeNull();expect(await store.authenticateUser('01','2468',source())).toBeNull();
  expect((await store.authenticateUser('02','1357',source()))?.id).toBe(staff.id);
 });
 it('traffic limit charges successful requests; source recovery does not reset account failures',async()=>{
  const {store}=await fixture();
  for(let i=0;i<100;i++)expect(await store.authenticateUser('01','2468',source())).not.toBeNull();
  expect(await store.authenticateUser('02','1357',source())).toBeNull();
  expect(await store.authenticateUser('02','1357',source(2))).not.toBeNull();
  const db=database();db.prepare("UPDATE login_limits SET window_start=? WHERE bucket=?").run(Date.now()-60_001,'t:'+source());db.close();
  expect(await store.authenticateUser('02','1357',source())).not.toBeNull();
 },20_000);
 it('uniformly denies unknown/inactive/wrong/locked/malformed credentials without leaking secrets in security events',async()=>{
  const {store,staff}=await fixture();await store.updateUserProfile(staff.id,{active:false});
  const {POST}=await import('@/app/api/auth/login/route');
  for(const input of [{userCode:'98',pin:'0000'},{userCode:'02',pin:'1357'},{userCode:'01',pin:'0000'},{userCode:1,pin:['2468']},null]){
   const response=await POST(new Request('http://local/api/auth/login',{method:'POST',body:JSON.stringify(input)}));expect(response.status).toBe(401);expect(await response.json()).toEqual({error:LOGIN_FAILURE});expect(response.headers.has('set-cookie')).toBe(false);
  }
  const logged=events.mock.calls.map(args=>JSON.parse(String(args[0])));expect(logged.length).toBeGreaterThan(0);
  for(const event of logged){expect(Object.keys(event).sort()).toEqual(['account','event','outcome','requestId','source']);expect(event.source).toMatch(/^[a-f0-9]{64}$/);}
  const serialized=JSON.stringify(logged);for(const secret of ['pin_hash','pin_salt','houseos_session'])expect(serialized).not.toContain(secret);
 });
 it('keeps normal HTTP login, refresh and another authorized role working',async()=>{
  const {store,owner,staff}=await fixture(),{POST}=await import('@/app/api/auth/login/route');
  for(const [code,pin,user] of [['01','2468',owner],['02','1357',staff]] as const){
   const response=await POST(new Request('http://local/api/auth/login',{method:'POST',body:JSON.stringify({userCode:code,pin})}));expect(response.status).toBe(200);expect((await response.json()).user.id).toBe(user.id);
   const token=decodeURIComponent(response.headers.get('set-cookie')!.match(/houseos_session=([^;]+)/)![1]);expect((await store.sessionUser(token))?.id).toBe(user.id);
  }
 });
 it('local limiter storage failure denies new login without affecting an existing valid session',async()=>{
  const {store,owner}=await fixture(),session=await store.createSession(owner.id),db=database();db.exec('DROP TABLE login_limits');db.close();
  const {POST}=await import('@/app/api/auth/login/route');const response=await POST(new Request('http://local/api/auth/login',{method:'POST',body:'{"userCode":"01","pin":"2468"}'}));expect(response.status).toBe(503);expect(response.headers.has('set-cookie')).toBe(false);expect((await store.sessionUser(session.token))?.id).toBe(owner.id);
 });
});

describe('managed limiter must succeed before credentials and session issuance',()=>{
 it.each([503,520,521,404,'malformed','network','finalize'])('fails closed for %s storage failure, never falling back to SQLite',async failure=>{
  vi.stubEnv('SUPABASE_URL','https://managed.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');let credentialsRead=0,sessionWrites=0;
  vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{
   if(!url.startsWith('https://managed.synthetic.invalid/'))throw Error('No real network');
   if(url.includes('rpc/houseos_login_attempt')){
    if(failure==='network')throw new TypeError('Synthetic offline');
    const input=JSON.parse(String(init.body));if(failure==='finalize'&&input.p_success===null)return Response.json({allowed:true});
    if(failure==='malformed')return Response.json({ok:true});return Response.json({message:'Synthetic storage failure'},{status:failure==='finalize'?503:failure as number});
   }
   if(url.includes('houseos_users')){credentialsRead++;return Response.json([{id:'synthetic',user_code:'01',active:true,pin_salt:'synthetic',pin_hash:scryptSync('2468','synthetic',32).toString('hex')}]);}
   sessionWrites++;throw Error('Session must not be issued');
  }));
  const {POST}=await import('@/app/api/auth/login/route');const response=await POST(new Request('http://local/api/auth/login',{method:'POST',body:JSON.stringify({userCode:'01',pin:'2468'})}));
  expect(response.status).toBe(503);expect((await response.json()).code).toBe('AUTH_PROVIDER_UNAVAILABLE');expect(response.headers.has('set-cookie')).toBe(false);expect(sessionWrites).toBe(0);expect(credentialsRead).toBe(failure==='finalize'?1:0);
 });
 it('denied admission never checks the credential and returns the same generic 401',async()=>{
  vi.stubEnv('SUPABASE_URL','https://managed.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');const fetch=vi.fn(async()=>Response.json({allowed:false}));vi.stubGlobal('fetch',fetch);
  const {POST}=await import('@/app/api/auth/login/route');const response=await POST(new Request('http://local/api/auth/login',{method:'POST',body:'{"userCode":"01","pin":"2468"}'}));expect(response.status).toBe(401);expect(await response.json()).toEqual({error:LOGIN_FAILURE});expect(fetch).toHaveBeenCalledTimes(1);
 });
 it('timeout never retries an ambiguously committed admission or checks credentials',async()=>{
  vi.useFakeTimers();vi.stubEnv('SUPABASE_URL','https://managed.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
  const fetch=vi.fn((_url:string,init:RequestInit)=>new Promise<Response>((_resolve,reject)=>init.signal!.addEventListener('abort',()=>reject(new DOMException('Synthetic timeout','AbortError')))));vi.stubGlobal('fetch',fetch);
  try{const {POST}=await import('@/app/api/auth/login/route');const pending=POST(new Request('http://local/api/auth/login',{method:'POST',body:'{"userCode":"01","pin":"2468"}'}));await vi.advanceTimersByTimeAsync(8001);const response=await pending;expect(response.status).toBe(503);expect(fetch).toHaveBeenCalledTimes(1);expect(response.headers.has('set-cookie')).toBe(false);}finally{vi.useRealTimers();}
 });
});

describe('trusted traffic identity',()=>{
 it('ignores spoofable headers and missing platform identity',()=>{expect(loginSource(new Headers({'x-forwarded-for':'1.2.3.4'}))).toBe(UNKNOWN_LOGIN_SOURCE);vi.stubEnv('VERCEL','1');expect(loginSource(new Headers({'x-forwarded-for':'1.2.3.4'}))).toBe(UNKNOWN_LOGIN_SOURCE);expect(loginSource(new Headers({'x-vercel-forwarded-for':'1.2.3.4,5.6.7.8'}))).toBe(UNKNOWN_LOGIN_SOURCE);});
 it('canonicalizes address spellings, mapped IPv4 and IPv6 /64',()=>{vi.stubEnv('VERCEL','1');const key=(ip:string)=>loginSource(new Headers({'x-vercel-forwarded-for':ip}));expect(key('::ffff:192.0.2.1')).toBe(key('192.0.2.1'));expect(key('2001:db8::1')).toBe(key('2001:0db8:0000:0::abcd'));expect(key('2001:db8:0:1::1')).not.toBe(key('2001:db8::1'));});
});
