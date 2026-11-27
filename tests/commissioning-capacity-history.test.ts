import {beforeAll,beforeEach,afterAll,describe,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {capacityDatabase,seedCapacity,reset,document,requirement,previewCapacity,retireCapacity,OWNER,PROPERTY,id,operatingDay} from './commissioning-capacity-fixture';
import {applyRequirementLifecycle} from '@/domain/requirement-lifecycle';
import {capacityCommissioningHistory} from '@/domain/commissioning-capacity-history';
let db:PGlite;beforeAll(async()=>{db=await capacityDatabase();},30000);beforeEach(()=>reset(db));afterAll(()=>db?.close());
const records=async(table:string)=>(await db.query('select * from '+table+' order by 1')).rows;
describe('retained commissioning capacity backing',()=>{
 it('retires exactly 63 past controls, preserves five current/future controls and every canonical row/source/archive/audit',async()=>{
  for(let n=1;n<=63;n++)await seedCapacity(db,n);
  for(let n=64;n<=68;n++)await seedCapacity(db,n,{latestSignal:{date:n===64?await operatingDay(db):'2099-11-20'},sourceActive:n<67});
  await requirement(db,100,{source:'GUEST',guest_case_id:'real-case'});await document(db,'requirement-lifecycle-v1',{controls:{preserved:{requirementId:'preserved',statusOverride:'BLOCKED',dependencyIds:[],updatedAt:'2026-10-01'}},otherMetadata:'keep'});
  const beforeR=await records('houseos_requirements'),beforeD=await records('houseos_shared_documents'),beforeE=await records('houseos_operational_events');
  const p=await previewCapacity(db);expect(p).toMatchObject({available:true,complete:true,candidates:68,eligible:63,exclusions:{CURRENT_OR_FUTURE:5}});expect(p).not.toHaveProperty('entries');
  const receipt=await retireCapacity(db,p.token);expect(receipt.retired).toBe(63);expect(receipt).not.toHaveProperty('removed');
  expect(await records('houseos_requirements')).toEqual(beforeR);
  expect((await records('houseos_shared_documents')).filter((r:any)=>r.scope!=='requirement-lifecycle-v1')).toEqual(beforeD.filter((r:any)=>r.scope!=='requirement-lifecycle-v1'));
  expect((await records('houseos_operational_events')).filter((r:any)=>r.event_type!=='COMMISSIONING_HISTORY')).toEqual(beforeE);
  const d=(await db.query<any>("select state_json from houseos_shared_documents where scope='requirement-lifecycle-v1'")).rows[0].state_json;
  expect(d.otherMetadata).toBe('keep');expect(d.controls.preserved.statusOverride).toBe('BLOCKED');expect(Object.keys(d.controls)).toHaveLength(64);
  const row=beforeR[0] as any,c=d.controls[row.id];expect(c.statusOverride).toBe('CANCELLED');expect(c.cancellation.reason).toContain('COMMISSIONING HISTORY');
  const raw={id:row.id,key:row.requirement_key,status:'OPEN',source:'CLOUDBEDS',sourceRef:row.source_ref,policy:row.policy_json,createdAt:row.created_at,updatedAt:row.updated_at} as any;
  expect(applyRequirementLifecycle(raw,c).status).toBe('CANCELLED');expect(raw.status).toBe('OPEN');expect(capacityCommissioningHistory({id:c.commissioningHistory.controlId,requirementSourceRef:row.source_ref,latestSignal:{date:'2026-10-01'}},d.controls)).toBeTruthy();
  expect((await previewCapacity(db)).eligible).toBe(0);expect((await previewCapacity(db)).lastReceipt).toEqual(receipt);
 },30000);
 it('keeps a lost-response retry on the same receipt and rejects another actor/reason/request collision',async()=>{
  await seedCapacity(db);const p=await previewCapacity(db),request=randomUUID();const receipt=await retireCapacity(db,p.token,request);
  expect((await previewCapacity(db,OWNER,request)).receipt).toEqual(receipt);expect((await retireCapacity(db,p.token,request)).replayed).toBe(true);
  await expect(retireCapacity(db,p.token,request,'Different reason')).rejects.toThrow(/different operation/);
  await db.query("insert into houseos_users values('33333333-3333-4333-8333-333333333333','Other Owner','Owner',true)");
  await expect(retireCapacity(db,p.token,request,'Synthetic commissioning capacity retirement','33333333-3333-4333-8333-333333333333')).rejects.toThrow(/different operation/);
  expect((await db.query("select id from houseos_operational_events where event_type='COMMISSIONING_HISTORY'")).rows).toHaveLength(1);
 });
 it('permits an old unchanged writer replay and a new active cycle, but rejects replacement/deletion of retired source backing',async()=>{
  await seedCapacity(db);await retireCapacity(db,(await previewCapacity(db)).token);
  await db.exec("update houseos_shared_documents set revision=revision+1 where scope='capacity-control-ledger-v1'");
  await expect(db.exec("update houseos_shared_documents set state_json=jsonb_set(state_json,'{records,0,sourceActive}','true') where scope='capacity-control-ledger-v1'")).rejects.toThrow(/retained unchanged/);
  await expect(db.exec("delete from houseos_shared_documents where scope='capacity-control-ledger-v1'")).rejects.toThrow(/must be retained/);
  await seedCapacity(db,2,{sourceActive:true,latestSignal:{date:'2026-11-20'}});expect((await previewCapacity(db)).eligible).toBe(0);
  expect((await records('houseos_requirements')).length).toBe(2);
 });
 it.each(['ledger','evidence','lifecycle','mode','source'])('rejects stale %s evidence without any retirement',async change=>{
  await seedCapacity(db);const p=await previewCapacity(db);
  if(change==='ledger')await db.exec("update houseos_shared_documents set revision=revision+1 where scope='capacity-control-ledger-v1'");
  if(change==='evidence')await db.exec("update houseos_requirements set evidence_ids='[\"genuine proof\"]'");
  if(change==='lifecycle')await document(db,'requirement-lifecycle-v1',{controls:{[id(1)]:{statusOverride:'BLOCKED'}}},2);
  if(change==='mode')await document(db,'operating-mode',{mode:'PILOT',propertyId:PROPERTY},2);
  if(change==='source')await db.exec("update houseos_shared_documents set state_json=jsonb_set(state_json,'{records,0,sourceActive}','true') where scope='capacity-control-ledger-v1'");
  if(change==='mode')await expect(retireCapacity(db,p.token)).rejects.toThrow(/Disabled/);else expect(await retireCapacity(db,p.token)).toMatchObject({conflict:true});
  expect((await db.query("select id from houseos_operational_events where event_type='COMMISSIONING_HISTORY'")).rows).toHaveLength(0);
 });
 it('retains work, references, human outcomes, unknown provenance, malformed source and current/future service',async()=>{
  await seedCapacity(db,1,{}, {evidence_ids:['proof']});await seedCapacity(db,2,{resolutionItems:[{note:'Human outcome'}]});await seedCapacity(db,3,{sourceActive:true});await seedCapacity(db,4,{latestSignal:{date:await operatingDay(db)}});await seedCapacity(db,5,{}, {related_requirement_ids:[id(50)]});await seedCapacity(db,6);
  await db.query('delete from houseos_operational_events where requirement_id=$1',[id(6)]);
  const p=await previewCapacity(db);expect(p.eligible).toBe(0);expect(p.exclusions).toMatchObject({WORK_EVIDENCE:1,SOURCE_HUMAN_RESOLUTION:1,SOURCE_NOT_CLEARED:1,CURRENT_OR_FUTURE:1,LINKED_RECORD:1,ORIGIN_UNPROVEN:1});
  await expect(retireCapacity(db,p.token)).rejects.toThrow(/No eligible/);
 });
 it('protects current and archived work references, incoming links, chronology and existing human controls',async()=>{
  for(let n=1;n<=5;n++)await seedCapacity(db,n);
  await document(db,'house',{operatingDate:await operatingDay(db),guestCases:[],tasks:[{requirementId:id(1)}],developmentTaskArchive:[{tasks:[{requirementId:id(2)}]}]});
  await requirement(db,50,{source:'GUEST',related_requirement_ids:[id(3)]});await document(db,'requirement-lifecycle-v1',{controls:{[id(4)]:{firstAcknowledgedAt:'2026-10-01'}}});await db.query('update houseos_requirements set policy_json=policy_json||$1::jsonb where id=$2',[JSON.stringify({deadlineIssue:{code:'UNKNOWN'}}),id(5)]);
  const p=await previewCapacity(db);expect(p.eligible).toBe(0);expect(p.exclusions).toMatchObject({TASK_REFERENCE:2,INCOMING_REFERENCE:1,LIFECYCLE_CONTROL:1,CHRONOLOGY:1});
 });
 it('rolls back lifecycle disposition if the immutable receipt fails',async()=>{
  await seedCapacity(db);const p=await previewCapacity(db),before=await records('houseos_shared_documents');
  await db.exec("create function fail_capacity_audit() returns trigger language plpgsql as $$begin if new.event_type='COMMISSIONING_HISTORY' then raise exception 'Synthetic audit failure';end if;return new;end$$;create trigger fail_capacity_audit before insert on houseos_operational_events for each row execute function fail_capacity_audit();");
  try{await expect(retireCapacity(db,p.token)).rejects.toThrow(/Synthetic audit failure/);expect(await records('houseos_shared_documents')).toEqual(before);}finally{await db.exec('drop trigger fail_capacity_audit on houseos_operational_events;drop function fail_capacity_audit();');}
 });
 it('never turns future clearance, missing outcome evidence or malformed identity into an eligible empty source',async()=>{
  await seedCapacity(db,1,{sourceClearedAt:'2099-01-01T12:00:00Z'});await seedCapacity(db,2,{sourceActive:'false'});await seedCapacity(db,3,{resolutionItems:null});await seedCapacity(db,4,{id:'mismatched-control'});
  expect(await previewCapacity(db)).toMatchObject({eligible:0,exclusions:{SOURCE_NOT_CLEARED:2,SOURCE_LEDGER_UNAVAILABLE:1,SOURCE_IDENTITY_UNKNOWN:1}});
 });
 it('fails closed on incomplete ledger, duplicate source identities, inactive Owner and public execution',async()=>{
  await seedCapacity(db);await document(db,'capacity-control-ledger-v1',{version:1,records:'unavailable'});expect(await previewCapacity(db)).toMatchObject({available:false,complete:false});
  await db.query('update houseos_users set active=false where id=$1',[OWNER]);await expect(previewCapacity(db)).rejects.toThrow(/Owner/);
  expect((await db.query<any>("select has_function_privilege('anon','houseos_record_commissioning_history(uuid,text,uuid,text,text)','EXECUTE') a,has_function_privilege('authenticated','houseos_preview_commissioning_history(uuid,text,uuid)','EXECUTE') b")).rows[0]).toEqual({a:false,b:false});
 });
});
