const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {Client}=require(path.resolve(process.argv[2]));
const config={host:'127.0.0.1',port:55439,user:'hardening_local',database:'hardening_test'};
const checks=[];const check=(name,condition)=>{checks.push({name,pass:Boolean(condition)});if(!condition)throw Error(name);};
const key=v=>crypto.createHash('sha256').update('SYNTHETIC-FOUR-GATE:'+v).digest('hex');
async function main(){
 const c=new Client(config);await c.connect();
 const cluster=(await c.query('show data_directory')).rows[0].data_directory;
 if(!cluster.replaceAll('\\','/').endsWith('/work/four-gate-pg-20260915'))throw Error('Refusing a non-task local cluster');
 try{
  await c.query(fs.readFileSync('database/migrations/20260915173613_hardening_login_attempts.sql','utf8'));
  const take=async(client,s,p)=> (await client.query('select public.houseos_consume_login_attempt_v1($1,$2) as result',[key(s),key(s+':'+p)])).rows[0].result;
  for(let i=0;i<5;i++)check('Initial pair attempt '+(i+1),(await take(c,'limit','01')).allowed);
  check('Sixth attempt blocked',!(await take(c,'limit','01')).allowed);
  const expiry=(await c.query('select expires_at from public.houseos_login_attempt_buckets where bucket_key=$1',[key('limit:01')])).rows[0].expires_at.toISOString();
  await take(c,'limit','01');check('Denial does not extend cooldown',(await c.query('select expires_at from public.houseos_login_attempt_buckets where bucket_key=$1',[key('limit:01')])).rows[0].expires_at.toISOString()===expiry);
  check('Other origin can still use same account',(await take(c,'other-origin','01')).allowed);
  await c.query("update public.houseos_login_attempt_buckets set expires_at=clock_timestamp()-interval '1 second' where bucket_key=any($1::text[])",[[key('limit'),key('limit:01')]]);
  check('Expired cooldown permits recovery',(await take(c,'limit','01')).allowed);
  for(let i=0;i<30;i++)await take(c,'spray',String(i));
  check('Source spray cap is enforced',!(await take(c,'spray','99')).allowed);
  const clients=Array.from({length:20},()=>new Client(config));await Promise.all(clients.map(x=>x.connect()));
  try{const outcomes=await Promise.all(clients.map(x=>take(x,'concurrent','01')));check('20 independent connections allow exactly 5',outcomes.filter(x=>x.allowed).length===5);check('15 concurrent denials carry bounded retry time',outcomes.filter(x=>!x.allowed).every(x=>x.retryAfterSeconds>0&&x.retryAfterSeconds<=900));}finally{await Promise.all(clients.map(x=>x.end()));}
  check('Counter contains exactly five reservations',(await c.query('select attempts from public.houseos_login_attempt_buckets where bucket_key=$1',[key('concurrent:01')])).rows[0].attempts===5);
  for(const role of ['anon','authenticated']){await c.query('set role '+role);let denied=false;try{await take(c,'denied','01');}catch(e){denied=e.code==='42501';}finally{await c.query('reset role');}check(role+' cannot call limiter',denied);}
  check('Counter table has RLS',(await c.query("select relrowsecurity from pg_class where oid='public.houseos_login_attempt_buckets'::regclass")).rows[0].relrowsecurity);
  let denied=false;try{await c.query("select public.houseos_consume_login_attempt_v1('raw-ip','raw-code')");}catch(e){denied=true;}check('Malformed keys rejected',denied);
  console.log(JSON.stringify({status:'PASS',checks,productionTouched:false,hosted:false},null,2));
 }finally{await c.end();}
}
main().catch(e=>{console.error(JSON.stringify({status:'FAIL',error:e.message,checks}));process.exitCode=1;});
