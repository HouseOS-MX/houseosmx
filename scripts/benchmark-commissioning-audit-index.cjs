// Isolated PGlite only; no network or Production credentials. Optional variant argument.
const fs=require('fs'),p=require('path'),a=require('assert/strict'),{performance}=require('perf_hooks'),{createRequire}=require('module'),{createHash}=require('crypto');
const repo=p.resolve(__dirname,'..'),out=process.env.HOUSEOS_SQL_BENCHMARK_OUTPUT_DIR,req=createRequire(p.join(repo,'package.json')),{PGlite}=req('@electric-sql/pglite');
const read=name=>fs.readFileSync(p.join(repo,name),'utf8').replaceAll('\r\n','\n');
if(!out)throw Error('Set HOUSEOS_SQL_BENCHMARK_OUTPUT_DIR to an isolated output directory.');
fs.mkdirSync(out,{recursive:true});
const PROPERTY='8335835769864192',N=1262059,H=12030,ACTIVE=684;
const human="actor not like 'SYSTEM%' or person_id is not null or coalesce(payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or payload_json->>'actorUserId' is not null";
const variants={
 baseline:[],
 wide_cover:[`create index bench_human_wide on houseos_operational_events(property_id) include(requirement_id,entity_type,entity_id,source_ref,id) where (${human})`],
 three_join:[`create index bench_human_req on houseos_operational_events(property_id,requirement_id,id) where (${human})`,`create index bench_human_case on houseos_operational_events(property_id,entity_type,entity_id,id) where (${human})`,`create index bench_human_source on houseos_operational_events(property_id,source_ref,id) where (${human})`],
 narrow_req:[`create index bench_human_req on houseos_operational_events(property_id,requirement_id,id) where (${human})`],
 source_hash:[`create index bench_human_source_hash on houseos_operational_events using hash(source_ref) where (${human})`],
 two_hash:[`create index bench_human_req on houseos_operational_events(property_id,requirement_id,id) where (${human})`,`create index bench_human_source_hash on houseos_operational_events using hash(source_ref) where (${human})`],
 two_uuid_hash:[`create index bench_human_req on houseos_operational_events(requirement_id,id) where (${human})`,`create index bench_human_source_hash on houseos_operational_events using hash(source_ref) where (${human})`],
 baseline_repeat:[],
};
const result={kind:'ISOLATED_SYNTHETIC_NOT_PRODUCTION',requirements:ACTIVE,events:N,humanEvents:H,variants:[],limitations:['Matches observed event count, human selectivity and active Requirement count; fixture payloads and hardware differ from Production','Index construction here is local nonconcurrent; no claim of Production build time or lock behavior','No application changes, Production reads/writes or provider calls']};
const save=()=>fs.writeFileSync(p.join(out,'index-workload.json'),JSON.stringify(result,null,2));
const emit=(phase,x={})=>{console.log(JSON.stringify({phase,...x,rssMiB:Math.round(process.memoryUsage().rss/1048576)}));save();};
let db;
async function timed(sql,args){const start=performance.now(),r=await db.query(sql,args);return{elapsedMs:Number((performance.now()-start).toFixed(2)),rows:r.rows};}
const complete=`select count(*)::int n,md5(string_agg(to_jsonb(r)::text,',' order by id)) digest from houseos_commissioning_baseline_rows('${PROPERTY}')r`;
async function main(){
 db=new PGlite();await db.exec("create role anon;create role authenticated;create role service_role;create table houseos_users(id uuid primary key,display_name text,role text,active boolean);create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);");
 for(const name of ['database/migrations/0006_binding_layer.sql','database/migrations/0016_requirement_relationships.sql','database/proposals/commissioning_reset.sql','database/proposals/commissioning_full_baseline.sql','tests/fixtures/commissioning-proof-deployed-reference.sql','database/proposals/commissioning_baseline_read_performance.sql'])await db.exec(read(name));
 const day=(await db.query("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD')d")).rows[0].d;
 await db.query("insert into houseos_shared_documents values('house',1,jsonb_build_object('operatingDate',$1::text,'guestCases',(select jsonb_agg(jsonb_build_object('id','case-'||n,'status','OPEN','noShow',jsonb_build_object('checkIn','2026-01-01')))from generate_series(1,317)n)),now(),'Synthetic'),('tools',1,'{\"calendarEvents\":[]}',now(),'Synthetic'),('requirement-lifecycle-v1',1,'{\"controls\":{}}',now(),'Synthetic')",[day]);
 await db.exec(`insert into houseos_requirements(id,requirement_key,property_id,source,source_ref,subject_type,subject_id,observation,required_outcome,priority,status,owner_function,guest_case_id,policy_json,created_at,updated_at)
 select md5('active-'||n)::uuid,'active-'||n,'${PROPERTY}','CLOUDBEDS','active-source-'||n,'ROOM','unit-'||n,'synthetic observed condition','synthetic required outcome','NORMAL','OPEN','Cleaning',case when n<=317 then 'case-'||n end,'{}','2026-01-01','2026-01-01' from generate_series(1,${ACTIVE})n;`);
 emit('seed_start');const start=performance.now();
 for(let first=1;first<=N;first+=100000){const last=Math.min(N,first+99999);
  await db.exec(`insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,payload_json)
   select ('00000010-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'2026-01-01','${PROPERTY}','SYNTHETIC_AUDIT','HOUSE_OS',
    case when n=1 then 'active-source-1' when n=2 then 'active-source-2' when n=4 then 'active-source-3' else 'retained-source-'||n end,
    case when n=3 then 'GUEST_CASE' else 'ROOM' end,case when n=3 then 'case-3' else 'retained-unit-'||n end,
    case when n in(1,2) then md5('active-'||n)::uuid when n<=${H} and n<=1668 or n>${H} and n%5<2 then md5('retired-'||n)::uuid end,
    case when n<=${H} then 'Synthetic human' else 'SYSTEM · normal source refresh' end,
    jsonb_build_object('source','SYNTHETIC','status','OPEN','previousStatus','OPEN','origin','synthetic-local-only','observation',repeat(md5(n::text),3),'sourceConfirmedAt','2026-01-01T00:00:00.000Z')
   from generate_series(${first},${last})n;`);
  emit('seed_chunk',{rows:last,elapsedMs:Math.round(performance.now()-start)});
 }
 result.seedMs=Math.round(performance.now()-start);await db.exec('vacuum analyze houseos_operational_events');await db.exec('analyze houseos_requirements');
 result.functionMetadata=(await db.query("select proname,md5(prosrc) hash,proacl::text acl,proconfig from pg_proc where proname in('houseos_commissioning_baseline_rows','houseos_current_commissioning_baseline') order by proname")).rows;
 const baseCounts=(await db.query(`select count(*)::int events,count(*)filter(where ${human})::int human from houseos_operational_events`)).rows[0];a.deepEqual(baseCounts,{events:N,human:H});
 let expected;
 const body=read('database/proposals/commissioning_baseline_read_performance.sql').split('AS $baseline_read$')[1].split('$baseline_read$;')[0].replaceAll('p_property',`'${PROPERTY}'`);
 const selected=process.argv[2];if(selected)a(selected in variants);
 for(const [name,ddls]of Object.entries(variants).filter(([name])=>!selected||['baseline','baseline_repeat',selected].includes(name))){
  emit('variant_start',{name});const built=performance.now();for(const ddl of ddls)await db.exec(ddl);const buildMs=performance.now()-built;
  await db.exec('analyze houseos_operational_events');
  const measured=[];for(let n=0;n<3;n++){const r=await timed(complete);if(!expected)expected=r.rows;else a.deepEqual(r.rows,expected);measured.push(r.elapsedMs);emit('read',{name,n,elapsedMs:r.elapsedMs});}
  const plan=(await db.query('explain(analyze,buffers,format json) '+body)).rows[0]['QUERY PLAN'][0];
  fs.writeFileSync(p.join(out,'index-plan-'+name+'.json'),JSON.stringify(plan,null,2));
  const indexes=(await db.query("select indexrelname name,pg_relation_size(indexrelid)::int bytes from pg_stat_user_indexes where indexrelname like 'bench_human_%' order by indexrelname")).rows;
  // A standalone fixture insert measures predicate/index maintenance. Roll back every row.
  const writeSql=`insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,payload_json)
   select ('00000030-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'2026-01-01','${PROPERTY}','SYNTHETIC_WRITE','HOUSE_OS','synthetic-write-'||n,'OTHER','synthetic-write-'||n,case when n<=50 then 'Synthetic human' else 'SYSTEM · source' end,'{}'from generate_series(1,5000)n`;
  const writes=[];for(let n=0;n<4;n++){await db.exec('begin');const write=await timed(writeSql);await db.exec('rollback');if(n)writes.push(write.elapsedMs);}
  let rejectsWideSource=false;await db.exec('begin');
  try{await db.exec(`insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,payload_json) select '00000040-0000-4000-8000-000000000001','2026-01-01','${PROPERTY}','SYNTHETIC_WIDE','HOUSE_OS',string_agg(md5(n::text),''),'OTHER','short','Synthetic human','{}'from generate_series(1,200)n`);}catch(e){rejectsWideSource=/index row requires|index row size|maximum.*[sS]ize|maximum.*8191/.test(String(e));if(!rejectsWideSource)throw e;}finally{await db.exec('rollback');}
  const median=[...measured].sort((a,b)=>a-b)[1];result.variants.push({name,buildMs:Number(buildMs.toFixed(2)),readMs:measured,medianMs:median,indexes,write5000Ms:writes,writeMedianMs:[...writes].sort((a,b)=>a-b)[1],rejectsExistingValidWideSource:rejectsWideSource,completeRows:expected[0].n,completeDigest:expected[0].digest,planExecutionMs:plan['Execution Time']});save();
  for(const index of indexes)await db.exec('drop index '+index.name);await db.exec('vacuum analyze houseos_operational_events');emit('variant_done',{name,medianMs:median});
 }
 a.deepEqual((await db.query(`select count(*)::int events,count(*)filter(where ${human})::int human from houseos_operational_events`)).rows[0],baseCounts);
 a.deepEqual((await db.query("select proname,md5(prosrc) hash,proacl::text acl,proconfig from pg_proc where proname in('houseos_commissioning_baseline_rows','houseos_current_commissioning_baseline') order by proname")).rows,result.functionMetadata);
 result.preservationPassed=true;save();emit('complete',{variants:result.variants});
}
main().catch(e=>{result.error={message:e.message};save();console.error(e.stack);process.exitCode=1;}).finally(()=>db?.close());
