import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {beforeAll,beforeEach,afterAll,expect,it} from 'vitest';
import {reset,document,requirement,preview,execute,PROPERTY,id} from './commissioning-reset-fixture';

// Match canonical Git LF bytes: the reviewed SQL intentionally pins function bodies.
const sql=(path:string)=>readFileSync(path,'utf8').replaceAll('\r\n','\n');
const proposal=sql('database/proposals/commissioning_baseline_read_performance.sql');
const md5=(value:string)=>createHash('md5').update(value).digest('hex');
let db:PGlite,day:string,originalHelper:string;
const metadata=async()=>(await db.query<any>(`select proname,oid::text,md5(prosrc) hash,proacl::text acl,
 pg_get_userbyid(proowner) owner,provolatile,prosecdef,proconfig,pg_get_function_result(oid) result
 from pg_proc where proname in('houseos_commissioning_baseline_rows','houseos_current_commissioning_baseline','houseos_same_managed_confirmation') order by proname`)).rows;
const rows=async()=>{
 const r=(await db.query<any>(`select
  (select coalesce(jsonb_agg(to_jsonb(r) order by id),'[]') from houseos_commissioning_baseline_rows_reference($1) r) reference,
  (select coalesce(jsonb_agg(to_jsonb(r) order by id),'[]') from houseos_commissioning_baseline_rows($1) r) candidate`,[PROPERTY])).rows[0];
 expect(r.candidate).toEqual(r.reference);return r.candidate as any[];
};
const proofs=async()=>{
 const r=(await db.query<any>(`select houseos_current_commissioning_baseline_reference($1) reference,
  houseos_current_commissioning_baseline($1) candidate`,[PROPERTY])).rows[0];
 expect(r.candidate).toEqual(r.reference);return r.candidate;
};
const capture=async()=>{const p=await preview(db);await execute(db,p.token);return proofs();};
async function event(n:number,extra:Record<string,unknown>={}){
 const value={id:id(100000+n),occurred_at:'2001-01-01T00:00:00Z',property_id:PROPERTY,event_type:'WORK_STARTED',source:'HOUSE_OS',
  source_ref:null,entity_type:'OTHER',entity_id:'synthetic',requirement_id:null,person_id:null,actor:'Synthetic human',payload_json:{},...extra};
 const keys=Object.keys(value),values=Object.values(value).map(x=>x!==null&&typeof x==='object'?JSON.stringify(x):x);
 await db.query(`insert into houseos_operational_events(${keys.join(',')}) values(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,values);
}
beforeAll(async()=>{
 db=new PGlite();
 await db.exec("create role anon;create role authenticated;create role service_role;create table houseos_users(id uuid primary key,display_name text,role text,active boolean);create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);");
 for(const path of ['database/migrations/0006_binding_layer.sql','database/migrations/0016_requirement_relationships.sql','database/proposals/commissioning_reset.sql','database/proposals/commissioning_full_baseline.sql','tests/fixtures/commissioning-proof-deployed-reference.sql'])await db.exec(sql(path));
 await db.exec('revoke all on function houseos_same_managed_confirmation(uuid,text,timestamptz,text) from public,anon,authenticated,service_role');
 originalHelper=(await db.query<any>("select pg_get_functiondef('houseos_commissioning_baseline_rows(text)'::regprocedure) d")).rows[0].d;
 expect((await metadata()).find(x=>x.proname==='houseos_commissioning_baseline_rows').hash).toBe('d9fdfa421cc85c580c6bf31e9f2e6073');
 await db.exec(originalHelper.replace('FUNCTION public.houseos_commissioning_baseline_rows(', 'FUNCTION public.houseos_commissioning_baseline_rows_reference('));
 const wrapper=(await db.query<any>("select pg_get_functiondef('houseos_current_commissioning_baseline(text)'::regprocedure) d")).rows[0].d;
 await db.exec(wrapper.replace('FUNCTION public.houseos_current_commissioning_baseline(', 'FUNCTION public.houseos_current_commissioning_baseline_reference(').replace('public.houseos_commissioning_baseline_rows(p_property)','public.houseos_commissioning_baseline_rows_reference(p_property)'));
 const before=await metadata();await db.exec(proposal);const after=await metadata();
 expect(after).toEqual(before.map(x=>x.proname==='houseos_commissioning_baseline_rows'?{...x,hash:'2c068983e5b004fbea92b6adb8b974df'}:x));
 // Exercise the exact unchanged proof/human/window regression cases with both proposed access paths.
 const tableAccess=(await db.query("select relowner,relacl::text,relrowsecurity from pg_class where oid='houseos_operational_events'::regclass")).rows;
 await db.exec(sql('database/proposals/commissioning_audit_indexes/preflight.sql'));
 for(const name of ['requirement','source_hash'])await db.exec(sql('database/proposals/commissioning_audit_indexes/'+name+'.sql').replace('index concurrently','index'));
 expect(await metadata()).toEqual(after);
 expect((await db.query("select relowner,relacl::text,relrowsecurity from pg_class where oid='houseos_operational_events'::regclass")).rows).toEqual(tableAccess);
},30000);
beforeEach(async()=>{
 await db.exec('truncate houseos_shared_documents,houseos_requirements,houseos_operational_events,houseos_users cascade');await reset(db);
 day=(await db.query<any>("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') d")).rows[0].d;
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{operatingDate}',to_jsonb($1::text)) where scope='house'",[day]);
});
afterAll(()=>db?.close());

it('adds only two valid nonunique human access paths and rolls them back without changing readers',async()=>{
 const before=await metadata(),indexes=await db.query<any>(sql('database/proposals/commissioning_audit_indexes/verify.sql'));
 expect(indexes.rows).toHaveLength(2);
 expect(indexes.rows.map(r=>r.amname).sort()).toEqual(['btree','hash']);
 for(const row of indexes.rows){expect(row).toMatchObject({indisvalid:true,indisready:true,indislive:true,indisunique:false});expect(row.predicate).toContain('humanAttribution');expect(row.predicate).toContain('actorUserId');}
 expect(indexes.rows.find(r=>r.amname==='btree').definition).toContain('USING btree (requirement_id, id)');
 for(const name of ['requirement','source_hash'])await db.exec(sql('database/proposals/commissioning_audit_indexes/rollback_'+name+'.sql').replace('index concurrently','index'));
 expect((await db.query(sql('database/proposals/commissioning_audit_indexes/verify.sql'))).rows).toEqual([]);
 expect(await metadata()).toEqual(before);
 await db.exec(sql('database/proposals/commissioning_audit_indexes/preflight.sql'));
 for(const name of ['requirement','source_hash'])await db.exec(sql('database/proposals/commissioning_audit_indexes/'+name+'.sql').replace('index concurrently','index'));
});
it('does not grant frontline roles access to indexed private audit data',async()=>{
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);await expect(db.query('select source_ref from houseos_operational_events')).rejects.toThrow(/permission denied/);await db.exec('reset role');
 }
});
it('preserves long source references and explicitly rechecks native hash collisions',async()=>{
 const pair=(await db.query<any>(`select min(s) a,max(s) b from(select md5(n::text)s,hashtext(md5(n::text))h from generate_series(1,300000)n)x group by h having count(*)>1 limit 1`)).rows[0];
 expect(pair).toBeDefined();expect(pair.a).not.toBe(pair.b);
 await requirement(db,1,{source_ref:pair.a},false);await event(1,{source_ref:pair.a});await event(2,{source_ref:pair.b});
 await db.exec('set enable_seqscan=off');
 const matching="select id from houseos_operational_events where source_ref=$1 and (actor not like 'SYSTEM%' or person_id is not null or coalesce(payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or payload_json->>'actorUserId' is not null)";
 expect(JSON.stringify((await db.query('explain(format json) '+matching,[pair.a])).rows)).toContain('houseos_operational_events_human_source_ref_hash_idx');
 expect((await db.query(matching,[pair.a])).rows).toEqual([{id:id(100001)}]);await db.exec('reset enable_seqscan');
 expect((await rows())[0].audit_hash).toBe(md5(id(100001)));await capture();
 const long=(await db.query<any>("select string_agg(md5(n::text),'')s from generate_series(1,200)n")).rows[0].s;
 // The existing Requirement source index already bounds its own text keys.
 // Audit events accept longer references; the new access paths must keep doing so.
 await requirement(db,2,{source_ref:'short-requirement-source'},false);await event(3,{source_ref:long,requirement_id:id(2)});
 await event(4,{source_ref:long,requirement_id:id(2),property_id:long});
 expect((await rows()).find(r=>r.id===id(2)).audit_hash).toBe(md5(id(100003)));
});
it('maintains the partial predicate through later attribution and source edits without changing records',async()=>{
 await requirement(db,1,{source_ref:'shared'},false);await event(1,{actor:'SYSTEM · source',source_ref:'shared'});
 expect((await rows())[0].audit_hash).toBe(md5(''));
 await db.query("update houseos_operational_events set payload_json='{\"humanAttribution\":{\"personId\":\"synthetic\"}}' where id=$1",[id(100001)]);
 expect((await rows())[0].audit_hash).toBe(md5(id(100001)));
 await db.query("update houseos_operational_events set source_ref='different' where id=$1",[id(100001)]);
 expect((await rows())[0].audit_hash).toBe(md5(''));
 await db.query("update houseos_operational_events set source_ref='shared',payload_json='{}' where id=$1",[id(100001)]);
 expect((await rows())[0].audit_hash).toBe(md5(''));
});

it('deduplicates multi-path events once per Requirement while preserving shared case and source links',async()=>{
 await requirement(db,1,{source_ref:'shared',guest_case_id:'case'},false);
 await requirement(db,2,{source_ref:'shared',guest_case_id:'case'},false);
 await requirement(db,3,{source_ref:'shared'},false);
 await requirement(db,4,{source_ref:'separate'},false);
 await event(1,{requirement_id:id(1),entity_type:'GUEST_CASE',entity_id:'case',source_ref:'shared'});
 await event(2,{requirement_id:id(1)});
 await event(3,{entity_type:'GUEST_CASE',entity_id:'case'});
 const all=await rows();
 expect(all.map(r=>r.audit_hash)).toEqual([md5([id(100001),id(100002),id(100003)].join(',')),md5([id(100001),id(100003)].join(',')),md5(id(100001)),md5('')]);
 expect((await capture()).proofs).toHaveLength(4);
});
it.each([
 ['human actor',{actor:'Synthetic human'},true],
 ['system only',{actor:'SYSTEM · source'},false],
 ['system with person',{actor:'SYSTEM',person_id:'synthetic-person'},true],
 ['system with attribution',{actor:'SYSTEM',payload_json:{humanAttribution:{personId:'synthetic'}}},true],
 ['system with actor user',{actor:'SYSTEM',payload_json:{actorUserId:'synthetic'}},true],
 ['empty attribution',{actor:'SYSTEM',payload_json:{humanAttribution:{},actorUserId:null}},false],
 ['explicit JSON null attribution',{actor:'SYSTEM',payload_json:{humanAttribution:null}},true],
 ['empty actor user',{actor:'SYSTEM',payload_json:{actorUserId:''}},true],
] as const)('retains exact existing human predicate: %s',async(_name,extra,human)=>{
 await requirement(db,1,{},false);await event(1,{requirement_id:id(1),...extra});
 expect((await rows())[0].audit_hash).toBe(md5(human?id(100001):''));await capture();
});
it('preserves null links, property isolation, no-event hashes and terminal/lifecycle exclusion',async()=>{
 await requirement(db,1,{guest_case_id:null},false);
 await requirement(db,2,{status:'VERIFIED'},false);await requirement(db,3,{status:'CANCELLED'},false);
 await requirement(db,4,{status:'SUPERSEDED'},false);await requirement(db,5,{},false);
 await requirement(db,6,{property_id:'other'},false);
 await document(db,'requirement-lifecycle-v1',{controls:{[id(5)]:{statusOverride:'VERIFIED'}}});
 await event(1,{requirement_id:null,source_ref:null,entity_type:'GUEST_CASE',entity_id:'unrelated'});
 await event(2,{requirement_id:id(1),property_id:'other'});
 expect((await rows()).map(r=>[r.id,r.audit_hash])).toEqual([[id(1),md5('')]]);await capture();
});
it.each(['source','evidence','verification','assignment','control','obstruction','audit'] as const)('compares all hashes and full proof when %s changes',async kind=>{
 await requirement(db,1,{guest_case_id:'case'},false);await document(db,'house',{operatingDate:day,guestCases:[{id:'case',status:'OPEN'}]});
 const original=(await rows())[0];expect((await capture()).proofs).toHaveLength(1);
 if(kind==='source')await db.query("update houseos_requirements set observation='Changed synthetic physical fact' where id=$1",[id(1)]);
 if(kind==='evidence')await db.query("update houseos_requirements set evidence_ids='[\"new-evidence\"]' where id=$1",[id(1)]);
 if(kind==='verification')await db.query("update houseos_requirements set verification_json='{\"result\":\"CHECKED\"}' where id=$1",[id(1)]);
 if(kind==='assignment')await db.query("update houseos_requirements set assigned_person_id='new-person' where id=$1",[id(1)]);
 if(kind==='control')await document(db,'requirement-lifecycle-v1',{controls:{[id(1)]:{updatedAt:'2026-11-13T00:00:00Z',reason:'new work'}}});
 if(kind==='obstruction')await document(db,'house',{operatingDate:day,guestCases:[{id:'case',status:'OPEN',cleaningObstruction:{requirementId:id(1),status:'BLOCKED'}}]});
 if(kind==='audit')await event(1,{requirement_id:id(1)});
 const changed=(await rows())[0];expect(changed.key_hash).toBe(original.key_hash);
 expect(changed[kind==='source'?'source_hash':kind==='audit'?'audit_hash':'human_hash']).not.toBe(original[kind==='source'?'source_hash':kind==='audit'?'audit_hash':'human_hash']);
 expect((await proofs()).proofs).toEqual([]);
});
it('preserves control timestamps, row hashes, service-day parsing and existing history fields',async()=>{
 await requirement(db,1,{guest_case_id:'case',source_ref:'no-show'},false);
 await document(db,'house',{operatingDate:day,guestCases:[{id:'case',noShow:{checkIn:day},commissioningDisposition:{requirementIds:[id(1)]}}]});
 await document(db,'requirement-lifecycle-v1',{controls:{[id(1)]:{updatedAt:'2026-11-13T00:00:00Z'}}});
 expect((await rows())[0]).toMatchObject({service_day:day,already_history:true});await capture();
 await db.query("update houseos_requirements set updated_at=now(),priority='CRITICAL',deadline='later' where id=$1",[id(1)]);
 await document(db,'requirement-lifecycle-v1',{controls:{[id(1)]:{updatedAt:'2026-11-13T00:05:00Z'}}});
 const p=await proofs();expect(p.proofs).toHaveLength(1);expect(p.proofs[0].controlUpdatedAt).toBe('2026-11-13T00:05:00Z');await rows();
});
it('preserves exact managed-confirmation proof without suppressing changed human work',async()=>{
 const old='a'.repeat(64),next='b'.repeat(64);
 await requirement(db,1,{source:'SYSTEM',source_ref:'dob-capture-current',subject_type:'HOUSE',
  policy_json:{source:'PUBLISHED_STANDARD',standardId:'std-frontdesk-dob-capture',standardVersion:'1',verificationPolicy:'SYSTEM · CLOUDBEDS'},evidence_ids:[old]},false);
 const audit=(fingerprint:string,time:string)=>({event_type:'STANDARD_AUDIT_RECORDED',source:'SYSTEM',source_ref:'std-frontdesk-dob-capture:v1',entity_type:'STANDARD',entity_id:'std-frontdesk-dob-capture',
  actor:'SYSTEM · DOB Three-S',payload_json:{standardId:'std-frontdesk-dob-capture',standardVersion:'1',fingerprint,sourceTimestamp:time,result:'PARTIAL',missing:3}});
 await event(1,audit(old,'old confirmation'));await capture();
 await db.query('update houseos_requirements set evidence_ids=$1::jsonb,updated_at=now() where id=$2',[JSON.stringify([next]),id(1)]);
 await event(2,{...audit(next,'new confirmation'),occurred_at:new Date().toISOString()});
 await rows();expect((await proofs()).proofs).toHaveLength(1);
 await db.query("update houseos_requirements set assigned_person_id='new-human-assignment' where id=$1",[id(1)]);
 await rows();expect((await proofs()).proofs).toEqual([]);
});
it('retains the unchanged saved-PMS window and timestamp proof',async()=>{
 await requirement(db,1,{source_ref:'capacity:'+day,subject_id:'capacity:'+day},false);await capture();
 await db.exec('alter table houseos_shared_documents disable trigger houseos_commissioning_baseline_preservation');
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{baseline,cutoffDay}',to_jsonb(($1::date-1)::text)) where scope=$2",[day,'commissioning-reset-v1:'+PROPERTY]);
 await db.exec('alter table houseos_shared_documents enable trigger houseos_commissioning_baseline_preservation');
 for(const [property,stamp,expected] of [[PROPERTY,'malformed',1],['wrong',new Date().toISOString(),1],[PROPERTY,'2001-01-01T00:00:00Z',1],[PROPERTY,new Date(Date.now()+86400000).toISOString(),1],[PROPERTY,new Date().toISOString(),0]] as const){
  await document(db,'canonical:'+PROPERTY+':pms-today',{propertyId:property,data:{property:{id:property},date:day,asOf:stamp,counts:{housekeepingAvailable:true}},syncedAt:stamp});
  expect((await proofs()).proofs).toHaveLength(expected);
 }
});
it('keeps the complete proof private and rejects cross-property, malformed controls and oversized baselines',async()=>{
 for(const role of ['anon','authenticated','service_role']){
  await db.exec('set role '+role);
  await expect(db.query('select * from houseos_commissioning_baseline_rows($1)',[PROPERTY])).rejects.toThrow(/permission denied/);
  if(role!=='service_role')await expect(db.query('select houseos_current_commissioning_baseline($1)',[PROPERTY])).rejects.toThrow(/permission denied/);
  else expect((await db.query<any>('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).rows[0].v.proofs).toEqual([]);
  await db.exec('reset role');
 }
 await expect(db.query('select houseos_current_commissioning_baseline($1)',['wrong'])).rejects.toThrow(/Property/);
 await requirement(db,1,{},false);await capture();await document(db,'requirement-lifecycle-v1',{controls:[]});
 await expect(db.query('select houseos_current_commissioning_baseline($1)',[PROPERTY])).rejects.toThrow(/unavailable/);
 await document(db,'requirement-lifecycle-v1',{controls:{}});
 await db.exec('alter table houseos_shared_documents disable trigger houseos_commissioning_baseline_preservation');
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{baseline,entries}',(select jsonb_object_agg(n::text,'{}'::jsonb) from generate_series(1,10001)n)) where scope=$1",['commissioning-reset-v1:'+PROPERTY]);
 await db.exec('alter table houseos_shared_documents enable trigger houseos_commissioning_baseline_preservation');
 await expect(db.query('select houseos_current_commissioning_baseline($1)',[PROPERTY])).rejects.toThrow(/unavailable/);
});
it('fails transactionally on source or ACL drift without installing partial changes',async()=>{
 for(const reason of ['body','acl']){
  await db.exec(originalHelper);
  if(reason==='body')await db.exec(originalHelper.replace('with life as','-- synthetic drift\nwith life as'));
  else await db.exec('grant execute on function houseos_commissioning_baseline_rows(text) to authenticated');
  const before=await metadata();await expect(db.exec(proposal)).rejects.toThrow(/differs/);await db.exec('rollback');expect(await metadata()).toEqual(before);
  await db.exec('revoke execute on function houseos_commissioning_baseline_rows(text) from authenticated');await db.exec(originalHelper);await db.exec(proposal);
 }
});
it('restores the exact original helper and proof metadata with the guarded inverse',async()=>{
 await requirement(db,1,{},false);await event(1,{requirement_id:id(1)});await capture();
 const before=await metadata(),expected=await rows(),proof=await proofs();
 await db.exec(sql('database/proposals/commissioning_baseline_read_performance_rollback.sql'));
 expect(await metadata()).toEqual(before.map(x=>x.proname==='houseos_commissioning_baseline_rows'?{...x,hash:'d9fdfa421cc85c580c6bf31e9f2e6073'}:x));
 expect(await rows()).toEqual(expected);expect(await proofs()).toEqual(proof);
 await db.exec(proposal);expect(await metadata()).toEqual(before);
});
it('measures full-row equivalence on a synthetic retained audit population; timings are local only',async()=>{
 await db.exec(`insert into houseos_requirements(id,requirement_key,property_id,source,source_ref,subject_type,subject_id,observation,required_outcome,priority,status,owner_function,policy_json,created_at,updated_at)
 select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'scale-'||n,'${PROPERTY}','CLOUDBEDS','scale-source-'||n,'ROOM','unit-'||n,'synthetic','synthetic','NORMAL','OPEN','Cleaning','{}','2026-01-01','2026-01-01' from generate_series(1,740)n;
 insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,payload_json)
 select ('00000001-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'2026-01-01','${PROPERTY}','SYNTHETIC','HOUSE_OS','scale-source-'||(1+(n%740)),'OTHER','synthetic',('00000000-0000-4000-8000-'||lpad((1+(n%740))::text,12,'0'))::uuid,
 case when n%5=0 then 'Synthetic human' else 'SYSTEM · source' end,'{}' from generate_series(1,20000)n;
 analyze houseos_requirements;analyze houseos_operational_events;`);
 const beforeState=(await db.query<any>("select md5(string_agg(to_jsonb(r)::text,',' order by id)) h from houseos_requirements r")).rows[0].h;
 const measurements:{reader:string;elapsedMs:number;rowCount:number}[]=[];
 for(const reader of ['reference','candidate','candidate','reference','reference','candidate']){
  const start=performance.now();const r=await db.query(`select * from houseos_commissioning_baseline_rows${reader==='reference'?'_reference':''}($1) order by id`,[PROPERTY]);
  measurements.push({reader,elapsedMs:Number((performance.now()-start).toFixed(2)),rowCount:r.rows.length});
 }
 expect(await rows()).toHaveLength(740);expect((await capture()).proofs).toHaveLength(740);
 const afterState=(await db.query<any>("select md5(string_agg(to_jsonb(r)::text,',' order by id)) h from houseos_requirements r")).rows[0].h;expect(afterState).toBe(beforeState);
 console.log('ISOLATED_BASELINE_SQL_TIMINGS '+JSON.stringify({requirements:740,events:20000,measurements}));
},60000);
