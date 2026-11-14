import {beforeAll,afterAll,it,expect,describe} from 'vitest';
import {spawn,spawnSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {frontDeskHouseDelta} from '@/domain/front-desk-house-write';
import {schemaSQL,triggersSQL,house,caseRow,auditRow,property,actor} from './helpers/front-desk-bounded-save-fixture';

// Opt-in, brand-new loopback-only PostgreSQL 17 cluster. Never accepts a host,
// connection string, password or existing cluster; never touches hosted data.
const bin=process.env.FD_NATIVE_PG_BIN,enabled=Boolean(bin);
const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('PG')||key==='DATABASE_URL')delete env[key];
const quote=(s:string)=>"'"+s.replaceAll("'","''")+"'",json=(v:unknown)=>quote(JSON.stringify(v))+'::jsonb';
let dir:string,port:number,started=false;const clients:Client[]=[];
function command(name:string,args:string[],input?:string){const r=spawnSync(join(bin!,name+'.exe'),args,{env,windowsHide:true,encoding:'utf8',input,maxBuffer:64_000_000,...(name==='pg_ctl'?{stdio:'ignore' as const}:{})});if(r.status!==0)throw Error(r.stderr||r.error?.message||name+' failed');return r.stdout?.trim()||''}
function psql(sql:string){return command('psql',['-X','-q','-A','-t','-h','127.0.0.1','-p',String(port),'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],sql)}
class Client{
 child:ChildProcessWithoutNullStreams;pending:{token:string;output:string;resolve:(s:string)=>void;reject:(e:Error)=>void}|null=null;buffer='';error='';
 constructor(){
  this.child=spawn(join(bin!,'psql.exe'),['-X','-q','-A','-t','-h','127.0.0.1','-p',String(port),'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{env,windowsHide:true});
  clients.push(this);this.child.stdout.on('data',b=>{this.buffer+=b;let end:number;while((end=this.buffer.indexOf('\n'))>=0){const line=this.buffer.slice(0,end).trim();this.buffer=this.buffer.slice(end+1);if(!this.pending)continue;let marker=false;try{marker=JSON.parse(line).test_marker===this.pending.token}catch{}if(marker){const p=this.pending;this.pending=null;p.resolve(p.output.trim())}else this.pending.output+=line+'\n';}});
  this.child.stderr.on('data',b=>this.error+=b);this.child.on('error',e=>this.pending?.reject(e));this.child.on('exit',code=>{if(this.pending){this.pending.reject(Error(this.error||'Isolated psql exited '+code));this.pending=null;}});
 }
 exec(sql:string){if(this.pending)throw Error('One command per isolated connection');return new Promise<string>((resolve,reject)=>{const token=randomUUID();this.pending={token,resolve,reject,output:''};this.child.stdin.write(sql+";\nselect json_build_object('test_marker',"+quote(token)+');\n');})}
 close(){this.child.stdin.end()}
}
function cpu(pid:number){if(!Number.isSafeInteger(pid)||pid<1)throw Error('Invalid synthetic backend PID');const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${pid}).TotalProcessorTime.TotalMilliseconds.ToString('F3',[System.Globalization.CultureInfo]::InvariantCulture)`],{windowsHide:true,encoding:'utf8'});if(r.status!==0)throw Error('Cannot measure isolated backend CPU');return Number(r.stdout.trim())}
const rpc=(delta:unknown,id=randomUUID(),revision=7)=>`houseos_commit_front_desk_house_delta(${quote(property)},${quote(actor)},${quote(id)},${revision},${json(delta)})`;
const reset=()=>psql("update houseos_shared_documents set revision=7,state_json=(select state_json from synthetic_baseline),updated_at=now(),updated_by='SYSTEM · synthetic reset' where scope='house';");
const stored=()=>JSON.parse(psql("select json_build_object('revision',revision,'caseAt',state_json->'guestCases'->0->'noShow'->>'lastObservedAt','auditCount',jsonb_array_length(state_json->'auditTrail'),'archiveHash',md5((state_json->'developmentTaskArchive')::text),'otherHash',md5((state_json-'guestCases'-'auditTrail')::text)) from houseos_shared_documents where scope='house'"));

describe.skipIf(!enabled)('native PostgreSQL 17 compatibility recovery contract',()=>{
 let base:Record<string,any>,delta:ReturnType<typeof frontDeskHouseDelta>,after:Record<string,any>;
 beforeAll(async()=>{
  expect(command('postgres',['--version'])).toMatch(/PostgreSQL\) 17\./);
  dir=mkdtempSync(join(tmpdir(),'houseos-fd-bounded-'));
  command('initdb',['-D',dir,'-A','trust','-U','postgres','--no-locale','-E','UTF8']);
  port=await new Promise<number>((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=(s.address() as {port:number}).port;s.close(()=>resolve(p));});});
  command('pg_ctl',['-D',dir,'-l',join(dir,'isolated.log'),'-o',`-h 127.0.0.1 -p ${port}`,'-w','start']);started=true;
  psql(schemaSQL+'\n'+readFileSync('tests/fixtures/front-desk-bounded-save/installed-contract.sql','utf8')+'\n'+triggersSQL+'\n'+readFileSync('database/proposals/front_desk_bounded_save.sql','utf8')+'\n'+readFileSync('database/proposals/front_desk_bounded_save_recovery.sql','utf8'));
  base={...house(),guestCases:Array.from({length:903},(_,i)=>({...caseRow(i),detail:'Synthetic source evidence '.repeat(20)})),auditTrail:Array.from({length:187},(_,i)=>({id:'OLD-'+i,type:'SYNTHETIC_HISTORY',record:'Retained synthetic evidence',...(i<36?{before:'B'.repeat(95240),after:'A'.repeat(111675)}:{})})),developmentTaskArchive:Array.from({length:37},(_,i)=>({operatingDate:'SYNTHETIC-ARCHIVE-'+i,tasks:Array.from({length:i===36?459:448},(_,n)=>({id:'ARCHIVED-'+n,status:'VERIFIED',evidence:'Synthetic snapshot preserved '.repeat(60)}))}))};
  psql(`insert into houseos_shared_documents values('house',7,${json(base)},now(),'SYSTEM · synthetic seed')`);
  // Establish 62 protected synthetic cases through the unchanged atomic-receipt
  // history guard, not by disabling or replacing that guard.
  const id=randomUUID();
  psql(`begin;with cases as(select g,ord from houseos_shared_documents h,jsonb_array_elements(h.state_json->'guestCases')with ordinality a(g,ord) where h.scope='house' and ord<=62),dispositions as(select g->>'id' id,jsonb_build_object('kind','DEVELOPMENT_HISTORY','requestId',${quote(id)},'propertyId',${quote(property)},'originalCaseFingerprint',md5(g::text)) d from cases)
  insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,payload_json) select ${quote(id)}::uuid,now(),${quote(property)},'COMMISSIONING_HISTORY','SYNTHETIC','HOUSE','house','Synthetic Owner',jsonb_build_object('caseDispositions',jsonb_agg(jsonb_build_object('caseId',id,'disposition',d))) from dispositions;
  update houseos_shared_documents set state_json=jsonb_set(state_json,'{guestCases}',(select jsonb_agg(case when ord<=62 then g||jsonb_build_object('commissioningDisposition',(select d->'disposition' from houseos_operational_events e,jsonb_array_elements(e.payload_json->'caseDispositions')d where e.id=${quote(id)}::uuid and d->>'caseId'=g->>'id')) else g end order by ord) from jsonb_array_elements(state_json->'guestCases')with ordinality a(g,ord))) where scope='house';commit;
  create table synthetic_baseline as select state_json from houseos_shared_documents where scope='house';`);
  base.guestCases=JSON.parse(psql("select (state_json->'guestCases')::text from synthetic_baseline"));
  after={...base,guestCases:base.guestCases.map((g:any,i:number)=>i===0?{...g,noShow:{...g.noShow,lastObservedAt:'2026-11-13T18:10:00Z'}}:g),auditTrail:[auditRow('SYNTHETIC-NEW-AUDIT'),...base.auditTrail]};
  delta=frontDeskHouseDelta(base,after);reset();
 },60000);
 afterAll(()=>{for(const c of clients)c.close();if(started){if(!dir.startsWith(join(tmpdir(),'houseos-fd-bounded-')))throw Error('Disposable cluster identity differs');command('pg_ctl',['-D',dir,'-m','fast','-w','stop']);started=false;}});
 it('compares complete guarded SQL contracts, serialization, backend CPU and unchanged history',async()=>{
  const c=new Client(),pid=JSON.parse(await c.exec("select json_build_object('pid',pg_backend_pid())")).pid;
  const oldState={...after};delete oldState.developmentTaskArchive;
  const measurements:Array<Record<string,unknown>>=[];const original=stored();
  for(let sample=0;sample<3;sample++)for(const kind of sample%2?['compatibility','legacy']:['legacy','compatibility']){
   reset();const fn=kind==='legacy'?`houseos_save_shared_document('house',${json(oldState)},7,${quote(actor)})`:rpc(delta);
   const cpuBefore=cpu(pid),start=performance.now();
   // MATERIALIZED executes exactly once. ::text forces the full legacy JSON
   // serialization too; no EXPLAIN ANALYZE on either save function.
   const result=JSON.parse(await c.exec(`with saved as materialized(select ${fn} value) select json_build_object('ok',value->'ok','responseBytes',octet_length(value::text)) from saved`));
   const elapsedMs=performance.now()-start,cpuMs=cpu(pid)-cpuBefore,readback=stored();
   expect(result.ok).toBe(true);expect(readback.revision).toBe(8);expect(readback.auditCount).toBe(188);expect(readback.archiveHash).toBe(original.archiveHash);expect(readback.otherHash).toBe(original.otherHash);
   measurements.push({sample,kind,elapsedMs:Math.round(elapsedMs*10)/10,backendCpuMs:cpuMs,responseBytes:result.responseBytes,requestBytes:Buffer.byteLength(kind==='legacy'?JSON.stringify(oldState):JSON.stringify(delta)),revision:8,archiveAndOtherFieldsUnchanged:true});
   console.log(JSON.stringify({isolatedSample:sample,kind,elapsedMs:Math.round(elapsedMs*10)/10,backendCpuMs:cpuMs}));
  }
  const evidence={classification:'ISOLATED_NATIVE_POSTGRES_17_COMPATIBILITY_RECOVERY_NOT_HOSTED_PERFORMANCE',version:command('postgres',['--version']),protectedCases:62,caseCount:903,auditEntries:187,orderedArchiveEntries:37,archiveSnapshots:16587,canonicalJsonBytes:Buffer.byteLength(JSON.stringify(base)),archiveJsonBytes:Buffer.byteLength(JSON.stringify(base.developmentTaskArchive)),auditJsonBytes:Buffer.byteLength(JSON.stringify(base.auditTrail)),measurements,remainingCost:'Both paths still rewrite state_json and execute the unchanged history/revision triggers. CPU is sampled from the isolated PostgreSQL backend process; timings include SQL JSON-text serialization, not hosted network transport.'};
  if(process.env.FD_NATIVE_EVIDENCE)writeFileSync(process.env.FD_NATIVE_EVIDENCE,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
 },120000);
 it('proves real independent-backend duplicate delivery and CAS contention against an existing writer',async()=>{
  reset();const a=new Client(),b=new Client(),id=randomUUID();
  await a.exec('begin');const first=JSON.parse(await a.exec('select '+rpc(delta,id)));let completed=false;
  const second=b.exec('select '+rpc(delta,id)).then(text=>{completed=true;return JSON.parse(text)});
  const pid=JSON.parse(await a.exec("select json_build_object('pid',(select pid from pg_stat_activity where query like '%houseos_commit_front_desk_house_delta%' and pid<>pg_backend_pid() and state='active' limit 1))")).pid;
  expect(pid).toBeTypeOf('number');expect(completed).toBe(false);await a.exec('commit');expect(await second).toEqual({...first,replayed:true});expect(stored().revision).toBe(8);
  reset();await a.exec("begin;select pg_advisory_xact_lock(hashtextextended('house',0))");
  const contested=b.exec('select '+rpc(delta));
  await a.exec("update houseos_shared_documents set revision=8,updated_at=now() where scope='house';commit");
  expect(JSON.parse(await contested)).toEqual({ok:false,conflict:true,currentRevision:8});expect(stored().archiveHash).toBe(JSON.parse(psql("select json_build_object('hash',md5((state_json->'developmentTaskArchive')::text)) from synthetic_baseline")).hash);
 },30000);
 it('resumes normal consecutive bounded saves with 300 retained audits under the unchanged eight-second budget',async()=>{
  reset();psql("update houseos_shared_documents set state_json=jsonb_set(state_json,'{auditTrail}',(state_json->'auditTrail')||(select jsonb_agg(jsonb_build_object('id','RECOVERY-EXTRA-'||n,'record','Synthetic retained history')) from generate_series(1,113)n)) where scope='house'");
  const oldHash=JSON.parse(psql("select json_build_object('hash',md5((state_json->'auditTrail')::text)) from houseos_shared_documents where scope='house'")).hash,c=new Client(),id=randomUUID(),start=performance.now();
  const first=JSON.parse(await c.exec('select '+rpc(delta,id)));expect(first.ok).toBe(true);expect(performance.now()-start).toBeLessThan(8000);
  expect(stored().auditCount).toBe(301);expect(JSON.parse(psql("select json_build_object('hash',md5(((state_json->'auditTrail')-0)::text)) from houseos_shared_documents where scope='house'")).hash).toBe(oldHash);
  const next={...delta,auditAdditions:delta.auditAdditions.map(x=>({...x,id:'RECOVERY-SECOND-NEW'}))},start2=performance.now();
  const second=JSON.parse(await c.exec('select '+rpc(next,randomUUID(),8)));expect(second.revision).toBe(9);expect(performance.now()-start2).toBeLessThan(8000);expect(stored().auditCount).toBe(302);
  const lostRead=JSON.parse(await c.exec('select '+rpc(delta,id)));expect(lostRead).toEqual({...first,replayed:true});expect(stored().revision).toBe(9);
 },30000);

});
