// Opt-in, synthetic-only PostgreSQL acceptance. Never reads application env or credentials.
// node scripts/test-hardening-postgres.cjs <path-to-isolated-pg-test-driver>
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const {Client}=require(path.resolve(process.argv[2]));
const config={host:'127.0.0.1',port:55439,user:'hardening_local',database:'hardening_test',connectionTimeoutMillis:5000};
const evidence={boundary:'new disposable loopback PostgreSQL 17, synthetic records only',checks:[]};
const check=(name,value)=>{assert(value,name);evidence.checks.push({name,status:'PASS'});};
const open=async name=>{const c=new Client({...config,application_name:name});await c.connect();await c.query("set statement_timeout='10s'");return c;};
const main=async()=>{
 const c=await open('hardening_main'),a=await open('hardening_a'),b=await open('hardening_b');
 try{
  assert.equal((await c.query("select count(*)::int n from pg_tables where schemaname='public'")).rows[0].n,0,'Refuse any pre-existing application tables');
  for(const role of ['anon','authenticated','service_role'])if(!(await c.query('select 1 from pg_roles where rolname=$1',[role])).rowCount)await c.query('create role '+role);
  for(const file of ['0002_runtime_infrastructure.sql','0004_user_codes.sql'])await c.query(fs.readFileSync(path.join(__dirname,'../database/migrations',file),'utf8'));
  // A synthetic insert delay makes the old missing-row race deterministic without changing its function.
  await c.query("create function public.synthetic_insert_delay() returns trigger language plpgsql as $$ begin perform pg_sleep(0.25);return new;end;$$; create trigger synthetic_insert_delay before insert on public.houseos_shared_documents for each row execute function public.synthetic_insert_delay();");
  const save=(client,scope,n)=>client.query('select public.houseos_save_shared_document($1,$2::jsonb,0,$3) result',[scope,JSON.stringify({n}),'SYNTHETIC HARDENING']);
  const old=await Promise.all([save(a,'synthetic:legacy-race',1),save(b,'synthetic:legacy-race',2)]);
  evidence.legacyFirstCreation={accepted:old.filter(x=>x.rows[0].result.ok).length,revision:(await c.query("select revision from public.houseos_shared_documents where scope='synthetic:legacy-race'")).rows[0].revision};
  check('Reproduced legacy missing-row lost-update defect',evidence.legacyFirstCreation.accepted===2&&evidence.legacyFirstCreation.revision==='1');
  for(const file of ['0020_hardening_session_integrity.sql','0021_hardening_legacy_document_creation.sql'])await c.query(fs.readFileSync(path.join(__dirname,'../database/migrations',file),'utf8'));
  const repaired=await Promise.all([save(a,'synthetic:fixed-race',1),save(b,'synthetic:fixed-race',2)]);
  check('Concurrent first creation accepts one writer and returns one conflict',repaired.filter(x=>x.rows[0].result.ok).length===1&&repaired.filter(x=>!x.rows[0].result.ok).length===1);
  check('Conflict exposes the winning revision and state',repaired.find(x=>!x.rows[0].result.ok).rows[0].result.current.revision===1);
  await c.query(fs.readFileSync(path.join(__dirname,'../database/migrations/0021_hardening_legacy_document_creation.sql'),'utf8'));
  check('CAS migration is idempotent',true);
  const id=randomUUID(),hash='a'.repeat(64),nextHash='b'.repeat(64);
  await c.query('insert into public.houseos_users(id,user_code,display_name,role,pin_salt,pin_hash) values($1,$2,$3,$4,$5,$6)',[id,'91','SYNTHETIC SQL Owner','Owner','synthetic-salt',hash]);
  const sessionArgs=(pinHash=hash)=>[id,pinHash,randomUUID(),createHash('sha256').update(randomUUID()).digest('hex'),new Date(Date.now()+3600000).toISOString()];
  const create=(client,args=sessionArgs())=>client.query('select public.houseos_create_verified_session_v2($1,$2,$3,$4,$5) result',args);
  const count=async()=>Number((await c.query('select count(*) n from public.houseos_sessions where user_id=$1',[id])).rows[0].n);
  await c.query('set role authenticated');let denied=false;try{await create(c)}catch(e){denied=e.code==='42501'}finally{await c.query('reset role')};check('Authenticated role cannot call service-only session RPC',denied);
  const args=sessionArgs();check('Matching credential creates one durable session',(await create(c,args)).rows[0].result.ok&&await count()===1);
  let duplicateDenied=false;try{await create(c,args)}catch(e){duplicateDenied=e.code==='23505'};check('Exact session replay creates no duplicate',duplicateDenied&&await count()===1);
  await c.query('begin');await c.query('update public.houseos_users set pin_hash=$1 where id=$2',[nextHash,id]);check('PIN reset deletes sessions in the same transaction',await count()===0);await c.query('rollback');check('Failed transaction restores credential and original session',await count()===1);
  await c.query('update public.houseos_users set pin_hash=$1 where id=$2',[nextHash,id]);check('Committed reset invalidates prior session',await count()===0);check('Old verified credential cannot create a new session',!(await create(c)).rows[0].result.ok);check('New credential authenticates',(await create(c,sessionArgs(nextHash))).rows[0].result.ok);
  await c.query('update public.houseos_users set active=false where id=$1',[id]);await c.query('update public.houseos_users set active=true where id=$1',[id]);check('Suspension/reactivation does not resurrect sessions',await count()===0);
  await create(c,sessionArgs(nextHash));await c.query("update public.houseos_users set role='Reception' where id=$1",[id]);check('Role change invalidates old sessions',await count()===0);
  // User-row locking orders reset and verified-session creation, in both directions.
  await a.query('begin');await create(a,sessionArgs(nextHash));let pending=b.query('update public.houseos_users set pin_hash=$1 where id=$2',[hash,id]);
  await waitForLock(c,'hardening_b');await a.query('commit');await pending;check('Session created before concurrent reset is invalidated',await count()===0);
  await a.query('begin');await a.query('update public.houseos_users set pin_hash=$1 where id=$2',[nextHash,id]);pending=create(b,sessionArgs(hash));await waitForLock(c,'hardening_b');await a.query('commit');check('Session creation after concurrent reset rejects old PIN proof',!(await pending).rows[0].result.ok&&await count()===0);
  const before=(await c.query("select pg_get_functiondef('public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure) definition")).rows[0].definition;
  await c.query('begin');await c.query("create or replace function public.houseos_save_shared_document(p_scope text,p_state jsonb,p_expected_revision bigint,p_updated_by text) returns jsonb language plpgsql as $$ begin return jsonb_build_object('contract','houseos_commit_shared_documents');end;$$;");
  const newer=(await c.query("select pg_get_functiondef('public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure) definition")).rows[0].definition;
  await c.query(fs.readFileSync(path.join(__dirname,'../database/migrations/0021_hardening_legacy_document_creation.sql'),'utf8'));
  check('Guard preserves a newer document contract unchanged',(await c.query("select pg_get_functiondef('public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure) definition")).rows[0].definition===newer);await c.query('rollback');
  check('Synthetic newer-contract test rolled back',(await c.query("select pg_get_functiondef('public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure) definition")).rows[0].definition===before);
  await c.query(fs.readFileSync(path.join(__dirname,'../database/migrations/0022_hardening_user_update_transaction.sql'),'utf8'));
  const ownerA=randomUUID(),ownerB=randomUUID();
  for(const [user,code] of [[ownerA,'92'],[ownerB,'93']])await c.query('insert into public.houseos_users(id,user_code,display_name,role,pin_salt,pin_hash) values($1,$2,$3,$4,$5,$6)',[user,code,'SYNTHETIC Admin '+code,'Owner','synthetic-salt',hash]);
  const snapshot=async()=> (await c.query("select coalesce(jsonb_agg(jsonb_build_object('id',id,'userCode',user_code,'displayName',display_name::text,'role',role,'active',active) order by id),'[]'::jsonb) users from public.houseos_users")).rows[0].users;
  const makeCommand=async user=>({expectedUsers:await snapshot(),accessRevision:Number((await c.query("select coalesce((select revision from public.houseos_shared_documents where scope='access'),0) revision")).rows[0].revision),toolsRevision:0,actorId:user,actorName:'SYNTHETIC Admin',userId:user,profile:{role:'Reception'},assignment:{permissions:'ROLE_DEFAULT',properties:'ALL'},audit:{id:randomUUID(),occurredAt:new Date().toISOString(),actor:'SYNTHETIC Admin',action:'UPDATE_USER',scope:'users',target:user,changedKeys:['role'],source:'HOUSE_OS',beforeRevision:null,afterRevision:null,note:'Synthetic atomic SQL acceptance'}});
  const first=await makeCommand(ownerA),second=await makeCommand(ownerB);
  const update=(client,command)=>client.query('select public.houseos_commit_user_update_v1($1::jsonb) result',[JSON.stringify(command)]);
  const updates=await Promise.all([update(a,first),update(b,second)]);
  check('Concurrent account changes commit one validated snapshot and reject the stale one',updates.filter(r=>r.rows[0].result.ok).length===1);
  check('Concurrent demotions preserve one administrator',(await c.query("select count(*)::int n from public.houseos_users where role='Owner' and active")).rows[0].n===1);
  check('Only the winning account update has a durable audit entry',(await c.query("select jsonb_array_length(state_json->'entries')::int n from public.houseos_shared_documents where scope='audit-ledger'")).rows[0].n===1);
  const remaining=(await c.query("select id from public.houseos_users where role='Owner'")).rows[0].id;
  const failing=await makeCommand(remaining),accessBefore=(await c.query("select revision,state_json from public.houseos_shared_documents where scope='access'")).rows[0];
  await c.query("create function public.synthetic_fail_audit() returns trigger language plpgsql as $$ begin if new.scope='audit-ledger' then raise exception 'Synthetic audit failure';end if;return new;end;$$;create trigger synthetic_fail_audit before insert on public.houseos_shared_documents for each row execute function public.synthetic_fail_audit();");
  let failed=false;try{await update(c,failing)}catch(e){failed=e.message==='Synthetic audit failure'}
  check('Required audit failure rolls back account and access together',failed&&(await c.query('select role from public.houseos_users where id=$1',[remaining])).rows[0].role==='Owner'&&JSON.stringify((await c.query("select revision,state_json from public.houseos_shared_documents where scope='access'")).rows[0])===JSON.stringify(accessBefore));
  await c.query('drop trigger synthetic_fail_audit on public.houseos_shared_documents;drop function public.synthetic_fail_audit();');
  await c.query('set role authenticated');denied=false;try{await update(c,failing)}catch(e){denied=e.code==='42501'}finally{await c.query('reset role')};check('Account command is service-only',denied);
  evidence.status='PASS';evidence.productionTouched=false;evidence.sharedPreviewTouched=false;
 }finally{await Promise.all([c.end(),a.end(),b.end()]);}
 return evidence;
};
async function waitForLock(c,name){for(let i=0;i<50;i++){const row=(await c.query("select wait_event_type from pg_stat_activity where application_name=$1",[name])).rows[0];if(row?.wait_event_type==='Lock')return;await new Promise(r=>setTimeout(r,20));}throw Error('Expected row-lock wait was not observed');}
main().then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(JSON.stringify({status:'FAIL',error:e.message,checks:evidence.checks},null,2));process.exitCode=1;});
