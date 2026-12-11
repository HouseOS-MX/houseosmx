import {afterAll,beforeAll,beforeEach,it,expect} from 'vitest';
import type {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {database,house,seed,snapshot} from './helpers/front-desk-bounded-save-fixture';
import {staffPatch,exactPatchReceipt,auditAppendOnly} from '@/server/staff-save-patch';
import {withSaveSources,rememberSaveSource,takeSaveSource} from '@/server/save-source';
import {houseDelta,applyHouseDelta} from '@/domain/house-write';
import {attributeHumanWrite} from '@/server/human-attribution-writer';
import {mergeAuthorizedHouseState,prepareHouseStateForWrite} from '@/server/shared-state-policy';
import {operationalHouseState} from '@/domain/house-transport';
import {withRuntimeStateCollections} from '@/domain/runtime-state-compat';

let db:PGlite;
const sql=readFileSync('database/proposals/staff_save_speed.sql','utf8');
beforeAll(async()=>{db=await database(false);await db.exec(sql)},30000);
afterAll(()=>db?.close());
const actor='Sample operator';
const old={...house(),auditTrail:[{id:'old',record:'Past entry',before:{evidence:'retained'},after:{evidence:'unchanged'}}]};
const doc={scope:'house',revision:7,updatedAt:'2026-12-11T00:00:00Z',updatedBy:actor,state:old};
const extra={id:'inspection',actor,record:'Inspection',type:'CLOUDBEDS_VERIFY'};
const run=async(body:string)=>{
 const t=JSON.parse(body);
 return (await db.query<any>('select public.houseos_staff_patch_v1($1,$2,$3,$4::jsonb,$5::jsonb) result',[t.p_scope,t.p_revision,t.p_actor,JSON.stringify(t.p_changes),JSON.stringify(t.p_prefix)])).rows[0].result;
};
beforeEach(async()=>{await db.exec('truncate houseos_shared_documents,houseos_operational_events');await seed(db,old)});
it('only appends authorized, attributed audit rows without resending the full history',async()=>{
 const state=operationalHouseState(withRuntimeStateCollections({...old,auditTrail:[{id:'old',record:'Past entry'}]})) as Record<string,any>;
 const profile={permissions:'ALL'} as const;
 const before=prepareHouseStateForWrite(state,profile as never);
 const delta=houseDelta(before,{...before,auditTrail:[extra,...state.auditTrail]});
 expect(auditAppendOnly(delta)).toBe(true);
 const submitted=applyHouseDelta(before,delta);
 const merged=mergeAuthorizedHouseState(state,submitted,profile as never);
 const next=attributeHumanWrite('house',state,merged.state,{actorUserId:'staff',actorName:actor} as never,true);
 const patch=staffPatch({...doc,state},next,actor)!;
 expect(Object.keys(patch.changes)).toEqual(['humanAttribution']);expect(patch.prefix).toHaveLength(1);
 expect(patch.body).not.toContain('Past entry');
 const receipt=await run(patch.body);
 expect(exactPatchReceipt(receipt,doc,patch.next,actor).revision).toBe(8);
 const after=await snapshot(db);
 expect(after.state_json).toEqual({...old,...patch.changes,auditTrail:[...patch.prefix,...old.auditTrail]});
 expect(after.state_json.auditTrail[0].humanAttribution.created.actorUserId).toBe('staff');
 expect(await run(patch.body)).toEqual({ok:false,conflict:true});
 expect(await snapshot(db)).toEqual(after);
 expect(()=>exactPatchReceipt({...receipt,revision:9},doc,patch.next,actor)).toThrow();
});
it('rolls back forged history edits and duplicate audit IDs',async()=>{
 const patch=staffPatch(doc,{...old,auditTrail:[extra,...old.auditTrail]},actor)!;
 const t=JSON.parse(patch.body);
 await expect(run(JSON.stringify({...t,p_changes:{developmentTaskArchive:[]}}))).rejects.toThrow();
 await expect(run(JSON.stringify({...t,p_prefix:[{id:'old'}]}))).rejects.toThrow();
 expect(staffPatch(doc,{...old,auditTrail:[]},actor)).toBeNull();
 expect(staffPatch(doc,{...old,operatingDate:'2027-01-01'},actor)).toBeNull();
 expect((await snapshot(db)).revision).toBe(7);
});
it('preserves independent Tools work, rejects a competing write and journals once',async()=>{
 const state={eventPlans:[{id:'event',history:'x'.repeat(500000)}],scheduleAssignments:[{id:'shift'}]};
 await db.query("insert into houseos_shared_documents values('tools',7,$1::jsonb,now(),'Sample')",[JSON.stringify(state)]);
 const read=(await db.query<any>('select houseos_staff_schedule_v1() as doc')).rows[0].doc;
 expect(read.state).toEqual({scheduleAssignments:state.scheduleAssignments});
 const next={...state,scheduleAssignments:[{id:'shift',personId:'staff'}]};
 const patch=staffPatch({...doc,scope:'tools',state},next,actor)!;
 expect(patch.body.length).toBeLessThan(500);
 expect((await Promise.all([run(patch.body),run(patch.body)])).filter(x=>x.ok)).toHaveLength(1);
 expect((await db.query<any>("select state_json from houseos_shared_documents where scope='tools'")).rows[0].state_json).toEqual(next);
 expect((await db.query<any>("select count(*)::int n from houseos_operational_events where source_ref='tools'")).rows[0].n).toBe(2);
});
it('appends ledger entries atomically, rejects duplicate IDs and denies client roles',async()=>{
 await db.exec("insert into houseos_shared_documents values('audit-ledger',7,'{\"entries\":[{\"id\":\"old\"}]}',now(),'Sample')");
 const append=()=>db.query("select houseos_staff_ledger_v1($1::jsonb)",[JSON.stringify(extra)]);
 await append();await expect(append()).rejects.toThrow();
 const rows=await db.query<any>("select state_json->'entries' as entries from houseos_shared_documents where scope='audit-ledger'");
 expect(rows.rows[0].entries).toEqual([extra,{id:'old'}]);
 const grants=await db.query<any>("select proname from pg_proc where proname like 'houseos_staff_%' and (has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute'))");
 expect(grants.rows).toHaveLength(0);
});
it('only reuses the same request and revision, independently of edits to the returned source',async()=>{
 const copy=structuredClone(doc);
 await withSaveSources(async()=>{
  rememberSaveSource(copy);copy.state.auditTrail.length=0;
  expect(takeSaveSource('house',8)).toBeUndefined();
  expect(withSaveSources(()=>takeSaveSource('house',7))).toBeUndefined();
  expect(takeSaveSource('house',7)).toEqual(doc);
  expect(takeSaveSource('house',7)).toBeUndefined();
 });
});
