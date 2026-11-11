import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {fixtureDatabase,reset,requirement,document,preview,execute,id,OWNER,OTHER,PROPERTY} from './commissioning-reset-fixture';
import {commissioningCutoff,obsoleteCommissioningCandidate} from '@/domain/commissioning-reset';
let db:PGlite;beforeAll(async()=>{db=await fixtureDatabase();},30000);beforeEach(()=>reset(db));afterAll(()=>db?.close());
const count=async(table:string,where='true')=>(await db.query<{n:number}>('select count(*)::int n from '+table+' where '+where)).rows[0].n;
describe('repeatable commissioning reset contract',()=>{
 it('previews privately, removes only obsolete derived work, and leaves sources and immutable audit intact',async()=>{
  await requirement(db,1);await requirement(db,2,{source_ref:'stayover:r:u:2026-11-10'});await requirement(db,3,{source:'GUEST',guest_case_id:'genuine-case'});await requirement(db,4,{status:'VERIFIED'});
  const sources=(await db.query('select * from houseos_shared_documents order by scope')).rows,events=(await db.query('select * from houseos_operational_events order by id')).rows;
  const p=await preview(db);expect(p).toMatchObject({available:true,candidates:1,eligible:1,complete:true,cutoffDay:'2026-11-10'});expect(p.ids).toBeUndefined();expect(JSON.stringify(p)).not.toContain('PRIVATE');
  const result=await execute(db,p.token);expect(result.removed).toBe(1);expect(await count('houseos_requirements')).toBe(3);
  expect((await db.query("select * from houseos_shared_documents where scope not like 'commissioning-reset-v1:%' order by scope")).rows).toEqual(sources);
  expect((await db.query("select * from houseos_operational_events where event_type<>'COMMISSIONING_RESET' order by id")).rows).toEqual(events);
  expect((await preview(db,OWNER,result.requestId)).receipt).toEqual(result);expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(1500);
  await db.query("update houseos_users set role='Owner' where id=$1",[OTHER]);expect((await preview(db,OTHER)).lastReceipt).toEqual(result);
 });
 it('keeps every evidence, reference, safety, lifecycle, assignment and provenance exclusion visible',async()=>{
  await requirement(db,1);await requirement(db,2,{evidence_ids:['saved-evidence']});await requirement(db,3,{verification_json:{result:'REJECTED'}});await requirement(db,4,{guest_case_id:'genuine-case'});
  await requirement(db,5);await requirement(db,6,{source:'GUEST',related_requirement_ids:[id(5)]});await requirement(db,7);await requirement(db,8);await requirement(db,9);await requirement(db,10,{room_id:'BLOCK'});await requirement(db,11,{assigned_person_id:'person'});await requirement(db,12,{policy_json:{source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean',deadlineIssue:{code:'UNKNOWN'}}});await requirement(db,13,{},false);await requirement(db,14);await requirement(db,15,{status:'IN_PROGRESS'});
  await document(db,'house',{operatingDate:'2026-11-10',rooms:{SAFE:'READY',BLOCK:'BLOCKED'},tasks:[{requirementId:id(7),status:'OPEN'}],developmentTaskArchive:[{tasks:[{requirementId:id(8),status:'VERIFIED',evidence:['retained']}]}]});await document(db,'requirement-lifecycle-v1',{controls:{[id(9)]:{block:{impact:'protected'}}}});
  await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,requirement_id,actor,payload_json)values($1,now(),$2,'REQUIREMENT_ACKNOWLEDGED','HOUSE_OS','ROOM','unit',$3,'Synthetic manager','{}')",[randomUUID(),PROPERTY,id(14)]);
  const p=await preview(db);expect(p.eligible).toBe(1);for(const key of ['EVIDENCE_OR_VERIFICATION','LINKED_CONSEQUENCE','INCOMING_REFERENCE','SAVED_TASK_REFERENCE','LIFECYCLE_CONTROL','ROOM_SAFETY','STARTED_OR_ASSIGNED','UNRESOLVED_CHRONOLOGY','ORIGIN_UNPROVEN','AUDITED_WORK_OR_HUMAN_ACTION'])expect(p.exclusions[key]).toBeGreaterThan(0);
  await execute(db,p.token);expect(await count('houseos_requirements')).toBe(14);expect(await count('houseos_requirements',"status='VERIFIED'")).toBe(0);
 });
 it('rejects a stale preview after a source, incoming reference or selected-row change without partial deletion',async()=>{
  await requirement(db,1);const p=await preview(db);await requirement(db,2,{source:'GUEST',related_requirement_ids:[id(1)]});expect(await execute(db,p.token)).toMatchObject({conflict:true});expect(await count('houseos_requirements')).toBe(2);expect(await count('houseos_operational_events',"event_type='COMMISSIONING_RESET'")).toBe(0);
  const q=await preview(db);await db.exec("update houseos_shared_documents set revision=revision+1 where scope='house'");expect(await execute(db,q.token)).toMatchObject({conflict:true});
 });
 it('replays duplicate delivery and lost responses exactly once, including after reopening and a later reset',async()=>{
  await requirement(db,1);const p=await preview(db),request=randomUUID();const responses=await Promise.all([execute(db,p.token,request),execute(db,p.token,request)]);expect(responses[0].removed).toBe(1);expect(responses[1].replayed).toBe(true);expect(await count('houseos_operational_events',"event_type='COMMISSIONING_RESET'")).toBe(1);
  await execute(db,(await preview(db)).token);expect((await preview(db,OWNER,request)).receipt.requestId).toBe(request);expect((await execute(db,p.token,request)).replayed).toBe(true);
  await expect(execute(db,p.token,request,'Different reset reason')).rejects.toThrow(/different reset/);
 });
 it('allows repeated resets as the House day advances, never regresses cutoff and never recreates old generated history',async()=>{
  await db.exec("update houseos_shared_documents set state_json=jsonb_set(state_json,'{operatingDate}','\"2026-11-09\"') where scope='house'");
  await requirement(db,1);await execute(db,(await preview(db)).token);await expect(requirement(db,2)).rejects.toThrow(/cutoff/);
  await requirement(db,3,{source_ref:'stayover:r:u:2026-11-09'});expect((await preview(db)).eligible).toBe(0);
  await db.exec("update houseos_shared_documents set state_json=jsonb_set(state_json,'{operatingDate}','\"2026-11-10\"'),revision=revision+1 where scope='house'");expect((await preview(db)).eligible).toBe(1);await execute(db,(await preview(db)).token);
  await requirement(db,4,{source_ref:'stayover:r:u:2026-11-11'});await requirement(db,5,{source:'GUEST',source_ref:'genuine-old-incident'});expect(await count('houseos_requirements')).toBe(2);
 });
 it('permits updates to protected existing history while blocking stale in-flight recreation',async()=>{
  await requirement(db,1,{evidence_ids:['real work']});await execute(db,(await preview(db)).token);
  await db.query('update houseos_requirements set status=$1 where id=$2',['WAITING_VERIFICATION',id(1)]);expect(await count('houseos_requirements')).toBe(1);await expect(requirement(db,2)).rejects.toThrow(/cutoff/);
 });
 it.each(['PILOT','LIVE'])('denies resets in %s and never re-enables them after a recorded go-live',async mode=>{
  await requirement(db,1);const p=await preview(db);await document(db,'operating-mode',{mode,history:[]},2);expect((await preview(db)).available).toBe(false);await expect(execute(db,p.token)).rejects.toThrow(/disabled/);
  await document(db,'operating-mode',{mode:'DEVELOPMENT',history:[{to:'LIVE'}]},3);expect((await preview(db)).available).toBe(false);await expect(execute(db,p.token)).rejects.toThrow(/disabled/);
 });
 it('denies inactive/non-Owner/wrong-property access and public database clients',async()=>{
  await expect(preview(db,OTHER)).rejects.toThrow(/Owner/);await db.query('update houseos_users set active=false where id=$1',[OWNER]);await expect(preview(db)).rejects.toThrow(/Owner/);
  await expect(db.query('select houseos_preview_commissioning_reset($1,$2)',[OTHER,'other-property'])).rejects.toThrow(/property/);
  expect((await db.query<any>("select has_function_privilege('anon','houseos_reset_commissioning_backlog(uuid,text,uuid,text,text)','EXECUTE') a,has_function_privilege('authenticated','houseos_preview_commissioning_reset(uuid,text,uuid)','EXECUTE') b,has_function_privilege('service_role','houseos_reset_commissioning_backlog(uuid,text,uuid,text,text)','EXECUTE') c")).rows[0]).toEqual({a:false,b:false,c:true});
 });
 it('rolls back deletion and cutoff if the required audit cannot be persisted',async()=>{
  await requirement(db,1);const p=await preview(db);await db.exec("create function test_reset_audit_fail() returns trigger language plpgsql as $$begin if new.event_type='COMMISSIONING_RESET' then raise exception 'Synthetic audit unavailable';end if;return new;end$$;create trigger test_reset_audit_fail before insert on houseos_operational_events for each row execute function test_reset_audit_fail();");
  try{await expect(execute(db,p.token)).rejects.toThrow(/audit unavailable/);expect(await count('houseos_requirements')).toBe(1);expect(await count('houseos_shared_documents',"scope like 'commissioning-reset-v1:%'")).toBe(0);}finally{await db.exec('drop trigger test_reset_audit_fail on houseos_operational_events;drop function test_reset_audit_fail();');}
 });
 it('requires complete bounded history rather than assuming unavailable evidence is empty',async()=>{
  await requirement(db,1);await document(db,'house',{operatingDate:'2026-11-10',rooms:{},tasks:[],developmentTaskArchive:Array.from({length:121},()=>({tasks:[]}))});await expect(preview(db)).rejects.toThrow(/Complete/);
 });
 it('fails closed when the saved historical-generation cutoff is malformed',async()=>{
  await document(db,'commissioning-reset-v1:'+PROPERTY,{schemaVersion:1,propertyId:PROPERTY,cutoffDay:'not-a-date'});await expect(requirement(db,1)).rejects.toThrow(/cutoff is unavailable/);
 });
 it('preserves case-insensitive UUID references and immutable human attribution even with a system-shaped actor label',async()=>{
  const linked='abcdefab-1234-4234-8123-123456789012';await requirement(db,1);await db.query('update houseos_requirements set id=$1 where id=$2',[linked,id(1)]);await db.query('update houseos_operational_events set requirement_id=$1 where requirement_id=$2',[linked,id(1)]);
  await requirement(db,2,{source:'GUEST',related_requirement_ids:[linked.toUpperCase(),linked]});await requirement(db,3);await db.query('update houseos_operational_events set payload_json=$1::jsonb where requirement_id=$2',[JSON.stringify({humanAttribution:{updatedBy:{actorUserId:OWNER}}}),id(3)]);
  const p=await preview(db);expect(p.eligible).toBe(0);expect(p.exclusions).toEqual({INCOMING_REFERENCE:1,AUDITED_WORK_OR_HUMAN_ACTION:1});
  await db.query('update houseos_requirements set related_requirement_ids=$1::jsonb where id=$2',[JSON.stringify(['unknown reference']),id(2)]);await expect(preview(db)).rejects.toThrow(/Complete/);
 });
 it('denies malformed reference evidence, a future House date and a conflicting audit request identity',async()=>{
  await requirement(db,1);const p=await preview(db);const existing=(await db.query<{id:string}>('select id from houseos_operational_events limit 1')).rows[0].id;await expect(execute(db,p.token,existing)).rejects.toThrow(/different reset/);
  await db.exec("update houseos_requirements set related_requirement_ids='{}'::jsonb");await expect(preview(db)).rejects.toThrow(/Complete/);
  await db.exec("update houseos_requirements set related_requirement_ids='[]'::jsonb;update houseos_shared_documents set state_json=jsonb_set(state_json,'{operatingDate}','\"2099-01-01\"') where scope='house'");await expect(preview(db)).rejects.toThrow(/Complete/);
 });
 it('keeps the application cutoff limited to this source, policy and obsolete service identity',()=>{
  const row={source:'CLOUDBEDS',sourceRef:'stayover:r:u:2026-10-01',policy:{source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean'}} as any;
  expect(obsoleteCommissioningCandidate(row,'2026-11-10')).toBe(true);expect(obsoleteCommissioningCandidate({...row,source:'GUEST'},'2026-11-10')).toBe(false);expect(obsoleteCommissioningCandidate({...row,sourceRef:'stayover:r:u:2026-11-10'},'2026-11-10')).toBe(false);expect(commissioningCutoff(null)).toBeNull();expect(()=>commissioningCutoff({cutoffDay:'unknown'})).toThrow(/unavailable/);
 });
});
