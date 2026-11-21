/** Explicit isolated test command. No Production URL, credential or installed
 * service is accepted. Supply existing PostgreSQL 17 and PostgREST binaries. */
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),http=require('node:http'),net=require('node:net'),assert=require('node:assert/strict');
const root=process.cwd(),bin=process.env.HOUSEOS_TEST_PG_BIN,postgrest=process.env.HOUSEOS_TEST_POSTGREST;
assert(bin&&postgrest,'Set HOUSEOS_TEST_PG_BIN and HOUSEOS_TEST_POSTGREST to existing local test binaries.');
const ext=process.platform==='win32'?'.exe':'',exe=name=>path.join(bin,name+ext),out=path.resolve('.isolated/postgres');
const env={...process.env};for(const key of Object.keys(env))if(/SUPABASE|CLOUDBEDS|PARROT|VERCEL|DATABASE_URL|^PG[A-Z]|SECRET|ACCESS_TOKEN/i.test(key))delete env[key];
env.PATH=bin+path.delimiter+env.PATH;env.PGCLIENTENCODING='UTF8';
const run=(program,args,input)=>{const r=cp.spawnSync(program,args,{input,encoding:'utf8',windowsHide:true,env,maxBuffer:32*1024*1024,timeout:60000,stdio:program===exe('pg_ctl')?'ignore':'pipe'});if(r.status!==0)throw Error((r.stderr||r.stdout||r.error?.message||'Local process failed').slice(-3000));return(r.stdout||'').trim()};
const sql=q=>run(exe('psql'),['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55531','-U','event_fixture','-d','postgres'],q);
const free=port=>new Promise((ok,no)=>{const s=net.createServer();s.once('error',no);s.listen(port,'127.0.0.1',()=>s.close(ok))});
let pgStarted=false,server,gateway,data;
async function main(){
 const version=run(exe('postgres'),['--version']);assert(/PostgreSQL\) 17\./.test(version));assert(/PostgREST 14\./.test(run(postgrest,['--version'])));
 for(const name of ['.env','.env.local','.env.production','.env.production.local'])assert(!fs.existsSync(name),'No environment files allowed in this isolated runner.');
 for(const port of [55531,55532,55533])await free(port); // refuse an existing service, never attach/reset it
 fs.mkdirSync(out,{recursive:true});data=path.join(out,'data-'+Date.now());assert(!fs.existsSync(data));
 run(exe('initdb'),['-D',data,'-U','event_fixture','-A','trust','--encoding=UTF8','--no-locale']);
 run(exe('pg_ctl'),['start','-D',data,'-l',path.join(out,'postgres.log'),'-o','-p 55531 -h 127.0.0.1','-w']);pgStarted=true;
 const metadata=JSON.parse(fs.readFileSync('tests/fixtures/event-execution-runtime.json','utf8'));
 sql(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create role postgres nologin;
 create table public.houseos_users(id uuid primary key,user_code text,display_name text,role text,pin_salt text,pin_hash text,active boolean,created_at timestamptz);
 create table public.houseos_sessions(id uuid primary key,token_hash text unique,user_id uuid references public.houseos_users(id),expires_at timestamptz,created_at timestamptz);
 create table public.houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);
 create table public.houseos_operational_events(id uuid primary key,occurred_at timestamptz not null,property_id text not null,event_type text not null,source text not null,source_ref text,entity_type text not null,entity_id text not null,requirement_id uuid,person_id text,actor text not null,correlation_id text,payload_json jsonb not null);
 grant usage on schema public to anon,authenticated,service_role;`);
 for(const t of metadata.tables){assert(t.rls&&t.service_select&&t.service_insert&&t.service_update&&t.service_delete);sql(`alter table public.${t.table} enable row level security;alter table public.${t.table} owner to postgres;grant all privileges on table public.${t.table} to service_role;revoke all privileges on table public.${t.table} from public,anon,authenticated;`);}
 const signatures={houseos_save_shared_document:'text,jsonb,bigint,text',houseos_commit_shared_documents:'jsonb,jsonb,text'};
 for(const fn of metadata.functions){const signature=signatures[fn.name];assert(signature);sql(fn.definition);sql(`alter function public.${fn.name}(${signature}) owner to postgres;revoke all on function public.${fn.name}(${signature}) from public,anon,authenticated;grant execute on function public.${fn.name}(${signature}) to service_role;`);}
 for(const t of metadata.triggers){sql(t.function);sql(t.definition);}
 const fingerprint=()=>sql("select jsonb_object_agg(proname,md5(pg_get_functiondef(oid)))from pg_proc where proname in('houseos_save_shared_document','houseos_commit_shared_documents')");
 const before=fingerprint();sql(fs.readFileSync('database/proposals/event_checklist_atomic.sql','utf8'));assert.equal(fingerprint(),before);
 sql('alter function public.houseos_get_event_execution(text,text) owner to postgres;alter function public.houseos_commit_event_action(text,text,jsonb,jsonb,jsonb,jsonb,jsonb) owner to postgres;');
 const secret=crypto.randomBytes(48).toString('hex');
 const jwt=role=>{const a=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),b=Buffer.from(JSON.stringify({role,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');return a+'.'+b+'.'+crypto.createHmac('sha256',secret).update(a+'.'+b).digest('base64url')};
 fs.writeFileSync(out+'/postgrest.conf',`db-uri="postgresql://event_fixture@127.0.0.1:55531/postgres"\ndb-schemas="public"\ndb-anon-role="anon"\nserver-host="127.0.0.1"\nserver-port=55532\njwt-secret="${secret}"\n`);
 server=cp.spawn(postgrest,[out+'/postgrest.conf'],{windowsHide:true,env,stdio:['ignore','ignore',fs.openSync(out+'/postgrest.log','a')]});
 gateway=http.createServer((req,res)=>{if(!req.url.startsWith('/rest/v1/'))return res.writeHead(404).end();const up=http.request({hostname:'127.0.0.1',port:55532,path:req.url.slice(8),method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)});up.on('error',()=>res.writeHead(503).end());req.pipe(up)});
 await new Promise((ok,no)=>{gateway.once('error',no);gateway.listen(55533,'127.0.0.1',ok)});
 let ready=false;for(let i=0;i<30;i++){try{if((await fetch('http://127.0.0.1:55532/')).status===200){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100))}assert(ready,'Disposable PostgREST did not start.');
 fs.writeFileSync(out+'/runtime.json',JSON.stringify({classification:'DISPOSABLE LOCAL SYNTHETIC ONLY',postgres:version,host:'127.0.0.1',postgresPort:55531,postgrestPort:55532,gatewayPort:55533,psql:exe('psql'),serviceRoleTestToken:jwt('service_role'),authenticatedTestToken:jwt('authenticated')},null,2));
 fs.writeFileSync('.isolated/event-postgres.config.ts',"import {defineConfig} from 'vitest/config';import {fileURLToPath} from 'node:url';export default defineConfig({resolve:{alias:{'@':fileURLToPath(new URL('../src',import.meta.url))}},esbuild:{jsx:'automatic'},test:{include:['tests/event-execution-postgres.spec.ts'],testTimeout:30000,hookTimeout:30000,maxWorkers:1}});");
 const exit=await new Promise((ok,no)=>{const p=cp.spawn(process.execPath,['node_modules/vitest/vitest.mjs','run','--config','.isolated/event-postgres.config.ts'],{cwd:root,windowsHide:true,env,stdio:['ignore','pipe','pipe']});let log='';p.stdout.on('data',b=>{log+=b;process.stdout.write(b)});p.stderr.on('data',b=>{log+=b;process.stderr.write(b)});p.on('error',no);p.on('close',code=>{fs.writeFileSync(out+'/contract-tests.log',log);ok(code)})});
 assert.equal(fingerprint(),before,'Legacy function definition changed.');
 const proof={classification:'Real contained synthetic PostgreSQL/PostgREST; no hosted acceptance',productionMetadataVersion:metadata.server_version,isolatedVersion:version,legacyDefinitionsUnchanged:true,installedTriggers:metadata.triggers.map(t=>t.name),sqlSHA256:crypto.createHash('sha256').update(fs.readFileSync('database/proposals/event_checklist_atomic.sql')).digest('hex'),testExit:exit};fs.writeFileSync(out+'/runner-proof.json',JSON.stringify(proof,null,2));assert.equal(exit,0);
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>{gateway?.close();server?.kill();if(pgStarted)run(exe('pg_ctl'),['stop','-D',data,'-m','fast','-w']);console.log('Contained synthetic processes stopped; no Production connection.');});
