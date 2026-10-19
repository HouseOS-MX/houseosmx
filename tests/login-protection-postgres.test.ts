import {beforeAll,describe,expect,it,vi} from 'vitest';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID,createHash,scryptSync} from 'node:crypto';

// Explicit loopback-only disposable PostgreSQL 17; no inherited connection/secret accepted.
const enabled=Boolean(process.env.LOGIN_TEST_PG_BIN),database='login_contract_'+Date.now();
function sql(text:string,admin=false):Promise<string>{
 if(!enabled)throw Error('Disposable local PostgreSQL opt-in required');
 const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('PG')||key==='DATABASE_URL')delete env[key];
 return new Promise((resolve,reject)=>{
  const child=spawn(join(process.env.LOGIN_TEST_PG_BIN!,'psql.exe'),['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55483','-U','postgres','-d',admin?'postgres':database],{windowsHide:true,env});
  let output='',error='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>error+=chunk);child.on('error',reject);child.on('close',code=>code?reject(Error(error)):resolve(output.trim()));child.stdin.end(text);
 });
}
const source=(i=0)=>createHash('sha256').update('isolated-ip-'+i).digest('hex');
async function attempt(code:string,ip=0,success:boolean|null=null,id:string=randomUUID()){
 const value=JSON.parse(await sql(`set role service_role;select public.houseos_login_attempt('${code}','${source(ip)}','${id}',${success===null?'null':success});`));return{...value,id} as {allowed:boolean;id:string};
}
const reset=()=>sql('truncate public.houseos_login_limits;');
describe.skipIf(!enabled)('real PostgreSQL atomic login admission',()=>{
 beforeAll(async()=>{
  expect(await sql('show server_version;',true)).toMatch(/^17\./);
  await sql('create database '+database+';',true);
  await sql("do $$begin if not exists(select 1 from pg_roles where rolname='anon')then create role anon;end if;if not exists(select 1 from pg_roles where rolname='authenticated')then create role authenticated;end if;if not exists(select 1 from pg_roles where rolname='service_role')then create role service_role nologin bypassrls;end if;end$$;grant usage on schema public to anon,authenticated,service_role;");
  await sql(readFileSync('database/migrations/20261019041332_login_attempt_limits.sql','utf8'));
 });
 it('admits exactly five concurrent guesses across independent connections and different sources',async()=>{
  await reset();const results=await Promise.all(Array.from({length:30},(_,i)=>attempt('01',i)));expect(results.filter(x=>x.allowed)).toHaveLength(5);
  await Promise.all(results.filter(x=>x.allowed).map(x=>attempt('01',0,false,x.id)));
  expect((await attempt('01',99)).allowed).toBe(false);
  const row=JSON.parse(await sql("select json_build_object('attempts',attempts,'pending',(select count(*) from jsonb_object_keys(reservations))) from houseos_login_limits where bucket='a:01';"));
  expect(row).toEqual({attempts:5,pending:0});
 });
 it('one success refunds only itself, cannot erase overlapping failures, and cannot finalize twice',async()=>{
  await reset();const pending=await Promise.all(Array.from({length:5},(_,i)=>attempt('02',i)));expect(pending.every(x=>x.allowed)).toBe(true);
  expect((await attempt('02',0,true,pending[0].id)).allowed).toBe(true);
  expect((await attempt('02',0,true,pending[0].id)).allowed).toBe(false);
  const replacement=await attempt('02',77);expect(replacement.allowed).toBe(true);expect((await attempt('02',78)).allowed).toBe(false);
  await Promise.all([...pending.slice(1),replacement].map(x=>attempt('02',0,false,x.id)));
  expect(await sql("select attempts from houseos_login_limits where bucket='a:02';")).toBe('5');
 });
 it('lock does not extend on rejected requests, expires independently of the observation window and then permits recovery',async()=>{
  await reset();for(let i=0;i<5;i++){const p=await attempt('03',i);await attempt('03',i,false,p.id);}
  const deadline=await sql("select locked_until from houseos_login_limits where bucket='a:03';");await attempt('03',66);
  expect(await sql("select locked_until from houseos_login_limits where bucket='a:03';")).toBe(deadline);
  await sql("update houseos_login_limits set window_started_at=clock_timestamp()-interval '16 minutes' where bucket='a:03';");expect((await attempt('03',67)).allowed).toBe(false);
  await sql("update houseos_login_limits set locked_until=clock_timestamp()-interval '1 microsecond' where bucket='a:03';");expect((await attempt('03',68)).allowed).toBe(true);
 });
 it('permits 37 shared-network employee logins; isolates a locked account and atomically caps traffic at 100',async()=>{
  await reset();for(let i=1;i<=37;i++){const code=String(i).padStart(2,'0'),p=await attempt(code,1);expect(p.allowed).toBe(true);expect((await attempt(code,1,true,p.id)).allowed).toBe(true);}
  for(let i=0;i<5;i++){const p=await attempt('01',1);await attempt('01',1,false,p.id);}expect((await attempt('01',1)).allowed).toBe(false);expect((await attempt('02',1)).allowed).toBe(true);
  await reset();let allowed=0;for(let batch=0;batch<5;batch++){const results=await Promise.all(Array.from({length:26},(_,i)=>attempt(String((batch*26+i)%99+1).padStart(2,'0'),4)));allowed+=results.filter(x=>x.allowed).length;}expect(allowed).toBe(100);
  expect((await attempt('99',5)).allowed).toBe(true);
  await sql("update houseos_login_limits set window_started_at=clock_timestamp()-interval '1 minute' where bucket='t:"+source(4)+"';");expect((await attempt('98',4)).allowed).toBe(true);
 },20_000);
 it('unfinished requests consume budget, unknown accounts obey same policy, stale finalization cannot grant access',async()=>{
  await reset();for(let i=0;i<5;i++)expect((await attempt('invalid',i)).allowed).toBe(true);expect((await attempt('invalid',44)).allowed).toBe(false);
  const p=await attempt('45',1);await sql("update houseos_login_limits set reservations=jsonb_build_object('"+p.id+"',clock_timestamp()-interval '15 minutes') where bucket='a:45';");expect((await attempt('45',1,true,p.id)).allowed).toBe(false);
 });
 it('denies public/anon/authenticated RPC and all direct table access, including service-role reset attempts',async()=>{
  for(const role of ['anon','authenticated'])await expect(sql(`set role ${role};select houseos_login_attempt('01','${source()}','${randomUUID()}',null);`)).rejects.toThrow(/permission denied/);
  for(const role of ['anon','authenticated','service_role'])for(const command of ['select * from','delete from'])await expect(sql(`set role ${role};${command} public.houseos_login_limits;`)).rejects.toThrow(/permission denied/);
  expect(await sql("select relrowsecurity from pg_class where oid='public.houseos_login_limits'::regclass;")).toBe('t');
  await expect(sql(`set role service_role;select houseos_login_attempt('00','${source()}','${randomUUID()}',null);`)).rejects.toThrow(/Invalid login protection/);
 });
 it('retains only bounded pending state and prunes expired traffic without changing account history',async()=>{
  await reset();const p=await attempt('09');await attempt('09',0,false,p.id);
  await sql("insert into houseos_login_limits values('t:"+source(1000)+"',now()-interval '2 days',100,null,'{}',now()-interval '2 days');");await attempt('10');
  expect(await sql("select count(*) from houseos_login_limits where bucket='t:"+source(1000)+"';")).toBe('0');expect(await sql("select attempts from houseos_login_limits where bucket='a:09';")).toBe('1');
 });
 it('actual managed authentication consumes the SQL budget before any PIN check; independent server calls recover correctly',async()=>{
  await reset();vi.resetModules();vi.stubEnv('SUPABASE_URL','https://managed.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
  const log=vi.spyOn(console,'info').mockImplementation(()=>{});let credentialReads=0;
  const row={id:randomUUID(),user_code:'01',display_name:'Synthetic Owner',role:'Owner',active:true,created_at:new Date().toISOString(),pin_salt:'synthetic',pin_hash:scryptSync('2468','synthetic',32).toString('hex')};
  vi.stubGlobal('fetch',async(url:string,init:RequestInit={})=>{
   if(!url.startsWith('https://managed.synthetic.invalid/'))throw Error('No real network');
   if(url.includes('rpc/houseos_login_attempt')){
    const p=JSON.parse(String(init.body));if(!/^(\d{2}|invalid)$/.test(p.p_user_code)||!/^\w{8}-\w{4}-\w{4}-\w{4}-\w{12}$/.test(p.p_attempt_id)||!(/^[a-f0-9]{64}$/).test(p.p_source_key))throw Error('Invalid synthetic SQL input');
    return Response.json(JSON.parse(await sql(`set role service_role;select houseos_login_attempt('${p.p_user_code}','${p.p_source_key}','${p.p_attempt_id}',${p.p_success===null?'null':Boolean(p.p_success)});`)));
   }
   if(url.includes('houseos_users')){credentialReads++;return Response.json([row]);}throw Error('Unexpected request');
  });
  try{
   const store=await import('@/server/house-store');expect((await store.authenticateUser('01','2468',source()))?.id).toBe(row.id);credentialReads=0;
   const results=await Promise.all(Array.from({length:20},(_,i)=>store.authenticateUser('01','0000',source(i))));expect(results.every(x=>x===null)).toBe(true);expect(credentialReads).toBe(5);
   expect(await store.authenticateUser('01','2468',source(50))).toBeNull();expect(credentialReads).toBe(5);
   await sql("update houseos_login_limits set locked_until=clock_timestamp()-interval '1 microsecond' where bucket='a:01';");expect((await store.authenticateUser('01','2468',source(51)))?.id).toBe(row.id);
  }finally{log.mockRestore();vi.unstubAllGlobals();vi.unstubAllEnvs();}
 });
});
