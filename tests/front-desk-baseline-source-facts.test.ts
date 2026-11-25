import {beforeAll,afterAll,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {fixtureDatabase,document,preview,execute,PROPERTY,id} from './commissioning-reset-fixture';
import type {PGlite} from '@electric-sql/pglite';
let db:PGlite;
const read=(path:string)=>readFileSync(path,'utf8').replace(/\r\n/g,'\n');
const original=read('tests/fixtures/front-desk-installed-baseline-rows.sql');
const proposal=read('database/proposals/front_desk_baseline_source_facts_performance.sql');
const compareRows=async()=>{
 const before=(await db.query('select * from fixture_original_rows($1) order by id',[PROPERTY])).rows;
 const after=(await db.query('select * from houseos_commissioning_baseline_rows($1) order by id',[PROPERTY])).rows;
 expect(after).toEqual(before);return after;
};
async function isolated(run:()=>Promise<void>){await db.exec('begin');try{await run()}finally{await db.exec('rollback')}}
beforeAll(async()=>{
 db=await fixtureDatabase();await db.exec(read('database/proposals/commissioning_full_baseline.sql'));
 await db.exec(read('tests/fixtures/selected-history-installed-readers.sql'));await db.exec(original);
 const reader=read('tests/fixtures/front-desk-installed-baseline-reader.sql');
 await db.exec(reader);
 await db.exec(reader.replace('public.houseos_current_commissioning_baseline(', 'public.fixture_original_proof(').replaceAll('public.houseos_commissioning_baseline_rows(p_property)','public.fixture_original_rows(p_property)'));
 await db.exec(original.replace('public.houseos_commissioning_baseline_rows(p_property','public.fixture_original_rows(p_property'));
 await db.exec("create index fixture_human_req on houseos_operational_events(requirement_id,id) where actor not like 'SYSTEM%' or person_id is not null or coalesce(payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or payload_json->>'actorUserId' is not null; create index fixture_human_source on houseos_operational_events using hash(source_ref) where actor not like 'SYSTEM%' or person_id is not null or coalesce(payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or payload_json->>'actorUserId' is not null;");
 const day=(await db.query<{d:string}>("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') d")).rows[0].d;
 await document(db,'house',{operatingDate:day,guestCases:Array.from({length:1093},(_,i)=>({id:'case-'+i,noShow:{checkIn:'2026-11-20'},status:'OPEN',cleaningObstruction:i%20===0?{requirementId:id(i+1)}:undefined,commissioningDisposition:{requirementIds:{[id(i+1)]:true}}}))});
 await document(db,'tools',{calendarEvents:Array.from({length:168},(_,i)=>({id:'event-'+i,date:'2026-11-20'}))});
 await db.exec("insert into houseos_requirements(id,requirement_key,property_id,source,source_ref,subject_type,subject_id,observation,required_outcome,priority,status,owner_function,guest_case_id,event_id,policy_json,evidence_ids,created_at,updated_at,related_requirement_ids) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'synthetic-'||n,'8335835769864192','GUEST','source-'||n,'GUEST_CASE','case-'||(n%1093),'Synthetic','Synthetic','NORMAL','OPEN','Front Desk','case-'||(n%1093),'event-'||(n%168),'{}','[]','2026-11-20','2026-11-20','[]' from generate_series(1,1773)n");
 await db.exec("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,payload_json) select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,now(),case when n%19=0 then 'other-property' else '8335835769864192' end,'SYNTHETIC','SYSTEM','source-'||(n%1773+1),'GUEST_CASE','case-'||(n%1093),('00000000-0000-4000-8000-'||lpad((n%1773+1)::text,12,'0'))::uuid,case when n%100=0 then 'Synthetic human' else 'SYSTEM Synthetic' end,case when n%211=0 then '{\"actorUserId\":\"synthetic\"}'::jsonb else '{}'::jsonb end from generate_series(1,200000)n");
 await db.exec('analyze houseos_requirements;analyze houseos_operational_events;');
 await db.exec('revoke all on function public.houseos_commissioning_baseline_rows(text) from public,anon,authenticated,service_role;');
 await db.exec(proposal);
},60000);
afterAll(()=>db?.close());
it('preserves every original hash and field at representative source sizes and measured local cost',async()=>{
 const at=performance.now(),before=(await db.query('select * from fixture_original_rows($1) order by id',[PROPERTY])).rows,beforeMs=performance.now()-at;
 const next=performance.now(),after=(await db.query('select * from houseos_commissioning_baseline_rows($1) order by id',[PROPERTY])).rows,afterMs=performance.now()-next;
 expect(after).toEqual(before);expect(after).toHaveLength(1773);
 console.warn(JSON.stringify({evidence:'ISOLATED_POSTGRES_SYNTHETIC_NOT_PRODUCTION',requirements:1773,sourceCases:1093,calendarEvents:168,auditEvents:200000,beforeMs,afterMs,exactEquality:true}));
},60000);
it('preserves current proof output, original dated hashes and classifications when facts or human evidence change',async()=>isolated(async()=>{
 await execute(db,(await preview(db)).token);
 const compareProof=async()=>{
  const before=(await db.query<{v:any}>('select fixture_original_proof($1) v',[PROPERTY])).rows[0].v;
  const after=(await db.query<{v:any}>('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).rows[0].v;
  expect(after).toEqual(before);return after.proofs;
 };
 expect(await compareProof()).toHaveLength(1773);
 await db.query("update houseos_requirements set observation='Changed source',updated_at=now() where id=$1",[id(1)]);
 await db.query("update houseos_requirements set evidence_ids='[\"genuine-new-evidence\"]',updated_at=now() where id=$1",[id(2)]);
 await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,payload_json) values('20000000-0000-4000-8000-000000000001',now(),$1,'SYNTHETIC','GUEST','source-3','GUEST_CASE','case-3',$2,'Synthetic actual human','{}')",[PROPERTY,id(3)]);
 const after=await compareProof();for(const n of [1,2,3,1096])expect(after.map((x:any)=>x.id)).not.toContain(id(n));expect(after).toHaveLength(1769);
 await compareRows();
}),30000);
it('preserves missing/null facts, real false history and effective terminal-state exclusions',async()=>isolated(async()=>{
 await document(db,'house',{guestCases:[null,{id:'case-1',noShow:null,commissioningDisposition:{requirementIds:null}}]});
 await document(db,'tools',{calendarEvents:[{id:'event-1',date:null}]});
 await document(db,'requirement-lifecycle-v1',{controls:{[id(4)]:{statusOverride:'VERIFIED'}}});
 await db.query("update houseos_requirements set status='CANCELLED' where id=$1",[id(5)]);
 const rows=await compareRows();expect(rows).toHaveLength(1771);
 expect(rows.find((x:any)=>x.id===id(1))).toMatchObject({service_day:null,already_history:false});
}),30000);
it('does not evaluate an unused malformed event array when a linked case already establishes the service date',async()=>isolated(async()=>{
 await document(db,'tools',{calendarEvents:{malformed:true}});
 expect(await compareRows()).toHaveLength(1773);
}),30000);
it('an empty active population does not newly evaluate malformed unused source arrays',async()=>isolated(async()=>{
 await db.exec("update houseos_requirements set status='VERIFIED'");
 await document(db,'house',{guestCases:{malformed:true}});
 await document(db,'tools',{calendarEvents:{malformed:true}});
 expect(await compareRows()).toHaveLength(0);
}),30000);
it.each(['case','event'] as const)('retains duplicate linked %s rejection rather than merging or choosing a record',async kind=>isolated(async()=>{
 await document(db,kind==='case'?'house':'tools',kind==='case'?{guestCases:[{id:'case-1'},{id:'case-1'}]}:{calendarEvents:[{id:'event-1'},{id:'event-1'}]});
 if(kind==='event')await document(db,'house',{guestCases:[]}); // Reach the original lazy event-date fallback.
 // Each error runs behind a savepoint so both real SQL functions are exercised.
 for(const name of ['fixture_original_rows','houseos_commissioning_baseline_rows']){
  await db.exec('savepoint check_duplicate');
  await expect(db.query('select * from '+name+'($1)',[PROPERTY])).rejects.toMatchObject({code:'21000'});
  await db.exec('rollback to savepoint check_duplicate');
 }
}),30000);
it('preserves private execution ACL, stable definer/search path and property enforcement; proof is read-only',async()=>{
 const meta=(await db.query<any>("select proacl::text acl,provolatile,prosecdef,proconfig from pg_proc where oid='houseos_commissioning_baseline_rows(text)'::regprocedure")).rows[0];
 expect(meta).toMatchObject({provolatile:'s',prosecdef:true,proconfig:['search_path=pg_catalog, public']});expect(meta.acl).toBe('{postgres=X/postgres}');
 await db.exec('set role service_role');
 await expect(db.query('select * from houseos_commissioning_baseline_rows($1)',[PROPERTY])).rejects.toThrow('permission denied');
 await expect(db.query('select houseos_current_commissioning_baseline($1)',['other-property'])).rejects.toThrow('Property access required');
 await db.exec('reset role');
 await db.exec('begin read only');try{expect((await db.query<any>('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).rows[0].v.proofs).toEqual([])}finally{await db.exec('rollback')}
});
it('rejects unexpected installed definitions and restores the exact original function with the bounded rollback',async()=>{
 const meta=async()=>(await db.query<any>("select md5(prosrc) hash,proacl::text acl,proconfig from pg_proc where oid='houseos_commissioning_baseline_rows(text)'::regprocedure")).rows[0];
 const optimized=await meta();expect(optimized.hash).toBe('92596e38333bfa54407cc342d6066f74');
 await expect(db.exec(proposal)).rejects.toThrow('Installed baseline rows differ');await db.exec('rollback');
 expect(await meta()).toEqual(optimized);
 await db.exec(read('database/proposals/front_desk_baseline_source_facts_rollback.sql'));
 expect(await meta()).toEqual({...optimized,hash:'2c068983e5b004fbea92b6adb8b974df'});
 expect((await db.query<any>("select pg_get_functiondef('houseos_commissioning_baseline_rows(text)'::regprocedure) def")).rows[0].def).toBe(original);
 await db.exec(proposal);expect(await meta()).toEqual(optimized);
},30000);
