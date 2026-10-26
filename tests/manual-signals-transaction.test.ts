import {afterAll,beforeAll,beforeEach,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {actor,manager,OWNER,WELCOME,BATHROOM,AUTOMATIC,registration,update,fixtureDatabase,reset,rpc} from './manual-signals-fixture';
let db:PGlite;beforeAll(async()=>{db=await fixtureDatabase();},30000);beforeEach(()=>reset(db));afterAll(async()=>{await db?.close();});
const count=async(table:string,where='true')=>(await db.query<{n:number}>('select count(*)::int n from public.'+table+' where '+where)).rows[0].n;
it('records both WATCHING / ATTENTION issues with active Standards, one retained source and human audits',async()=>{
 const r=await rpc(db,registration());expect(r.created).toBe(2);expect(r.signalIds).toHaveLength(2);
 const rows=(await db.query("select * from public.houseos_signals where signal_key like 'manual-review:%'")).rows as any[];
 expect(rows.map(s=>s.standard_id).sort()).toEqual([WELCOME,BATHROOM].sort());for(const s of rows){expect(s).toMatchObject({status:'WATCHING',severity:'ATTENTION',polarity:'RISK',signal_type:'ANOMALY',subject_id:r.sourceId});expect(s.metrics_json.manual.createdBy.actorUserId).toBe(OWNER);expect(s.source_json).toEqual([{sourceId:r.sourceId}]);expect(s.metrics_json.manual.revision).toBe(1);}
 expect(await count('houseos_operational_events',"entity_type='MANUAL_SIGNAL_SOURCE'")).toBe(1);expect(await count('houseos_operational_events',"event_type='MANUAL_SIGNAL_REGISTERED'")).toBe(2);
 const src=(await db.query<any>('select payload_json from public.houseos_operational_events where id=$1',[r.sourceId])).rows[0].payload_json;
 expect(src).toMatchObject({screenshotArchived:false,allegationsUnverified:true,source:{publicationDate:null,url:null,stayMonth:'2026-10',score:4.9}});expect(src.source.text).toContain('The showers were covered in mould.');
});
it('replays a lost response and deduplicates a fresh identical registration without overwriting closed records',async()=>{
 const cmd=registration(),r=await rpc(db,cmd);const again=await rpc(db,cmd);expect(again.replayed).toBe(true);
 const dismissed={...update(r.signalIds[0],1,'DISMISSED'),reason:'Synthetic review determined no further action justified.'};await rpc(db,dismissed,manager);
 const fresh=await rpc(db,{...cmd,operationId:randomUUID()});expect(fresh).toMatchObject({created:0,duplicates:2});expect(await count('houseos_signals')).toBe(3);expect((await db.query<any>('select status from public.houseos_signals where id=$1',[r.signalIds[0]])).rows[0].status).toBe('DISMISSED');
});
it('allows a manager finding, requires verification to resolve, and reopens without losing the report or history',async()=>{
 const r=await rpc(db,registration()),id=r.signalIds[1];await rpc(db,update(id),manager);
 await expect(rpc(db,update(id,2,'RESOLVED'),manager)).rejects.toThrow(/verification/);
 const done={...update(id,2,'RESOLVED'),actionTaken:'Synthetic confirmed mould corrected.',verificationEvidence:'Synthetic documented reinspection confirms the required outcome.',verified:true};await rpc(db,done,manager);
 expect((await rpc(db,done,manager)).replayed).toBe(true);
 await expect(rpc(db,update(id,3,'WATCHING'),manager)).rejects.toThrow(/reason/);
 await rpc(db,{...update(id,3,'WATCHING'),reason:'Synthetic new evidence requires review.'},manager);
 expect(await count('houseos_operational_events',"entity_type='MANUAL_SIGNAL_SOURCE'")).toBe(1);
 expect(await count('houseos_operational_events',"entity_id='"+id+"' and entity_type='MANUAL_SIGNAL'")).toBe(4);
 expect((await db.query<any>('select status,metrics_json,resolution_json from public.houseos_signals where id=$1',[id])).rows[0]).toMatchObject({status:'WATCHING',metrics_json:{manual:{revision:4}},resolution_json:{}});
});
it('does not close a signal merely because corrective work is recorded',async()=>{const r=await rpc(db,registration());await rpc(db,{...update(r.signalIds[0]),actionTaken:'Synthetic action completed; verification still pending.'},manager);expect((await db.query<any>('select status from public.houseos_signals where id=$1',[r.signalIds[0]])).rows[0].status).toBe('ACTIVE');});
it('preserves the other manager update and rejects a stale revision',async()=>{const r=await rpc(db,registration()),a=update(r.signalIds[0]),b={...update(r.signalIds[0]),note:'A different finding'};const outcomes=await Promise.allSettled([rpc(db,a,manager),rpc(db,b,manager)]);expect(outcomes.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect(outcomes.filter(x=>x.status==='rejected')).toHaveLength(1);expect((outcomes.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.message).toContain('changed elsewhere');});
it('deduplicates identical status retries with a different operation ID',async()=>{const r=await rpc(db,registration()),cmd=update(r.signalIds[0]);await rpc(db,cmd,manager);expect(await rpc(db,{...cmd,operationId:randomUUID()},manager)).toMatchObject({unchanged:true});expect(await count('houseos_operational_events',"event_type='MANUAL_SIGNAL_UPDATED'")).toBe(1);});
it('rolls back source, every signal and audit if any required audit write fails',async()=>{
 await db.exec("create function public.test_reject_signal_audit() returns trigger language plpgsql as $$begin if new.event_type='MANUAL_SIGNAL_REGISTERED' then raise exception 'Synthetic audit failure';end if;return new;end$$;create trigger test_audit_failure before insert on public.houseos_operational_events for each row execute function public.test_reject_signal_audit();");
 try{await expect(rpc(db,registration())).rejects.toThrow('Synthetic audit failure');expect(await count('houseos_operational_events')).toBe(0);expect(await count('houseos_signals')).toBe(1);}finally{await db.exec('drop trigger test_audit_failure on public.houseos_operational_events;drop function public.test_reject_signal_audit();');}
});
it('rejects a wrong-property or inactive Standard without leaving partial registration',async()=>{
 await db.query("update public.houseos_standards set status='RETIRED' where id=$1",[BATHROOM]);await expect(rpc(db,registration())).rejects.toThrow(/active/);expect(await count('houseos_signals')).toBe(1);expect(await count('houseos_operational_events')).toBe(0);
 await expect(rpc(db,registration(),actor,'another-property')).rejects.toThrow(/Apapacho/);
});
it('denies manager creation, inactive actors and manual edits to automatic source records',async()=>{
 await expect(rpc(db,registration(),manager)).rejects.toThrow(/Owner/);await expect(rpc(db,update(AUTOMATIC),manager)).rejects.toThrow(/Only manual/);
 await db.query('update public.houseos_users set active=false where id=$1',[OWNER]);await expect(rpc(db,registration())).rejects.toThrow(/active management/);
});
it('preserves Standards, unrelated automatic records and immutable source text across lifecycle changes',async()=>{
 const standards=(await db.query('select * from public.houseos_standards order by id')).rows,automatic=(await db.query('select * from public.houseos_signals where id=$1',[AUTOMATIC])).rows;
 const r=await rpc(db,registration());await rpc(db,update(r.signalIds[0]),manager);
 expect((await db.query('select * from public.houseos_standards order by id')).rows).toEqual(standards);expect((await db.query('select * from public.houseos_signals where id=$1',[AUTOMATIC])).rows).toEqual(automatic);
 const altered=registration();altered.source={...altered.source,text:altered.source.text+' Changed'};altered.source.url='https://example.test/review/one';
 await rpc(db,altered);await expect(rpc(db,{...altered,operationId:randomUUID(),source:{...altered.source,text:'Replacement evidence'}})).rejects.toThrow(/different evidence/);
});
it('does not give anonymous or authenticated database clients RPC execution',async()=>{
 const p=(await db.query<any>("select has_function_privilege('anon','public.houseos_operate_manual_signal(text,jsonb,jsonb)','EXECUTE') a,has_function_privilege('authenticated','public.houseos_operate_manual_signal(text,jsonb,jsonb)','EXECUTE') b,has_function_privilege('service_role','public.houseos_operate_manual_signal(text,jsonb,jsonb)','EXECUTE') c")).rows[0];expect(p).toEqual({a:false,b:false,c:true});
 await db.exec('set role authenticated');try{await expect(rpc(db,registration())).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role');}
});
it('rejects operation-ID reuse for a changed command',async()=>{const cmd=registration();await rpc(db,cmd);await expect(rpc(db,{...cmd,issues:[{...cmd.issues[0],title:'Changed title'}]})).rejects.toThrow(/different action/);});
it('does not duplicate an unknown-URL review when a URL is later supplied',async()=>{const cmd=registration();await rpc(db,cmd);await expect(rpc(db,{...cmd,operationId:randomUUID(),source:{...cmd.source,url:'https://example.test/review/one'}})).rejects.toThrow(/different evidence/);expect(await count('houseos_signals')).toBe(3);expect(await count('houseos_operational_events',"entity_type='MANUAL_SIGNAL_SOURCE'")).toBe(1);});
it('fails closed for missing evidence and missing management capability',async()=>{await expect(rpc(db,{...registration(),source:{platform:'Hostelworld'}})).rejects.toThrow(/source evidence/);await expect(rpc(db,registration(),{...actor,capability:null} as any)).rejects.toThrow(/management actor/);expect(await count('houseos_operational_events')).toBe(0);});
it('audits responsible-function reassignment without changing the original report',async()=>{const r=await rpc(db,registration());await rpc(db,{...update(r.signalIds[1]),responsibleFunction:'Maintenance'},manager);const e=(await db.query<any>("select payload_json from houseos_operational_events where event_type='MANUAL_SIGNAL_UPDATED'")).rows[0].payload_json;expect(e).toMatchObject({previousResponsibleFunction:'Housekeeping / Maintenance',responsibleFunction:'Maintenance'});expect(await count('houseos_operational_events',"entity_type='MANUAL_SIGNAL_SOURCE'")).toBe(1);});
it('fails closed without changing a signal when its original evidence is missing',async()=>{const r=await rpc(db,registration());await db.query('delete from houseos_operational_events where id=$1',[r.sourceId]);await expect(rpc(db,update(r.signalIds[0]),manager)).rejects.toThrow(/Original source evidence/);expect((await db.query<any>('select status from houseos_signals where id=$1',[r.signalIds[0]])).rows[0].status).toBe('WATCHING');});
it('rolls back a signal update and its receipt when the human audit cannot be saved',async()=>{
 const r=await rpc(db,registration()),before=(await db.query('select * from houseos_signals where id=$1',[r.signalIds[0]])).rows;
 await db.exec("create function public.test_reject_update_audit() returns trigger language plpgsql as $$begin if new.event_type='MANUAL_SIGNAL_UPDATED' then raise exception 'Synthetic update audit failure';end if;return new;end$$;create trigger test_update_audit_failure before insert on public.houseos_operational_events for each row execute function public.test_reject_update_audit();");
 try{await expect(rpc(db,update(r.signalIds[0]),manager)).rejects.toThrow('Synthetic update audit failure');expect((await db.query('select * from houseos_signals where id=$1',[r.signalIds[0]])).rows).toEqual(before);expect(await count('houseos_operational_events',"entity_type='MANUAL_SIGNAL_COMMAND'")).toBe(1);}
 finally{await db.exec('drop trigger test_update_audit_failure on public.houseos_operational_events;drop function public.test_reject_update_audit();');}
});
