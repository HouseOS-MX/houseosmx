import {beforeAll,beforeEach,afterAll,afterEach,it,expect,vi} from 'vitest';
import type {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {database,house,seed,snapshot,commit,receipt,auditRow,actor,property} from './helpers/front-desk-bounded-save-fixture';
import {frontDeskHouseDelta} from '@/domain/front-desk-house-write';
import {saveFrontDeskHouseChanges} from '@/server/house-store';
let db:PGlite;
const recovery=readFileSync('database/proposals/front_desk_bounded_save_recovery.sql','utf8');
beforeAll(async()=>{db=await database()},30000);afterAll(()=>db?.close());
beforeEach(async()=>{
 await db.exec('reset role;truncate houseos_shared_documents,houseos_operational_events');
 // Each case starts with the reviewed writer, never by restoring operational data.
 const sql=readFileSync('database/proposals/front_desk_bounded_save.sql','utf8');
 const fn=sql.match(/create function public\.houseos_commit_front_desk_house_delta\([\s\S]*?end\$\$;/)![0].replace('create function','create or replace function');
 await db.exec(fn);
 const state=house();state.auditTrail=Array.from({length:300},(_,i)=>({id:'ORIGINAL-'+i,before:{original:true},after:{retained:true}}));await seed(db,state);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs()});
const change=(before:any,n=1)=>({...before,guestCases:before.guestCases.map((g:any)=>({...g,noShow:{...g.noShow,lastObservedAt:`2026-11-13T18:${String(n).padStart(2,'0')}:00Z`}})),auditTrail:[auditRow('NEW-'+n),...before.auditTrail]});

it('keeps reviewed validation/merge and durable-receipt code byte-identical around the alternate writer',()=>{
 const original=readFileSync('database/proposals/front_desk_bounded_save.sql','utf8').match(/create function public\.houseos_commit_front_desk_house_delta\([\s\S]*?end\$\$;/)![0];
 const alternate=recovery.match(/create or replace function public\.houseos_commit_front_desk_house_delta\([\s\S]*?end\$\$;/)![0];
 const prefix=(s:string)=>s.slice(s.indexOf(' fingerprint:=public.'),s.includes(' -- Compatibility recovery:')?s.indexOf(' -- Compatibility recovery:'):s.indexOf(' stamp:='));
 const compact=' -- The unchanged H1B engine below restores the full canonical archive.\n -- Carry only operational state through this compatibility wrapper.\n next_state:=h.state_json-\'developmentTaskArchive\';';
 expect(prefix(alternate).replace(compact,' next_state:=h.state_json;')).toBe(prefix(original));
 expect(alternate.slice(alternate.indexOf(' receipt:=jsonb_build_object(\'ok\',true'))).toBe(original.slice(original.indexOf(' receipt:=jsonb_build_object(\'ok\',true')));
});

it('negative control: unchanged legacy guards do not prevent old application audit truncation',async()=>{
 const before=(await snapshot(db)).state_json,oldWriter={...before,auditTrail:[auditRow('OLD-WRITER'),...before.auditTrail].slice(0,250)};
 const result=(await db.query<any>('select houseos_save_shared_document($1,$2::jsonb,$3,$4) result',['house',JSON.stringify(oldWriter),7,actor])).rows[0].result;
 expect(result.ok).toBe(true);const after=(await snapshot(db)).state_json;
 expect(after.auditTrail).toHaveLength(250);expect(after.auditTrail.some((a:any)=>a.id==='ORIGINAL-299')).toBe(false);
 console.log(JSON.stringify({evidence:'ISOLATED_NEGATIVE_CONTROL',stockAppRollbackSafe:false,guardDidNotPreventAuditTruncation:true,originalAudits:300,retainedOriginalAudits:249}));
});
it('preserves all 300 original audits and resumes consecutive real-adapter saves after compatibility recovery',async()=>{
 await db.exec(recovery);const paths:string[]=[];
 vi.stubEnv('SUPABASE_URL','https://recovery.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC_RECOVERY');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');
 vi.spyOn(console,'info').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{
  if(!url.startsWith('https://recovery.synthetic.invalid/rest/v1/rpc/'))throw Error('Non-fixture network blocked');
  const name=new URL(url).pathname.split('/').at(-1)!;paths.push(name);expect(name).toBe('houseos_commit_front_desk_house_delta');
  const b=JSON.parse(String(init.body)),result=(await db.query<any>('select houseos_commit_front_desk_house_delta($1,$2,$3,$4,$5::jsonb) result',[b.p_property,b.p_actor,b.p_request,b.p_revision,JSON.stringify(b.p_delta)])).rows[0].result;
  return Response.json(result);
 }));
 for(let n=1;n<=2;n++){
  const before=await snapshot(db),next=change(before.state_json,n),result=await saveFrontDeskHouseChanges({scope:'house',revision:before.revision,state:before.state_json,updatedAt:'2026-11-13T18:00:00Z',updatedBy:actor},next,randomUUID());
  expect(result.ok).toBe(true);expect((await snapshot(db)).state_json).toEqual(next);
 }
 const after=await snapshot(db);expect(after.revision).toBe(9);expect(after.state_json.auditTrail).toHaveLength(302);
 expect(after.state_json.auditTrail.slice(2).map((x:any)=>x.id)).toEqual(Array.from({length:300},(_,i)=>'ORIGINAL-'+i));
 expect(paths).toHaveLength(2);expect(vi.mocked(fetch).mock.calls.every(([,init])=>Buffer.byteLength(String(init?.body))<5000)).toBe(true);
});
it('preserves earlier receipts and makes repeated delivery after recovery idempotent',async()=>{
 const before=(await snapshot(db)).state_json,delta=frontDeskHouseDelta(before,change(before)),id=randomUUID();
 const first=await commit(db,delta,id);await db.exec(recovery);
 expect(await receipt(db,delta,id)).toEqual({...first,replayed:true});expect(await commit(db,delta,id)).toEqual({...first,replayed:true});expect((await snapshot(db)).revision).toBe(8);
 const now=(await snapshot(db)).state_json,nextDelta=frontDeskHouseDelta(now,change(now,2)),newId=randomUUID(),next=await commit(db,nextDelta,newId,8);
 expect(next.revision).toBe(9);expect(await commit(db,nextDelta,newId,8)).toEqual({...next,replayed:true});
 expect((await snapshot(db)).state_json.auditTrail).toHaveLength(302);
});
it('does not change original transaction/history functions, triggers, ownership or the new RPC ACL',async()=>{
 const before=(await db.query<any>("select oid,proname,proowner,proacl,md5(pg_get_functiondef(oid)) fingerprint from pg_proc where proname in ('houseos_commit_shared_documents','houseos_save_shared_document','houseos_guard_case_commissioning_history','houseos_journal_shared_revision','houseos_front_desk_house_fingerprint','houseos_read_front_desk_house_receipt','houseos_commit_front_desk_house_delta') order by proname")).rows;
 const triggers=(await db.query("select tgname,tgfoid,tgenabled from pg_trigger where tgrelid='houseos_shared_documents'::regclass and not tgisinternal order by tgname")).rows;
 await db.exec(recovery);
 const after=(await db.query<any>("select oid,proname,proowner,proacl,md5(pg_get_functiondef(oid)) fingerprint from pg_proc where proname in ('houseos_commit_shared_documents','houseos_save_shared_document','houseos_guard_case_commissioning_history','houseos_journal_shared_revision','houseos_front_desk_house_fingerprint','houseos_read_front_desk_house_receipt','houseos_commit_front_desk_house_delta') order by proname")).rows;
 for(let i=0;i<before.length;i++)expect(after[i]).toEqual(before[i].proname==='houseos_commit_front_desk_house_delta'?{...before[i],fingerprint:after[i].fingerprint}:before[i]);
 expect(after.find(x=>x.proname==='houseos_commit_front_desk_house_delta').fingerprint).not.toBe('1b829d1da85503b30a7543d804d465e8');
 expect((await db.query("select tgname,tgfoid,tgenabled from pg_trigger where tgrelid='houseos_shared_documents'::regclass and not tgisinternal order by tgname")).rows).toEqual(triggers);
});
it('commits a new operation under service-role authority with no direct table grant and still rejects actor/property substitution',async()=>{
 const before=(await snapshot(db)).state_json,delta=frontDeskHouseDelta(before,change(before));await db.exec(recovery);await db.exec('set role service_role');
 try{expect((await commit(db,delta,randomUUID())).ok).toBe(true);await expect(db.query('select * from houseos_shared_documents')).rejects.toThrow(/permission denied/);await expect(commit(db,delta,randomUUID(),8,'OTHER')).rejects.toThrow(/authority/);await expect(commit(db,delta,randomUUID(),8,property,'Human')).rejects.toThrow(/authority/);}finally{await db.exec('reset role')}
});
it('rolls back the legacy inner save and revision journal if receipt insertion fails',async()=>{
 const before=await snapshot(db),delta=frontDeskHouseDelta(before.state_json,change(before.state_json));await db.exec(recovery);
 const events=(await db.query('select * from houseos_operational_events order by id')).rows;
 await db.exec("create function recovery_fail_receipt() returns trigger language plpgsql as $$begin if new.event_type='FRONT_DESK_HOUSE_COMMITTED' then raise exception 'Synthetic receipt failure';end if;return new;end$$;create trigger recovery_fail_receipt before insert on houseos_operational_events for each row execute function recovery_fail_receipt();");
 try{await expect(commit(db,delta,randomUUID())).rejects.toThrow(/Synthetic receipt failure/);expect(await snapshot(db)).toEqual(before);expect((await db.query('select * from houseos_operational_events order by id')).rows).toEqual(events);}finally{await db.exec('drop trigger recovery_fail_receipt on houseos_operational_events;drop function recovery_fail_receipt()')}
});
it('returns a bounded conflict instead of stalling or replacing a newer writer',async()=>{
 const before=(await snapshot(db)).state_json,delta=frontDeskHouseDelta(before,change(before));await db.exec(recovery);
 expect(await commit(db,delta,randomUUID(),6)).toEqual({ok:false,conflict:true,currentRevision:7});expect((await snapshot(db)).revision).toBe(7);
});
it('does not silently reapply recovery SQL after its committed state has changed',async()=>{
 await db.exec(recovery);await expect(db.exec(recovery)).rejects.toThrow(/source differs/);await db.exec('rollback');
 const before=(await snapshot(db)).state_json;expect((await commit(db,frontDeskHouseDelta(before,change(before)),randomUUID())).ok).toBe(true);
});
