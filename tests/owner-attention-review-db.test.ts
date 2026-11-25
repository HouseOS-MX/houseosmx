import {beforeAll,beforeEach,afterAll,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {fixtureDatabase,reset,document,requirement,OWNER,OTHER,PROPERTY,id} from './commissioning-reset-fixture';
let db:PGlite,day:string,versions:any[],metadata:unknown;
const scope='requirement-attention-history-v1:'+PROPERTY,reason='Reviewed source-proven ended daily service';
const query=async<T=any>(sql:string,args:unknown[]=[])=> (await db.query<T>(sql,args)).rows;
const scalar=async(sql:string,args:unknown[]=[])=> (await query(sql,args))[0].v;
const preview=(vs=versions,actor=OWNER)=>scalar('select houseos_preview_owner_attention($1,$2,$3::jsonb,$4) v',[actor,PROPERTY,JSON.stringify(vs),reason]);
const record=(token:string,request=randomUUID(),vs=versions,actor=OWNER)=>scalar('select houseos_record_owner_attention($1,$2,$3::jsonb,$4,$5,$6) v',[actor,PROPERTY,JSON.stringify(vs),request,token,reason]);
const versionRows=async()=>query("select id,to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"updatedAt\",md5(to_jsonb(r)::text) as \"rowHash\" from houseos_requirements r where id=$1",[id(1)]);
const catalogue=()=>query("select proname,pg_get_functiondef(oid) body,proacl::text acl,proconfig from pg_proc where proname like 'houseos_%' and proname not like 'houseos_owner_attention_%' and proname not in('houseos_preview_owner_attention','houseos_record_owner_attention','houseos_read_owner_attention_receipt') order by proname,oid");
beforeAll(async()=>{
 db=await fixtureDatabase();
 await db.exec(readFileSync('database/proposals/commissioning_full_baseline.sql','utf8'));
 await db.exec(readFileSync('tests/fixtures/selected-history-installed-readers.sql','utf8'));
 await db.exec(readFileSync('database/proposals/selected_requirement_attention_history.sql','utf8'));
 await db.exec(readFileSync('database/proposals/selected_requirement_attention_context_performance.sql','utf8'));
 // Retained definition captured before A508, including its earlier approved
 // audit batching. The historical proposal file predates that deployed body.
 await db.exec(readFileSync('tests/fixtures/owner-review-preinstalled-proof-rows.sql','utf8'));
 expect(await scalar("select md5(prosrc) v from pg_proc where proname='houseos_commissioning_baseline_rows'")).toBe('2c068983e5b004fbea92b6adb8b974df');
 // Exact deployed A508 function; no broad synthetic table/role grants.
 await db.exec(readFileSync('tests/fixtures/owner-review-installed-proof-rows.sql','utf8'));
 metadata=await catalogue();await db.exec(readFileSync('database/proposals/owner_proven_ended_attention.sql','utf8'));
 await db.exec(readFileSync('database/proposals/owner_attention_audit_batch.sql','utf8'));
},30000);
afterAll(async()=>{if(db)await db.close();});
beforeEach(async()=>{
 await db.exec('truncate houseos_shared_documents,houseos_requirements,houseos_operational_events,houseos_users cascade');await reset(db);
 day=await scalar("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') v");
 const now=await scalar("select to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') v");
 await document(db,'house',{operatingDate:day,rooms:{SAFE:'READY'},roomControls:{},tasks:[],developmentTaskArchive:[],guestCases:[]});
 await document(db,'tools',{standards:[],maintenanceTickets:[]});await document(db,'access',{assignments:{}});
 await document(db,'canonical:'+PROPERTY+':pms-today',{schemaVersion:1,propertyId:PROPERTY,domain:'pms-today',source:'CLOUDBEDS_PMS',syncedAt:now,data:{ok:true,property:{id:PROPERTY},date:day,asOf:now,counts:{housekeepingAvailable:true},housekeeping:[{roomID:'unit-1',roomBlocked:false,roomOccupied:true}]}});
 await requirement(db,1,{priority:'HIGH'});await requirement(db,2,{source:'MAINTENANCE',maintenance_id:'kept',subject_type:'MAINTENANCE'});
 versions=await versionRows();
});
it('preserves every deployed legacy function/ACL/config and exposes only four backend entrypoints',async()=>{
 expect(await catalogue()).toEqual(metadata);
 const rows=await query("select proname,prosecdef,proconfig,has_function_privilege('anon',oid,'execute') anon,has_function_privilege('authenticated',oid,'execute') authenticated,has_function_privilege('service_role',oid,'execute') service from pg_proc where proname like 'houseos_owner_attention_%' or proname in('houseos_preview_owner_attention','houseos_record_owner_attention','houseos_read_owner_attention_receipt')");
 expect(rows).toHaveLength(7);expect(rows.every(r=>!r.anon&&!r.authenticated)).toBe(true);expect(rows.filter(r=>r.service).map(r=>r.proname).sort()).toEqual(['houseos_owner_attention_versions','houseos_preview_owner_attention','houseos_read_owner_attention_receipt','houseos_record_owner_attention']);
});
it('records nested administrative history atomically, preserves all work/sources/Maintenance and leaves the old reader unchanged',async()=>{
 // Existing deployments already have fixed-selection history. Seed a distinct
 // synthetic old receipt/document through its original same-transaction trigger.
 await requirement(db,3);const priorRequest=randomUUID();
 const b=(await query('select * from houseos_commissioning_baseline_rows($1) where id=$2',[PROPERTY,id(3)]))[0];
 const oldEntry={id:id(3),keyHash:b.key_hash,sourceHash:b.source_hash,humanHash:b.human_hash,auditHash:b.audit_hash,serviceDay:b.service_day,contextHash:await scalar('select houseos_attention_context($1) v',[id(3)]),recordedOperatingDate:day};
 const oldState={schemaVersion:1,propertyId:PROPERTY,entries:{[priorRequest+':'+id(3)]:oldEntry},lastReceipt:{requestId:priorRequest}};
 await db.transaction(async tx=>{await tx.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,payload_json) values($1::uuid,now(),$2,'REQUIREMENT_ATTENTION_HISTORY_RECORDED','HOUSE_OS','REQUIREMENT_ATTENTION_HISTORY',$1::uuid::text,'Synthetic prior Owner',jsonb_build_object('operation','SELECTED_ATTENTION_HISTORY','documentHash',md5($3::jsonb::text)))",[priorRequest,PROPERTY,JSON.stringify(oldState)]);await tx.query('insert into houseos_shared_documents values($1,1,$2::jsonb,now(),\'Synthetic prior Owner\')',[scope,JSON.stringify(oldState)]);});
 const before=await query('select * from houseos_requirements order by id'),docs=await query('select * from houseos_shared_documents where scope<>$1 order by scope',[scope]),old=await scalar('select houseos_current_commissioning_baseline($1) v',[PROPERTY]);
 const p=await preview();expect(p).toMatchObject({available:true,archiveCount:1,alreadyVerifiedSkipped:0});const request=randomUUID(),r=await record(p.token,request);
 expect(r).toMatchObject({operation:'ARCHIVE_SELECTED_ATTENTION',selectedCount:1,archivedCount:1,alreadyVerifiedSkipped:0,removed:0});expect(await query('select * from houseos_requirements order by id')).toEqual(before);
 expect(await query('select * from houseos_shared_documents where scope<>$1 order by scope',[scope])).toEqual(docs);
 const doc=(await query('select state_json from houseos_shared_documents where scope=$1',[scope]))[0].state_json,entry=Object.values(doc.entries).find((v:any)=>v.kind==='OWNER_PROVEN_ENDED_V1') as any;
 expect(doc.entries[priorRequest+':'+id(3)]).toEqual(oldEntry);
 expect(Object.keys(entry).sort()).toEqual(['kind','recordedAt','requestId','reviewProof']);expect(entry.kind).toBe('OWNER_PROVEN_ENDED_V1');expect(entry.reviewProof.id).toBe(id(1));expect(entry.id).toBeUndefined();
 expect(await scalar('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).toEqual(old);
 const event=(await query('select payload_json,xmin::text from houseos_operational_events where id=$1',[request]))[0];expect(event.payload_json.clientReceipt).toEqual(r);expect(await scalar('select md5(state_json::text) v from houseos_shared_documents where scope=$1',[scope])).toBe(event.payload_json.documentHash);
 expect((await scalar('select houseos_read_owner_attention_receipt($1,$2,$3) v',[OWNER,PROPERTY,request])).receipt).toEqual(r);
});
it('recovers the same request exactly once after source expiry or a later changed source',async()=>{
 const p=await preview(),request=randomUUID(),r=await record(p.token,request);
 await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{syncedAt}','\"2000-01-01T00:00:00Z\"') where scope=$1",['canonical:'+PROPERTY+':pms-today']);
 expect(await record(p.token,request)).toEqual(r);expect((await query('select * from houseos_operational_events where id=$1',[request]))).toHaveLength(1);
});
it.each(['current','future','started','assigned','evidence','verification','control','null-control','physical-block','unknown-room','task','archive-task','incoming-link','human-audit','maintenance','wrong-property','source-expired','source-missing','bad-source-clock','bad-house-date'])('protects %s without an administrative write',async kind=>{
 if(kind==='current'||kind==='future')await query("update houseos_requirements set source_ref='stayover:r:unit-1:'||$1 where id=$2",[kind==='current'?day:'2099-12-31',id(1)]);
 if(kind==='started')await query("update houseos_requirements set status='IN_PROGRESS' where id=$1",[id(1)]);
 if(kind==='assigned')await query("update houseos_requirements set assigned_person_id='human' where id=$1",[id(1)]);
 if(kind==='evidence')await query("update houseos_requirements set evidence_ids='[\"proof\"]' where id=$1",[id(1)]);
 if(kind==='verification')await query("update houseos_requirements set verification_json='{}' where id=$1",[id(1)]);
 if(kind==='control'||kind==='null-control')await document(db,'requirement-lifecycle-v1',{controls:{[id(1)]:kind==='control'?{firstActionAt:new Date().toISOString()}:null}},2);
 if(kind==='physical-block'||kind==='unknown-room')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{rooms,SAFE}',to_jsonb($1::text)) where scope='house'",[kind==='physical-block'?'BLOCKED':'UNKNOWN']);
 if(kind==='task'||kind==='archive-task')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,$1::text[],$2::jsonb) where scope='house'",[kind==='task'?['tasks']:['developmentTaskArchive'],JSON.stringify(kind==='task'?[{requirementId:id(1),status:'OPEN'}]:[{tasks:[{requirementId:id(1),status:'VERIFIED'}]}])]);
 if(kind==='incoming-link')await query('update houseos_requirements set related_requirement_ids=$1::jsonb where id=$2',[JSON.stringify([id(1)]),id(2)]);
 if(kind==='human-audit')await query("insert into houseos_operational_events values($1,now(),$2,'REQUIREMENT_UPDATED','HOUSE_OS',null,'REQUIREMENT',$3::uuid::text,$3::uuid,null,'Synthetic human',null,'{}')",[randomUUID(),PROPERTY,id(1)]);
 if(kind==='maintenance')await query("update houseos_requirements set maintenance_id='kept' where id=$1",[id(1)]);
 if(kind==='wrong-property')await query("update houseos_requirements set property_id='other' where id=$1",[id(1)]);
 if(kind==='source-expired'||kind==='bad-source-clock')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{syncedAt}',to_jsonb($1::text)) where scope=$2",[kind==='source-expired'?'2000-01-01T00:00:00Z':'2099-01-01T00:00:00Z','canonical:'+PROPERTY+':pms-today']);
 if(kind==='source-missing')await query('delete from houseos_shared_documents where scope=$1',['canonical:'+PROPERTY+':pms-today']);
 if(kind==='bad-house-date')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{operatingDate}','\"2000-01-01\"') where scope='house'");
 versions=await versionRows();const p=await preview();expect(p.available).toBe(false);expect((await record(p.token)).conflict).toBe(true);expect(await query('select * from houseos_shared_documents where scope=$1',[scope])).toHaveLength(0);
});
it('binds reason, exact versions and source CAS; reopening VERIFIED work does not become a skip',async()=>{
 const p=await preview();await query("update houseos_requirements set status='VERIFIED' where id=$1",[id(1)]);expect((await record(p.token)).conflict).toBe(true);
 const verified=await preview();expect(verified).toMatchObject({available:true,archiveCount:0,alreadyVerifiedSkipped:1});await query("update houseos_requirements set status='OPEN' where id=$1",[id(1)]);expect((await record(verified.token)).conflict).toBe(true);
 const repreview=await preview();await query("update houseos_shared_documents set revision=revision+1 where scope='house'");expect((await record(repreview.token)).conflict).toBe(true);
});
it('records truthful all-verified no-action without an empty history document',async()=>{
 await query("update houseos_requirements set status='VERIFIED' where id=$1",[id(1)]);const p=await preview(),request=randomUUID(),r=await record(p.token,request);
 expect(r).toMatchObject({archivedCount:0,alreadyVerifiedSkipped:1,removed:0});expect(await query('select * from houseos_shared_documents where scope=$1',[scope])).toHaveLength(0);expect(await record(p.token,request)).toEqual(r);
});
it('does not interpret an earlier archive as clearance after new work or physical facts',async()=>{
 const p=await preview();await record(p.token);expect((await scalar('select houseos_owner_attention_versions($1,$2,$3::uuid[]) v',[OWNER,PROPERTY,[id(1)]])).rows[0].archived).toBe(true);
 await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{rooms,SAFE}','\"BLOCKED\"'),revision=revision+1 where scope='house'");const now=await scalar('select houseos_owner_attention_versions($1,$2,$3::uuid[]) v',[OWNER,PROPERTY,[id(1)]]);expect(now.rows[0]).toMatchObject({archived:false,qualification:'PHYSICAL_OR_MATERIAL_PROTECTED'});
});
it.each(['not-owner','revoked','wrong-scope','revoked-after-preview'])('fails closed for %s authority and does not widen direct table/private-helper access',async kind=>{
 const p=await preview();if(kind==='not-owner'){await expect(preview(versions,OTHER)).rejects.toThrow(/Owner/);return;}
 await document(db,'access',{assignments:{[OWNER]:{userId:OWNER,permissions:kind==='wrong-scope'?'ALL':[],properties:kind==='wrong-scope'?['other']:'ALL'}}},2);
 await expect(kind==='revoked-after-preview'?record(p.token):preview()).rejects.toThrow(/access/);
 await db.exec('set role anon');try{await expect(query('select * from houseos_requirements')).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role');}
 await db.exec('set role service_role');try{await expect(query('select houseos_owner_attention_snapshot($1,$2::jsonb)',[PROPERTY,JSON.stringify(versions)])).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role');}
});
it('allows a second existing qualified Owner without claiming Mario-only exclusivity',async()=>{
 const second='33333333-3333-4333-8333-333333333333';await query("insert into houseos_users values($1,'Synthetic second Owner','Owner',true)",[second]);expect((await preview(versions,second)).available).toBe(true);
});
it.each(['room-control','malformed-room-control','unknown-audit-payload','material-case','unconfirmed-original-clock','malformed-archive'])('retains %s evidence instead of treating it as ended clearance',async kind=>{
 if(kind==='room-control'||kind==='malformed-room-control')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{roomControls}',$1::jsonb) where scope='house'",[JSON.stringify({SAFE:kind==='room-control'?{status:'SPECIAL_HOLD'}:null})]);
 if(kind==='unknown-audit-payload')await query("update houseos_operational_events set payload_json='{\"unknownNewEvidence\":true}' where requirement_id=$1",[id(1)]);
 if(kind==='material-case')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{guestCases}','[{\"id\":\"synthetic-hold\",\"roomId\":\"SAFE\",\"status\":\"OPEN\",\"containment\":true}]') where scope='house'");
 if(kind==='unconfirmed-original-clock')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{data,asOf}','\"2000-01-01T00:00:00Z\"') where scope=$1",['canonical:'+PROPERTY+':pms-today']);
 if(kind==='malformed-archive')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{developmentTaskArchive}','[{\"tasks\":null}]') where scope='house'");
 expect((await preview()).available).toBe(false);
});
it('makes partial verified skips truthful and recovers the immutable original receipt',async()=>{
 await requirement(db,4,{source_ref:'stayover:r4:unit-1:2026-10-01'});versions.push(...await query("select id,to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"updatedAt\",md5(to_jsonb(r)::text) as \"rowHash\" from houseos_requirements r where id=$1",[id(4)]));
 await query("update houseos_requirements set status='VERIFIED' where id=$1",[id(4)]);const p=await preview(),request=randomUUID(),r=await record(p.token,request);
 expect(r).toMatchObject({selectedCount:2,archivedCount:1,alreadyVerifiedSkipped:1,removed:0});const doc=(await query('select state_json from houseos_shared_documents where scope=$1',[scope]))[0].state_json;expect(Object.values(doc.entries)).toHaveLength(1);expect((Object.values(doc.entries)[0] as any).reviewProof.id).toBe(id(1));expect(await record(p.token,request)).toEqual(r);
});
it('another authorized Owner sees the same recorded history without adopting the original command or changing work',async()=>{
 const request=randomUUID(),p=await preview();await record(p.token,request);const second='33333333-3333-4333-8333-333333333333';await query("insert into houseos_users values($1,'Synthetic second Owner','Owner',true)",[second]);
 expect((await scalar('select houseos_owner_attention_versions($1,$2,$3::uuid[]) v',[second,PROPERTY,[id(1)]])).rows[0].archived).toBe(true);expect((await scalar('select houseos_read_owner_attention_receipt($1,$2,$3) v',[second,PROPERTY,request])).receipt).toBe(null);expect((await query('select status from houseos_requirements where id=$1',[id(1)]))[0].status).toBe('OPEN');
});
it('rolls back the audit and history together when the history write fails',async()=>{
 const p=await preview(),request=randomUUID();await db.exec("create function fixture_reject_owner_history() returns trigger language plpgsql as $$begin raise exception 'Synthetic history storage failure';end;$$;create trigger fixture_reject_owner_history before insert or update on houseos_shared_documents for each row when(new.scope like 'requirement-attention-history-v1:%') execute function fixture_reject_owner_history();");
 try{await expect(record(p.token,request)).rejects.toThrow(/Synthetic history storage failure/);}finally{await db.exec('drop trigger fixture_reject_owner_history on houseos_shared_documents;drop function fixture_reject_owner_history()');}
 expect(await query('select id from houseos_operational_events where id=$1',[request])).toHaveLength(0);expect(await query('select scope from houseos_shared_documents where scope=$1',[scope])).toHaveLength(0);expect((await query('select status from houseos_requirements where id=$1',[id(1)]))[0].status).toBe('OPEN');
});
it('guarded rollback disables only the four new backend entrypoints and preserves receipts, legacy definitions and work',async()=>{
 const request=randomUUID(),p=await preview();await record(p.token,request);const work=await query('select * from houseos_requirements order by id'),documents=await query('select * from houseos_shared_documents order by scope'),events=await query('select * from houseos_operational_events order by id');
 try{await db.exec(readFileSync('database/proposals/owner_attention_audit_batch_rollback.sql','utf8'));await db.exec(readFileSync('database/proposals/owner_proven_ended_attention_rollback.sql','utf8'));const permissions=await query("select has_function_privilege('service_role',oid,'execute') allowed from pg_proc where proname in('houseos_owner_attention_versions','houseos_preview_owner_attention','houseos_record_owner_attention','houseos_read_owner_attention_receipt')");expect(permissions).toHaveLength(4);expect(permissions.every(p=>!p.allowed)).toBe(true);expect(await catalogue()).toEqual(metadata);expect(await query('select * from houseos_requirements order by id')).toEqual(work);expect(await query('select * from houseos_shared_documents order by scope')).toEqual(documents);expect(await query('select * from houseos_operational_events order by id')).toEqual(events);
 }finally{await db.exec('grant execute on function houseos_owner_attention_versions(uuid,text,uuid[]),houseos_preview_owner_attention(uuid,text,jsonb,text),houseos_record_owner_attention(uuid,text,jsonb,uuid,text,text),houseos_read_owner_attention_receipt(uuid,text,uuid) to service_role');await db.exec(readFileSync('database/proposals/owner_attention_audit_batch.sql','utf8'));}
});

it('keeps complete snapshot, context and token inputs identical while batching exact audit matches once',async()=>{
 const original=readFileSync('database/proposals/owner_proven_ended_attention.sql','utf8').match(/create function public\.houseos_owner_attention_snapshot\(p_property text,p_versions jsonb\)[\s\S]*?end;\$\$;/)![0];
 await db.exec(original.replace('houseos_owner_attention_snapshot(', 'houseos_owner_attention_snapshot_reference('));
 await db.exec('revoke all on function houseos_owner_attention_snapshot_reference(text,jsonb) from public,anon,authenticated,service_role');
 try{
  for(let n=3;n<=81;n++)await requirement(db,n,{source_ref:'stayover:shared:unit-1:2026-10-01'});
  await query("update houseos_requirements set source_ref='stayover:shared:unit-1:2026-10-01' where id=$1",[id(1)]);
  const shared='stayover:shared:unit-1:2026-10-01';
  for(const [property,requirementId,sourceRef,payload] of [
   [PROPERTY,id(1),null,{unknownNewEvidence:true}],
   [PROPERTY,null,shared,{status:'OPEN'}],
   [PROPERTY,id(3),shared,{assignedPersonId:'synthetic-person'}],
   ['other',id(1),shared,{mustNotLeak:true}],
   [PROPERTY,id(2),'unrelated',{mustNotMatch:true}],
  ] as const)await query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,requirement_id,source_ref,actor,payload_json) values($1,now(),$2,'REQUIREMENT_UPDATED','HOUSE_OS','REQUIREMENT','synthetic',$3,$4,'Synthetic human',$5::jsonb)",[randomUUID(),property,requirementId,sourceRef,JSON.stringify(payload)]);
  const vs=await query("select id,to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"updatedAt\",md5(to_jsonb(r)::text) as \"rowHash\" from houseos_requirements r where id<>$1 order by id",[id(2)]);
  expect(vs).toHaveLength(80);
  const before=await scalar('select houseos_owner_attention_snapshot_reference($1,$2::jsonb) v',[PROPERTY,JSON.stringify(vs)]),after=await scalar('select houseos_owner_attention_snapshot($1,$2::jsonb) v',[PROPERTY,JSON.stringify(vs)]);
  expect(after).toEqual(before);expect(after.rows).toHaveLength(80);expect(after.rows.every((r:any)=>r.qualification==='HUMAN_OR_ORIGIN_PROTECTED')).toBe(true);
  const permissions=await query("select proacl::text acl,proconfig,prosecdef,pg_get_userbyid(proowner) owner from pg_proc where oid='houseos_owner_attention_snapshot(text,jsonb)'::regprocedure");
  const work=await query('select * from houseos_requirements order by id'),events=await query('select * from houseos_operational_events order by id'),documents=await query('select * from houseos_shared_documents order by scope');
  await db.exec(readFileSync('database/proposals/owner_attention_audit_batch_rollback.sql','utf8'));
  expect(await scalar("select md5(prosrc) v from pg_proc where oid='houseos_owner_attention_snapshot(text,jsonb)'::regprocedure")).toBe('e5212c78b58a4de0aa1c5b9738e49aab');
  expect(await query("select proacl::text acl,proconfig,prosecdef,pg_get_userbyid(proowner) owner from pg_proc where oid='houseos_owner_attention_snapshot(text,jsonb)'::regprocedure")).toEqual(permissions);
  expect(await query('select * from houseos_requirements order by id')).toEqual(work);expect(await query('select * from houseos_operational_events order by id')).toEqual(events);expect(await query('select * from houseos_shared_documents order by scope')).toEqual(documents);
  await db.exec(readFileSync('database/proposals/owner_attention_audit_batch.sql','utf8'));
 }finally{await db.exec('drop function houseos_owner_attention_snapshot_reference(text,jsonb)');}
});

it('refuses an unexpected snapshot body without replacing it or changing any ACL',async()=>{
 // Applying the forward migration twice must stop at its installed-body guard.
 const before=await query("select pg_get_functiondef(oid) body,proacl::text acl from pg_proc where oid='houseos_owner_attention_snapshot(text,jsonb)'::regprocedure");
 await expect(db.exec(readFileSync('database/proposals/owner_attention_audit_batch.sql','utf8'))).rejects.toThrow(/differs/);
 await db.exec('rollback');expect(await query("select pg_get_functiondef(oid) body,proacl::text acl from pg_proc where oid='houseos_owner_attention_snapshot(text,jsonb)'::regprocedure")).toEqual(before);
});

it.each(['live-task-id','archive-task-id','task-source-ref','task-requirement-id','cross-field-requirement-id','archive-cross-field-requirement-id','cross-row-id-source-alias','unrelated-prefix','missing-house','missing-lifecycle','missing-tools','malformed-task','duplicate-physical'])('preserves complete original snapshot semantics for %s',async kind=>{
 const original=readFileSync('database/proposals/owner_proven_ended_attention.sql','utf8').match(/create function public\.houseos_owner_attention_snapshot\(p_property text,p_versions jsonb\)[\s\S]*?end;\$\$;/)![0];
 await db.exec(original.replace('houseos_owner_attention_snapshot(', 'houseos_owner_attention_snapshot_reference('));
 await db.exec('revoke all on function houseos_owner_attention_snapshot_reference(text,jsonb) from public,anon,authenticated,service_role');
 try{
  if(kind.startsWith('missing-'))await query('delete from houseos_shared_documents where scope=$1',[kind==='missing-house'?'house':kind==='missing-lifecycle'?'requirement-lifecycle-v1':'tools']);
  else if(kind==='duplicate-physical')await query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{data,housekeeping}',(state_json->'data'->'housekeeping')||(state_json->'data'->'housekeeping')) where scope=$1",['canonical:'+PROPERTY+':pms-today']);
  else{
   if(kind==='cross-row-id-source-alias'){await requirement(db,4,{source_ref:id(1)});versions.push(...await query("select id,to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"updatedAt\",md5(to_jsonb(r)::text) as \"rowHash\" from houseos_requirements r where id=$1",[id(4)]));}
   const task=kind==='malformed-task'?null:kind==='task-source-ref'?{sourceRef:'stayover:reservation-1:unit-1:2026-10-01'}:kind.includes('cross-field-requirement-id')?{requirementId:'stayover:reservation-1:unit-1:2026-10-01'}:['task-requirement-id','cross-row-id-source-alias'].includes(kind)?{requirementId:id(1)}:{id:(kind==='unrelated-prefix'?'not-requirement:':'requirement:')+id(1)+':step:with:colons'};
   const archive=kind.startsWith('archive-');
   await query("update houseos_shared_documents set state_json=jsonb_set(state_json,$1::text[],$2::jsonb) where scope='house'",[archive?['developmentTaskArchive']:['tasks'],JSON.stringify(archive?[{tasks:[task]}]:[task])]);
  }
  if(kind==='duplicate-physical'){
   await expect(scalar('select houseos_owner_attention_snapshot_reference($1,$2::jsonb) v',[PROPERTY,JSON.stringify(versions)])).rejects.toThrow(/more than one row/);
   await expect(scalar('select houseos_owner_attention_snapshot($1,$2::jsonb) v',[PROPERTY,JSON.stringify(versions)])).rejects.toThrow(/more than one row/);
  }else{
   const before=await scalar('select houseos_owner_attention_snapshot_reference($1,$2::jsonb) v',[PROPERTY,JSON.stringify(versions)]),after=await scalar('select houseos_owner_attention_snapshot($1,$2::jsonb) v',[PROPERTY,JSON.stringify(versions)]);
   expect(after).toEqual(before);
   if(['live-task-id','archive-task-id','task-source-ref','task-requirement-id','cross-row-id-source-alias'].includes(kind))expect(after.rows[0].qualification).toBe('HUMAN_OR_LINKED_WORK_PROTECTED');
   if(['unrelated-prefix','cross-field-requirement-id','archive-cross-field-requirement-id'].includes(kind))expect(after.rows[0].qualification).toBe('PROVEN_ENDED');
   if(kind.startsWith('missing-'))expect(after.sourceValid).toBe(false);
  }
 }finally{await db.exec('drop function houseos_owner_attention_snapshot_reference(text,jsonb)');}
});
