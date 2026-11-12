import {beforeAll,beforeEach,afterAll,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {fixtureDatabase,reset,document,requirement,preview,execute,OWNER,OTHER,PROPERTY,id} from './commissioning-reset-fixture';

let db:PGlite,day:string;
const sql=readFileSync('database/proposals/commissioning_full_baseline.sql','utf8');
const rows=async()=>(await db.query<any>('select * from houseos_requirements order by id')).rows;
const hidden=async()=>(await db.query<any>('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).rows[0].v.proofs.map((x:any)=>x.id);
const baseline=async()=>{const p=await preview(db);return execute(db,p.token,randomUUID(),'Synthetic full pre-launch baseline');};
beforeAll(async()=>{db=await fixtureDatabase();await db.exec(sql);},30000);
afterAll(()=>db?.close());
beforeEach(async()=>{await db.exec('truncate houseos_shared_documents,houseos_requirements,houseos_operational_events,houseos_users cascade');await reset(db);
 day=(await db.query<any>("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') d")).rows[0].d;
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{operatingDate}',to_jsonb($1::text)) where scope='house'",[day]);
});

it('retires a full 507-version scope including all work states without altering original rows, source objects or old case history',async()=>{
 const sources=[...Array(241).fill('NO_SHOW'),...Array(150).fill('STAYOVER'),...Array(59).fill('ROOM_MOVE'),...Array(27).fill('TURNOVER'),...Array(6).fill('CAPACITY'),...Array(3).fill('ARRIVAL'),...Array(2).fill('EVENT'),'BIRTHDAY',...Array(18).fill('SYSTEM')];
 const cases:any[]=[];let roomMoves=0;
 for(let n=1;n<=507;n++){const kind=sources[n-1],source=['NO_SHOW','ROOM_MOVE','BIRTHDAY'].includes(kind)?'GUEST':kind==='EVENT'?'EVENT':kind==='SYSTEM'?'SYSTEM':'CLOUDBEDS';
  const status=n<=2?'IN_PROGRESS':n<=6?'WAITING_VERIFICATION':n<=9?'WAITING_DEPENDENCY':'OPEN';
  const extra:any={source,source_ref:kind.toLowerCase()+'-'+n,subject_type:'OTHER',subject_id:'synthetic-'+n,status,policy_json:{source:'SOURCE_TRUTH'}};
  if(kind==='ROOM_MOVE'){extra.guest_case_id='synthetic-move-'+n;const history=roomMoves++<57?{commissioningDisposition:{kind:'DEVELOPMENT_HISTORY',requestId:'preserved-old-receipt',requirementIds:[id(n)],physicalReadiness:'UNCONFIRMED'}}:{};cases.push({id:extra.guest_case_id,status:'OPEN',...history});}
  await requirement(db,n,extra,false);
 }
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{guestCases}',$1::jsonb) where scope='house'",[JSON.stringify(cases)]);
 const before=await rows(),sourceBefore=(await db.query('select scope,state_json from houseos_shared_documents order by scope')).rows;
 const p=await preview(db);expect(p.eligible).toBe(507);expect(p.ids).toHaveLength(507);expect(new Set(p.ids).size).toBe(507);expect(p.byStatus).toEqual({OPEN:498,IN_PROGRESS:2,WAITING_VERIFICATION:4,WAITING_DEPENDENCY:3});expect(p.alreadyHistoryCovered).toBe(57);
 const receipt=await execute(db,p.token);expect(receipt.retired).toBe(507);expect(receipt.removed).toBe(0);expect(receipt.alreadyHistoryCovered).toBe(57);expect(await rows()).toEqual(before);expect(await hidden()).toHaveLength(507);
 expect((await db.query("select scope,state_json from houseos_shared_documents where scope not like 'commissioning-reset-v1:%' order by scope")).rows).toEqual(sourceBefore);
 expect((await db.query("select count(*)::int n from houseos_operational_events where event_type='COMMISSIONING_RESET'")).rows).toEqual([{n:1}]);
},30000);

it('ordinary timestamp, confirmation, priority and deadline refreshes cannot regrow a captured version',async()=>{
 await requirement(db,1,{},false);await baseline();
 await db.query("update houseos_requirements set updated_at=now(),deadline=now()::text,priority='CRITICAL',policy_json=policy_json||'{\"sourceConfirmedAt\":\"new confirmation\"}' where id=$1",[id(1)]);
 expect(await hidden()).toEqual([id(1)]);
});
it('system clock/confirmation audit events do not revive unchanged in-progress work',async()=>{
 await requirement(db,1,{status:'IN_PROGRESS'},false);await baseline();
 await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,requirement_id,actor,payload_json) values($1,now(),$2,'REQUIREMENT_UPDATED','CLOUDBEDS','ROOM','unit',$3,'SYSTEM · Requirement engine','{\"status\":\"IN_PROGRESS\",\"previousStatus\":\"IN_PROGRESS\",\"priority\":\"HIGH\"}')",[randomUUID(),PROPERTY,id(1)]);
 expect(await hidden()).toEqual([id(1)]);
});
it.each(['status','source','audit','source-only audit'])('reactivates meaningful %s work, including while PMS is unavailable',async kind=>{
 await requirement(db,1,{},false);await baseline();
 if(kind==='status')await db.query("update houseos_requirements set status='IN_PROGRESS',updated_at=now() where id=$1",[id(1)]);
 if(kind==='source')await db.query("update houseos_requirements set observation='A genuinely changed physical source fact',updated_at=now() where id=$1",[id(1)]);
 if(kind.includes('audit')){const ref=(await db.query<any>('select source_ref from houseos_requirements where id=$1',[id(1)])).rows[0].source_ref;
  // Delayed commit with an OLD event timestamp still counts: identity, not time cutoff.
  await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,payload_json) values($1,'2001-01-01',$2,'WORK_STARTED','HOUSE_OS',$3,'OTHER','synthetic',$4,'Synthetic human','{}')",[randomUUID(),PROPERTY,ref,kind==='audit'?id(1):null]);}
 await db.exec("delete from houseos_shared_documents where scope like 'canonical:%'");expect(await hidden()).toEqual([]);
});
it('keeps new audit work visible even if a later status returns to the captured value',async()=>{
 await requirement(db,1,{},false);await baseline();await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,requirement_id,actor,payload_json) values($1,now(),$2,'WORK_STARTED','TASK','TASK','task',$3,'Synthetic human','{}')",[randomUUID(),PROPERTY,id(1)]);
 await db.query("update houseos_requirements set status='OPEN',updated_at=now() where id=$1",[id(1)]);expect(await hidden()).toEqual([]);
});
it('new occurrences and new identities remain available without restoring prior baseline alerts',async()=>{
 await requirement(db,1,{},false);await baseline();await requirement(db,2,{source_ref:'stayover:new:unit:'+day},false);expect(await hidden()).toEqual([id(1)]);expect((await preview(db)).eligible).toBe(2);
});
it('preserves exclusion before the PMS-unavailable fallback',async()=>{
 await requirement(db,1,{},false);await baseline();expect(await hidden()).toEqual([id(1)]);
 await db.exec("delete from houseos_shared_documents where scope like 'canonical:%'");expect(await hidden()).toEqual([id(1)]);
});
it('supports repeat baselines, immutable old receipts and safe lost-response lookup/replay',async()=>{
 await requirement(db,1,{},false);const p=await preview(db),request=randomUUID(),receipt=await execute(db,p.token,request);
 expect((await execute(db,p.token,request)).replayed).toBe(true);expect((await preview(db,OWNER,request)).receipt).toEqual(receipt);
 await db.query("update houseos_requirements set status='IN_PROGRESS',updated_at=now() where id=$1",[id(1)]);expect(await hidden()).toHaveLength(0);const next=await baseline();expect(next.requestId).not.toBe(request);expect(await hidden()).toEqual([id(1)]);expect((await preview(db,OWNER,request)).receipt).toEqual(receipt);
});
it('conflicts atomically when work changes after preview',async()=>{
 await requirement(db,1,{},false);const p=await preview(db);await db.query("update houseos_requirements set status='WAITING_VERIFICATION',updated_at=now() where id=$1",[id(1)]);
 expect((await execute(db,p.token)).conflict).toBe(true);expect(await hidden()).toHaveLength(0);expect((await db.query("select count(*)::int n from houseos_operational_events where event_type='COMMISSIONING_RESET'")).rows[0]).toEqual({n:0});
});
it('denies non-Owners, cross-property calls, old-scope tokens and resets after any LIVE transition',async()=>{
 await requirement(db,1,{},false);const p=await preview(db);await expect(preview(db,OTHER)).rejects.toThrow(/Owner/);await expect(execute(db,p.token,randomUUID(),'Synthetic full baseline',OTHER)).rejects.toThrow(/Owner/);
 await expect(db.query('select houseos_current_commissioning_baseline($1)',['other-property'])).rejects.toThrow(/Property/);await expect(execute(db,'a'.repeat(32))).rejects.toThrow(/full-baseline/);
 await document(db,'operating-mode',{propertyId:PROPERTY,mode:'DEVELOPMENT',history:[{to:'LIVE'}]});expect((await preview(db)).available).toBe(false);await expect(execute(db,p.token)).rejects.toThrow(/go-live/);
});
it('rejects old-client replacement, metadata removal, scope deletion and forged baseline changes',async()=>{
 await requirement(db,1,{},false);await baseline();
 await expect(document(db,'commissioning-reset-v1:'+PROPERTY,{schemaVersion:1,propertyId:PROPERTY,cutoffDay:day})).rejects.toThrow(/server-owned/);
 await expect(db.query("delete from houseos_shared_documents where scope=$1",['commissioning-reset-v1:'+PROPERTY])).rejects.toThrow(/retained/);
 expect(await hidden()).toEqual([id(1)]);
});
it('exposes the bounded proof only to the service role and retains original reset privileges',async()=>{
 await db.exec('set role authenticated');await expect(db.query('select houseos_current_commissioning_baseline($1)',[PROPERTY])).rejects.toThrow(/permission denied/);await db.exec('reset role');
 const p=(await db.query<any>("select proacl::text acl,proconfig from pg_proc where oid='houseos_reset_commissioning_backlog(uuid,text,uuid,text,text)'::regprocedure")).rows[0];expect(p.acl).toBe('{postgres=X/postgres,service_role=X/postgres}');expect(p.proconfig).toEqual(['search_path=pg_catalog, public','lock_timeout=2s']);
});
it('uses the real operating-day window and saved source proof without mocking the clock',async()=>{
 await requirement(db,1,{source_ref:'capacity:'+day+':PROPERTY:cycle:1',subject_type:'HOUSE',subject_id:'capacity:'+day,policy_json:{source:'PUBLISHED_STANDARD',standardId:'std-capacity-exception'}},false);await baseline();
 const yesterday=(await db.query<any>("select to_char(($1::date-1),'YYYY-MM-DD') d",[day])).rows[0].d;
 // Historical synthetic baseline fixture: a previously captured future window
 // is now today's REAL database date. Production writers cannot do this.
 await db.exec('alter table houseos_shared_documents disable trigger houseos_commissioning_baseline_preservation');
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{baseline,cutoffDay}',to_jsonb($1::text)) where scope=$2",[yesterday,'commissioning-reset-v1:'+PROPERTY]);
 await db.exec('alter table houseos_shared_documents enable trigger houseos_commissioning_baseline_preservation');
 expect(await hidden()).toEqual([id(1)]);
 await document(db,'canonical:'+PROPERTY+':pms-today',{propertyId:PROPERTY,data:{property:{id:PROPERTY},date:day,asOf:new Date().toISOString(),counts:{housekeepingAvailable:true}},syncedAt:new Date().toISOString()});
 expect(await hidden()).toEqual([]);
 // Current freshness expiry does not undo the saved window witness.
 await db.query("update houseos_shared_documents set state_json=jsonb_set(jsonb_set(state_json,'{syncedAt}',to_jsonb(statement_timestamp()-interval '1 minute')),'{data,asOf}',to_jsonb(statement_timestamp()-interval '1 minute')) where scope like 'canonical:%'");
 expect(await hidden()).toEqual([]);
});
it('does not reactivate a future window from a future-dated or malformed source claim',async()=>{
 const future=(await db.query<any>("select to_char(($1::date+1),'YYYY-MM-DD') d",[day])).rows[0].d;
 await requirement(db,1,{source_ref:'capacity:'+future+':PROPERTY:cycle:1',subject_id:'capacity:'+future},false);await baseline();
 await document(db,'canonical:'+PROPERTY+':pms-today',{propertyId:PROPERTY,data:{property:{id:PROPERTY},date:future,asOf:'not-a-time',counts:{housekeepingAvailable:true}},syncedAt:'not-a-time'});
 expect(await hidden()).toEqual([id(1)]);
});

it('prevents generic clients from renaming the retained baseline scope',async()=>{await requirement(db,1,{},false);await baseline();await expect(db.query("update houseos_shared_documents set scope='renamed-baseline' where scope=$1",['commissioning-reset-v1:'+PROPERTY])).rejects.toThrow('Baseline scope must be retained');expect(await hidden()).toEqual([id(1)]);});

it('linked Cleaning obstruction metadata reactivates its one existing turnover even before a pending human receipt completes',async()=>{
 await requirement(db,1,{},false);await baseline();
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{guestCases}',$1::jsonb) where scope='house'",[JSON.stringify([{id:'new-obstruction',status:'OPEN',blockedUnitIds:['physical-bed'],cleaningObstruction:{requirementId:id(1),workId:'same-work',status:'REPORTED',reportedBy:'Synthetic Cleaner'}}])]);
 expect(await hidden()).toEqual([]);expect((await rows())).toHaveLength(1);
});

it('conflicts without a receipt or baseline when linked human facts change after preview before audit is appended',async()=>{
 await requirement(db,1,{},false);const before=await rows(),p=await preview(db);
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{guestCases}',$1::jsonb) where scope='house'",[JSON.stringify([{id:'new-human-hold',status:'OPEN',blockedUnitIds:['physical-bed'],cleaningObstruction:{requirementId:id(1),workId:'same-cycle',status:'REPORTED',reportedBy:'Synthetic Cleaner'}}])]);
 expect(await rows()).toEqual(before);expect((await db.query('select id from houseos_operational_events')).rows).toHaveLength(0);
 expect((await execute(db,p.token)).conflict).toBe(true);
 expect((await db.query("select id from houseos_operational_events where event_type='COMMISSIONING_RESET'")).rows).toHaveLength(0);
 expect((await db.query("select scope from houseos_shared_documents where scope=$1",['commissioning-reset-v1:'+PROPERTY])).rows).toHaveLength(0);
 expect(await rows()).toEqual(before);
});
