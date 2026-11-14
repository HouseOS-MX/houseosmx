import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import type {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite as IsolatedDatabase} from '@electric-sql/pglite';
import {frontDeskHouseDelta,applyFrontDeskHouseDelta,validFrontDeskReceipt} from '@/domain/front-desk-house-write';
import {database,house,seed,snapshot,commit,receipt,caseRow,auditRow,property,actor,schemaSQL} from './helpers/front-desk-bounded-save-fixture';
import {closeRoutineLateCheckout} from '@/domain/late-checkout-workflow';
let db:PGlite;
beforeAll(async()=>{db=await database()},30000);afterAll(()=>db?.close());
beforeEach(async()=>{await db.exec('truncate houseos_shared_documents,houseos_operational_events');await seed(db,house());});
const next=(before:ReturnType<typeof house>)=>({...before,guestCases:[{...before.guestCases[0],noShow:{...before.guestCases[0].noShow,observedAt:'2026-11-13T18:10:00Z',lastObservedAt:'2026-11-13T18:10:00Z'}},caseRow(2)],auditTrail:[auditRow('NEW-AUDIT'),...before.auditTrail]});
// The producer prepends new cases. Preserve the old record positions exactly.
const changed=()=>{const before=house(),after=next(before);after.guestCases.reverse();return{before,after,delta:frontDeskHouseDelta(before,after)}};

it('reconstructs exactly and commits only approved records, preserving history, other fields and original provenance',async()=>{
 const {before,after,delta}=changed(),id=randomUUID();
 expect(applyFrontDeskHouseDelta(before,delta)).toEqual(after);
 const result=await commit(db,delta,id);expect(validFrontDeskReceipt(result,id,7)).toBe(true);expect(JSON.stringify(result).length).toBeLessThan(900);
 expect(await snapshot(db)).toEqual({revision:8,state_json:after});
 expect(result).not.toHaveProperty('state');expect(result.document).toEqual({scope:'house',revision:8});
 const events=(await db.query<any>('select event_type,payload_json from houseos_operational_events')).rows;
 expect(events.filter(x=>x.event_type==='FRONT_DESK_HOUSE_COMMITTED')).toHaveLength(1);
 expect(events.filter(x=>x.event_type==='SHARED_DOCUMENT_COMMITTED').at(-1).payload_json).toEqual({beforeRevision:7,afterRevision:8});
});
it('retains every original audit beyond the former 250-entry truncation boundary',async()=>{
 const before=house();before.auditTrail=Array.from({length:300},(_,i)=>({id:'OLD-'+i,before:{original:true},after:{retained:true}}));await seed(db,before);
 const after={...before,auditTrail:[auditRow('NEW'),...before.auditTrail]},delta=frontDeskHouseDelta(before,after);
 await commit(db,delta,randomUUID());expect((await snapshot(db)).state_json.auditTrail).toEqual(after.auditTrail);
});
it('preserves the actual routine late-checkout closure, timestamp and append-only follow-up history',async()=>{
 const {noShow:_,...source}=caseRow(1),prior={...source,id:'FD-AUTO-LATE-SYNTHETIC',category:'Late checkout',followUpDue:'legacy due',followUpHistory:[{outcome:'UNKNOWN',note:'Original human note',recordedAt:'2026-11-12T18:00:00Z',recordedBy:'Synthetic human'}]};
 const before={...house(),guestCases:[prior]};await seed(db,before);
 const closed=closeRoutineLateCheckout(prior as never,'Source confirms overdue condition cleared',actor,'2026-11-13T18:10:00Z');
 // JSON transport omits the same undefined optional fields as the existing save.
 const after=JSON.parse(JSON.stringify({...before,guestCases:[closed]}));await commit(db,frontDeskHouseDelta(before,after),randomUUID());
 expect((await snapshot(db)).state_json).toEqual(after);
 const tampered=structuredClone(after);tampered.guestCases[0].followUpHistory[0].note='Rewritten original';
 await expect(commit(db,frontDeskHouseDelta(after,tampered),randomUUID(),8)).rejects.toThrow(/history must be retained/);
});
it('preserves the existing system closing-task creation/update without touching other tasks',async()=>{
 const before=house(),task={id:'frontdesk-closing-source-2026-11-13',title:'Synthetic closing',role:'RECEPTION',desiredOutcome:'Reconciled source',acceptanceCriteria:[],evidencePolicy:'NONE',verificationPolicy:'SYSTEM',status:'OPEN',owner:'Front Desk',dueAt:'',source:'MANUAL',sourceRef:'frontdesk-closing-source:2026-11-13',evidence:['Synthetic variance']};
 const after={...before,tasks:[task]};await commit(db,frontDeskHouseDelta(before,after),randomUUID());expect((await snapshot(db)).state_json).toEqual(after);
 const verified={...after,tasks:[{...task,status:'VERIFIED',evidence:['Synthetic reconciled source']}]};await commit(db,frontDeskHouseDelta(after,verified),randomUUID(),8);expect((await snapshot(db)).state_json).toEqual(verified);
});
it('matches the complete installed legacy SQL save for the same accepted change',async()=>{
 const {after,delta}=changed();await commit(db,delta,randomUUID());const proposed=await snapshot(db);
 await db.exec('truncate houseos_shared_documents,houseos_operational_events');await seed(db,house());
 const legacy=(await db.query<any>('select houseos_save_shared_document($1,$2::jsonb,$3,$4) result',['house',JSON.stringify(after),7,actor])).rows[0].result;
 expect(legacy.ok).toBe(true);expect(await snapshot(db)).toEqual(proposed);
});
it('lost response is recoverable by its exact canonical receipt; duplicate delivery cannot write or audit twice',async()=>{
 const {delta}=changed(),id=randomUUID();const first=await commit(db,delta,id); // Deliberately discard this response at the client boundary.
 expect(await receipt(db,delta,id)).toEqual({...first,replayed:true});
 const before=await snapshot(db),events=(await db.query('select * from houseos_operational_events order by id')).rows;
 expect(await commit(db,delta,id)).toEqual({...first,replayed:true});expect(await snapshot(db)).toEqual(before);
 expect((await db.query('select * from houseos_operational_events order by id')).rows).toEqual(events);
 await expect(commit(db,{...delta,auditAdditions:[auditRow('DIFFERENT')]},id)).rejects.toThrow(/identity conflicts/);
 await expect(receipt(db,delta,id,8)).rejects.toThrow(/identity conflicts/);
});
it('returns bounded conflicts without changing state or emitting a receipt',async()=>{
 const {delta}=changed(),id=randomUUID(),before=await snapshot(db);
 expect(await commit(db,delta,id,6)).toEqual({ok:false,conflict:true,currentRevision:7});expect(await snapshot(db)).toEqual(before);
 expect(await receipt(db,delta,id,6)).toMatchObject({ok:false,unconfirmed:true});
});
it('serializes overlapping isolated calls with one winner; exact duplicate commands share one durable receipt',async()=>{
 const {delta}=changed(),id=randomUUID();const results=await Promise.all([commit(db,delta,id),commit(db,delta,id)]);
 expect(results.map(x=>x.replayed)).toEqual([false,true]);expect((await snapshot(db)).revision).toBe(8);
 const other=await commit(db,delta,randomUUID());expect(other).toEqual({ok:false,conflict:true,currentRevision:8});
});
it.each(['anon','authenticated'])('denies %s at the function boundary and denies direct-table access',async role=>{
 const {delta}=changed();await db.exec('set role '+role);
 try{await expect(commit(db,delta,randomUUID())).rejects.toThrow(/permission denied/);await expect(db.query('select * from houseos_shared_documents')).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role')}
 expect((await snapshot(db)).revision).toBe(7);
});
it('permits the existing server role RPC without table access; rejects cross-property and actor substitution',async()=>{
 const {delta}=changed();await db.exec('set role service_role');
 try{
  await expect(db.query('select * from houseos_shared_documents')).rejects.toThrow(/permission denied/);
  await expect(commit(db,delta,randomUUID(),7,'other-property')).rejects.toThrow(/authority required/);
  await expect(commit(db,delta,randomUUID(),7,property,'Synthetic human')).rejects.toThrow(/authority required/);
  expect((await commit(db,delta,randomUUID())).ok).toBe(true);
 }finally{await db.exec('reset role')}
});
it('rolls back the state and revision journal if the atomic receipt cannot be inserted',async()=>{
 const {delta}=changed(),id=randomUUID(),before=await snapshot(db),events=(await db.query('select * from houseos_operational_events order by id')).rows;
 await db.exec("create function synthetic_fail_receipt() returns trigger language plpgsql as $$begin if new.event_type='FRONT_DESK_HOUSE_COMMITTED' then raise exception 'Synthetic receipt failure';end if;return new;end$$;create trigger synthetic_fail_receipt before insert on houseos_operational_events for each row execute function synthetic_fail_receipt();");
 try{await expect(commit(db,delta,id)).rejects.toThrow(/Synthetic receipt failure/);expect(await snapshot(db)).toEqual(before);expect((await db.query('select * from houseos_operational_events order by id')).rows).toEqual(events);expect(await receipt(db,delta,id)).toMatchObject({unconfirmed:true});}
 finally{await db.exec('drop trigger synthetic_fail_receipt on houseos_operational_events;drop function synthetic_fail_receipt()')}
});
it.each(['financial','human','outcome','audit','duplicate','history'])('denies %s changes without altering canonical records',async kind=>{
 const {delta}=changed(),bad=structuredClone(delta),before=await snapshot(db);
 if(kind==='financial')(bad as any).payments=[];
 if(kind==='human')bad.caseUpserts.find(x=>x.id===caseRow(1).id)!.humanAttribution={forged:true};
 if(kind==='outcome')(bad.caseUpserts.find(x=>x.id===caseRow(1).id)!.noShow as any).contactNote='Forged';
 if(kind==='audit')bad.auditAdditions=[{...auditRow('ORIGINAL-AUDIT'),record:'Replaced'}];
 if(kind==='duplicate')bad.caseUpserts.push(bad.caseUpserts[0]);
 if(kind==='history')bad.caseUpserts.find(x=>x.id===caseRow(1).id)!.commissioningDisposition={forged:true};
 await expect(commit(db,bad,randomUUID())).rejects.toThrow();expect(await snapshot(db)).toEqual(before);
});
it('keeps installed history guards active and unchanged',async()=>{
 const functions=(await db.query<any>("select proname,md5(pg_get_functiondef(oid)) hash from pg_proc where proname in ('houseos_guard_case_commissioning_history','houseos_commit_shared_documents','houseos_journal_shared_revision') order by proname")).rows;
 expect(functions).toEqual([{proname:'houseos_commit_shared_documents',hash:'7d3fd667037ea6cfd5cfdf274834d09b'},{proname:'houseos_guard_case_commissioning_history',hash:'9ce8b34e2fc3d22ca5e1620dd83fef32'},{proname:'houseos_journal_shared_revision',hash:'0bedc08c4966b663db6097f3417004dc'}]);
});
it('refuses installation into a database without the active history guard/journal',async()=>{
 const isolated=new IsolatedDatabase();try{
  await isolated.exec(schemaSQL);await isolated.exec(readFileSync('tests/fixtures/front-desk-bounded-save/installed-contract.sql','utf8'));
  await expect(isolated.exec(readFileSync('database/proposals/front_desk_bounded_save.sql','utf8'))).rejects.toThrow(/Active canonical history guard/);
  await isolated.exec('rollback');expect((await isolated.query<any>("select to_regprocedure('public.houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)') value")).rows[0].value).toBeNull();
 }finally{await isolated.close()}
});
