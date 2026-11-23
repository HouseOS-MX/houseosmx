import {beforeAll,beforeEach,afterAll,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {fixtureDatabase,reset,document,requirement,OWNER,OTHER,PROPERTY,id} from './commissioning-reset-fixture';
import {attentionSelection,attentionSelectionText,attentionHistoryCommand,ATTENTION_SELECTION_DIGEST,type AttentionSelection} from '@/domain/requirement-attention-history';
import {mergeNoShowSource,newNoShowCaseControl,type NoShowSourceObservation} from '@/domain/front-desk-no-show';

let db:PGlite,day:string,selection:AttentionSelection,digest:string,installedBefore:unknown;
const scope='requirement-attention-history-v1:'+PROPERTY;
const sql=readFileSync('database/proposals/selected_requirement_attention_history.sql','utf8');
const contextOptimization=readFileSync('database/proposals/selected_requirement_attention_context_performance.sql','utf8');
const originalReaders=readFileSync('tests/fixtures/selected-history-installed-readers.sql','utf8');
const query=async<T=any>(q:string,p:unknown[]=[])=> (await db.query<T>(q,p)).rows;
const preview=async(actor=OWNER,s=selection)=>(await query('select houseos_preview_selected_attention($1,$2,$3::jsonb) v',[actor,PROPERTY,JSON.stringify(s)]))[0].v;
const commit=async(token:string,request=randomUUID(),reason='Owner-selected administrative attention history',actor=OWNER,s=selection)=>(await query('select houseos_record_selected_attention($1,$2,$3::jsonb,$4,$5,$6) v',[actor,PROPERTY,JSON.stringify(s),request,token,reason]))[0].v;
const hidden=async()=>(await query('select houseos_current_commissioning_baseline($1) v',[PROPERTY]))[0].v.proofs.map((x:any)=>x.id);
const snapshots=async()=>({requirements:await query('select * from houseos_requirements order by id'),documents:await query('select * from houseos_shared_documents where scope<>$1 order by scope',[scope]),events:await query('select * from houseos_operational_events order by id')});

beforeAll(async()=>{db=await fixtureDatabase();await db.exec(readFileSync('database/proposals/commissioning_full_baseline.sql','utf8'));await db.exec(originalReaders);},30000);
afterAll(()=>db?.close());
beforeEach(async()=>{
 await db.exec('drop trigger if exists houseos_selected_attention_preservation on houseos_shared_documents;drop function if exists houseos_preserve_selected_attention(),houseos_record_selected_attention(uuid,text,jsonb,uuid,text,text),houseos_read_selected_attention_receipt(uuid,text,uuid),houseos_preview_selected_attention(uuid,text,jsonb),houseos_selected_attention_snapshot(text,jsonb),houseos_attention_context(uuid),houseos_attention_selection_digest(jsonb)');
 await db.exec('truncate houseos_shared_documents,houseos_requirements,houseos_operational_events,houseos_users cascade');await reset(db);
 day=(await query("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') d"))[0].d;
 await db.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{operatingDate}',to_jsonb($1::text)) where scope='house'",[day]);
 for(let n=1;n<=51;n++)await requirement(db,n,{source_ref:'stayover:r-'+n+':unit-'+n+':'+day},false);
 await requirement(db,64,{source:'MAINTENANCE',source_ref:'maintenance:kept',subject_type:'MAINTENANCE',maintenance_id:'kept-ticket',status:'IN_PROGRESS'},false);
 await requirement(db,65,{source:'SYSTEM',source_ref:'unreviewed',subject_type:'OTHER',policy_json:{source:'SOURCE_TRUTH'}},false);
 const rows=await query("select id,to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"updatedAt\",md5(to_jsonb(r)::text) as \"rowHash\" from houseos_requirements r order by id");
 selection=attentionSelection({schemaVersion:1,propertyId:PROPERTY,reviewedAt:'2026-11-23T14:04:38.283000Z',keepMaintenance:rows[51],versions:rows.slice(0,51)});
 digest=createHash('sha256').update(attentionSelectionText(selection)).digest('hex');
 // Only the opaque allowlist digest changes for a wholly synthetic population.
 // The installed proposal still binds the PRIVATE, reviewed real 51 versions.
 await db.exec(originalReaders);
 installedBefore=await query("select proname,pg_get_functiondef(oid) definition,proacl::text acl,proconfig from pg_proc where proname in('houseos_same_managed_confirmation','houseos_commissioning_owner','houseos_commissioning_baseline_rows','houseos_preview_commissioning_reset','houseos_reset_commissioning_backlog','houseos_preserve_commissioning_baseline') order by proname");
 await db.exec(sql.replaceAll(ATTENTION_SELECTION_DIGEST,digest));
 // Keep the actual installed scalar readers as isolated equivalence oracles.
 for(const [original,isolated] of [['houseos_selected_attention_snapshot','fixture_old_selected_snapshot'],['houseos_current_commissioning_baseline','fixture_old_selected_reader']]){
  const definition=(await query('select pg_get_functiondef(oid) def from pg_proc where proname=$1',[original]))[0].def;
  await db.exec(definition.replace('public.'+original+'(', 'public.'+isolated+'('));
 }
 const snapshotHash=(await query("select md5(prosrc) h from pg_proc where proname='houseos_selected_attention_snapshot'"))[0].h;
 // Only the synthetic manifest digest changes the installed snapshot's body hash.
 await db.exec(contextOptimization.replaceAll(ATTENTION_SELECTION_DIGEST,digest).replace('5f49c6ed7126c17352a5708125e0bc9f',snapshotHash));
},30000);

const rebindSyntheticSelection=async()=>{
 const rows=await query("select id,to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"updatedAt\",md5(to_jsonb(r)::text) as \"rowHash\" from houseos_requirements r where id=any($1::uuid[]) order by id",[selection.versions.map(v=>v.id)]);
 selection={...selection,versions:rows};const next=createHash('sha256').update(attentionSelectionText(selection)).digest('hex');
 for(const name of ['houseos_selected_attention_snapshot','fixture_old_selected_snapshot','houseos_record_selected_attention']){
  const definition=(await query('select pg_get_functiondef(oid) def from pg_proc where proname=$1',[name]))[0].def;
  await db.exec(definition.replaceAll(digest,next));
 }digest=next;
};
it('bulk context preserves the complete scalar snapshot/token and legacy reader for null, case, event, No-show and unknown evidence',async()=>{
 await query("update houseos_requirements set guest_case_id=case when id=$1 then 'case-1' when id=$2 then 'FD-AUTO-NOSHOW-fixture' end,event_id=case when id=$3 then 'event-1' end,source=case when id=$2 then 'GUEST' else source end,policy_json=case when id=$2 then '{\"standardId\":\"std-frontdesk-noshow\"}'::jsonb else policy_json end where id=any($4::uuid[])",[id(1),id(2),id(3),[id(1),id(2),id(3)]]);
 const cases=[{id:'case-1',status:'OPEN',blockedUnitIds:['unit-1'],unknown:{proof:'retained'}},{id:'FD-AUTO-NOSHOW-fixture',category:'No-show',time:'12:00',noShow:{observedAt:'first',lastObservedAt:'first',detectedAt:'original',unknown:'retained'}}];
 const events=[{id:'event-1',date:day,status:'PUBLISHED',unknown:{proof:'retained'}}];
 await document(db,'house',{operatingDate:day,guestCases:cases});await document(db,'tools',{calendarEvents:events});await rebindSyntheticSelection();
 const compare=async()=>{
  const actual=(await query('select houseos_selected_attention_snapshot($1,$2::jsonb) v',[PROPERTY,JSON.stringify(selection)]))[0].v;
  const original=(await query('select fixture_old_selected_snapshot($1,$2::jsonb) v',[PROPERTY,JSON.stringify(selection)]))[0].v;
  expect(actual).toEqual(original);return actual;
 };
 const first=await compare();expect(first.complete).toBe(true);expect(Object.keys(first.entries)).toHaveLength(51);
 cases[1].time='13:00';cases[1].noShow!.observedAt='later';cases[1].noShow!.lastObservedAt='later';await document(db,'house',{operatingDate:day,guestCases:cases},2);
 expect((await compare()).token).toBe(first.token);
 await commit((await preview()).token);
 expect((await query('select fixture_old_selected_reader($1) v',[PROPERTY]))[0].v).toEqual((await query('select houseos_current_commissioning_baseline($1) v',[PROPERTY]))[0].v);
 cases[0].unknown!.proof='new evidence';events[0].unknown.proof='new event evidence';await document(db,'house',{operatingDate:day,guestCases:cases},3);await document(db,'tools',{calendarEvents:events},2);
 const old=(await query('select fixture_old_selected_reader($1) v',[PROPERTY]))[0].v;
 expect((await query('select houseos_current_commissioning_baseline($1) v',[PROPERTY]))[0].v).toEqual(old);expect(old.proofs.map((v:any)=>v.id)).not.toContain(id(1));expect(old.proofs.map((v:any)=>v.id)).not.toContain(id(3));
});
it.each(['case','event'])('bulk context retains scalar duplicate linked %s failure',async(kind)=>{
 await query(`update houseos_requirements set ${kind==='case'?'guest_case_id':'event_id'}='duplicate' where id=$1`,[id(1)]);
 await document(db,kind==='case'?'house':'tools',kind==='case'?{operatingDate:day,guestCases:[{id:'duplicate'},{id:'duplicate'}]}:{calendarEvents:[{id:'duplicate',date:day},{id:'duplicate',date:day}]});await rebindSyntheticSelection();
 await expect(query('select fixture_old_selected_snapshot($1,$2::jsonb)',[PROPERTY,JSON.stringify(selection)])).rejects.toThrow(/more than one row/);
 await expect(preview()).rejects.toThrow(/more than one row/);
});

it('retires only 51 selected versions, leaving Maintenance, unselected work, original sources and history unchanged',async()=>{
 const before=await snapshots(),p=await preview();expect(p.available).toBe(true);expect(p.approvedTargets).toBe(51);expect(p.selectionDigest).toBe(digest);
 const receipt=await commit(p.token);expect(receipt).toMatchObject({actualRetired:51,maintenanceKept:1,removed:0,actor:'Synthetic Owner',actorUserId:OWNER,recordedOperatingDate:day});
 const after=await snapshots();expect(after.requirements).toEqual(before.requirements);expect(after.documents).toEqual(before.documents);expect(after.events).toHaveLength(before.events.length+1);expect(await hidden()).toEqual(selection.versions.map(v=>v.id));
 expect(await hidden()).not.toContain(id(64));expect(await hidden()).not.toContain(id(65));
});
it('skips completed approved targets without adopting versions and records only the 38 exact remaining entries',async()=>{
 await query("update houseos_requirements set status='VERIFIED',updated_at=now() where id=any($1::uuid[])",[selection.versions.slice(0,13).map(v=>v.id)]);
 const before=await snapshots(),p=await preview();expect(p).toMatchObject({available:true,complete:true,approvedTargets:51,actualRetired:38,alreadyVerifiedSkipped:13});
 const request=randomUUID(),r=await commit(p.token,request);expect(r).toMatchObject({approvedTargets:51,actualRetired:38,alreadyVerifiedSkipped:13,outcome:'HISTORY_RECORDED',removed:0,maintenanceKept:1});
 const after=await snapshots();expect(after.requirements).toEqual(before.requirements);expect(after.documents).toEqual(before.documents);
 const entries=(await query('select state_json->\'entries\' entries from houseos_shared_documents where scope=$1',[scope]))[0].entries;expect(Object.keys(entries)).toHaveLength(38);
 expect(Object.values(entries).map((e:any)=>e.id).sort()).toEqual(selection.versions.slice(13).map(v=>v.id));expect(await hidden()).toHaveLength(38);
 expect((await query('select houseos_read_selected_attention_receipt($1,$2,$3) v',[OWNER,PROPERTY,request]))[0].v.receipt).toEqual(r);
 await query("update houseos_requirements set status='VERIFIED',updated_at=now() where id=$1",[id(14)]);
 expect(await commit(p.token,request)).toEqual({...r,replayed:true});expect(await query("select id from houseos_operational_events where event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED'")).toHaveLength(1);
});
it('records a recoverable no-action receipt when all approved targets are VERIFIED, with no history document or source mutation',async()=>{
 await query("update houseos_requirements set status='VERIFIED',updated_at=now() where id=any($1::uuid[])",[selection.versions.map(v=>v.id)]);
 const before=await snapshots(),p=await preview();expect(p).toMatchObject({available:true,complete:true,approvedTargets:51,actualRetired:0,alreadyVerifiedSkipped:51});
 const request=randomUUID(),r=await commit(p.token,request);expect(r).toMatchObject({approvedTargets:51,actualRetired:0,alreadyVerifiedSkipped:51,outcome:'NO_ACTION_REQUIRED',removed:0});
 expect(await query('select scope from houseos_shared_documents where scope=$1',[scope])).toEqual([]);
 const after=await snapshots();expect(after.requirements).toEqual(before.requirements);expect(after.documents).toEqual(before.documents);expect(after.events).toHaveLength(before.events.length+1);
 expect((await query('select houseos_read_selected_attention_receipt($1,$2,$3) v',[OWNER,PROPERTY,request]))[0].v.receipt).toEqual(r);expect(await commit(p.token,request)).toEqual({...r,replayed:true});
 expect((await commit(p.token)).conflict).toBe(true);expect(await hidden()).toEqual([]);
});
it('binds the full current partition and allows a fresh completed-target exclusion under the same original request after definite conflict',async()=>{
 const p=await preview(),request=randomUUID();await query("update houseos_requirements set status='VERIFIED',updated_at=now() where id=$1",[id(1)]);
 expect((await commit(p.token,request)).conflict).toBe(true);expect(await query("select id from houseos_operational_events where event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED'")).toEqual([]);
 const fresh=await preview();expect(fresh).toMatchObject({available:true,actualRetired:50,alreadyVerifiedSkipped:1});expect(fresh.token).not.toBe(p.token);
 expect(await commit(fresh.token,request)).toMatchObject({requestId:request,actualRetired:50,alreadyVerifiedSkipped:1});
});
it('rejects VERIFIED-to-reopened work between preview and commit and never re-adopts its new version',async()=>{
 await query("update houseos_requirements set status='VERIFIED',updated_at=now() where id=$1",[id(1)]);const p=await preview();expect(p.alreadyVerifiedSkipped).toBe(1);
 await query("update houseos_requirements set status='IN_PROGRESS',updated_at=now() where id=$1",[id(1)]);
 expect((await commit(p.token)).conflict).toBe(true);expect((await preview()).available).toBe(false);expect(await query('select scope from houseos_shared_documents where scope=$1',[scope])).toEqual([]);
});
it.each(['missing','other property VERIFIED','new lifecycle work'])('fails closed for %s instead of treating it as a completed exclusion',async(kind)=>{
 if(kind==='missing')await query('delete from houseos_requirements where id=$1',[id(1)]);
 if(kind==='other property VERIFIED')await query("update houseos_requirements set property_id='other',status='VERIFIED',updated_at=now() where id=$1",[id(1)]);
 if(kind==='new lifecycle work'){await query("update houseos_requirements set status='VERIFIED',updated_at=now() where id=$1",[id(1)]);await document(db,'requirement-lifecycle-v1',{controls:{[id(1)]:{statusOverride:'OPEN',updatedAt:new Date().toISOString()}}},2);}
 const p=await preview();expect(p.available).toBe(false);expect(p.invalidTargets).toBe(1);expect((await commit(p.token)).conflict).toBe(true);expect(await query("select id from houseos_operational_events where event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED'")).toEqual([]);
});
it('does not move an existing global baseline or its cutoff',async()=>{
 const p=(await query('select houseos_preview_commissioning_reset($1,$2,null) v',[OWNER,PROPERTY]))[0].v;
 await query('select houseos_reset_commissioning_backlog($1,$2,$3,$4,$5)',[OWNER,PROPERTY,randomUUID(),p.token,'Synthetic existing global baseline']);
 const old=await query('select * from houseos_shared_documents where scope=$1',['commissioning-reset-v1:'+PROPERTY]);
 await commit((await preview()).token);expect(await query('select * from houseos_shared_documents where scope=$1',['commissioning-reset-v1:'+PROPERTY])).toEqual(old);
 // The preserved legacy baseline still covers its own Maintenance/unselected rows.
 expect(await hidden()).toHaveLength(53);
});
it.each(['selected timestamp','selected fact','selected status','Maintenance','linked context','lifecycle','authority'])('rejects the whole action after %s changes between preview and commit',async(kind)=>{
 const p=await preview(),before=await query('select * from houseos_shared_documents where scope=$1',[scope]);
 if(kind==='selected timestamp')await query('update houseos_requirements set updated_at=now() where id=$1',[id(1)]);
 if(kind==='selected fact')await query("update houseos_requirements set observation='New fact' where id=$1",[id(1)]);
 if(kind==='selected status')await query("update houseos_requirements set status='WAITING_VERIFICATION' where id=$1",[id(1)]);
 if(kind==='Maintenance')await query("update houseos_requirements set updated_at=now() where id=$1",[id(64)]);
 if(kind==='linked context')await query("update houseos_requirements set guest_case_id='new-case' where id=$1",[id(1)]);
 if(kind==='lifecycle')await document(db,'requirement-lifecycle-v1',{controls:{[id(1)]:{statusOverride:'IN_PROGRESS',updatedAt:new Date().toISOString()}}},2);
 if(kind==='authority')await document(db,'operating-mode',{mode:'LIVE',propertyId:PROPERTY},2);
 expect((await commit(p.token)).conflict).toBe(true);expect(await query('select * from houseos_shared_documents where scope=$1',[scope])).toEqual(before);expect(await query("select id from houseos_operational_events where event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED'")).toHaveLength(0);
});
it('supports independent receipt readback and same-ID replay after a lost response, but not a second disposition',async()=>{
 const p=await preview(),request=randomUUID(),r=await commit(p.token,request);
 expect((await query('select houseos_read_selected_attention_receipt($1,$2,$3) v',[OWNER,PROPERTY,request]))[0].v.receipt).toEqual(r);
 await query("update houseos_requirements set observation='New fact',updated_at=now() where id=$1",[id(1)]);
 expect(await commit(p.token,request)).toEqual({...r,replayed:true});expect((await preview()).available).toBe(false);
 await expect(commit(p.token,request,'A different reason must not reuse this identity')).rejects.toThrow(/another operation/);
 expect((await commit(p.token)).conflict).toBe(true);expect(await query("select id from houseos_operational_events where event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED'")).toHaveLength(1);
});
it.each(['fact','human work','human audit','linked source','service window'])('brings changed %s back into attention while preserving the remaining history',async(kind)=>{
 if(kind==='linked source'){
  // Rebind this synthetic fixture's original manifest after linking a saved case.
  await query("update houseos_requirements set guest_case_id='real-case' where id=$1",[id(1)]);await document(db,'house',{operatingDate:day,guestCases:[{id:'real-case',status:'OPEN',blockedUnitIds:['bed']}],rooms:{BLOCK:'BLOCKED'}});
  const row=(await query("select md5(to_jsonb(r)::text) h from houseos_requirements r where id=$1",[id(1)]))[0];selection.versions[0].rowHash=row.h;
  const next=createHash('sha256').update(attentionSelectionText(selection)).digest('hex');await db.exec((await query("select pg_get_functiondef(oid) def from pg_proc where proname='houseos_selected_attention_snapshot'"))[0].def.replaceAll(digest,next));await db.exec((await query("select pg_get_functiondef(oid) def from pg_proc where proname='houseos_record_selected_attention'"))[0].def.replaceAll(digest,next));digest=next;
 }
 await commit((await preview()).token);
 if(kind==='fact')await query("update houseos_requirements set observation='New source consequence',updated_at=now() where id=$1",[id(1)]);
 if(kind==='human work')await query("update houseos_requirements set status='IN_PROGRESS',assigned_person_id='staff',updated_at=now() where id=$1",[id(1)]);
 if(kind==='human audit')await query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,requirement_id,actor,payload_json) values($1,now(),$2,'WORK_RECORDED','HOUSE_OS','ROOM','unit',$3,'Synthetic Human','{}')",[randomUUID(),PROPERTY,id(1)]);
 if(kind==='linked source')await document(db,'house',{operatingDate:day,guestCases:[{id:'real-case',status:'OPEN',blockedUnitIds:['bed','another-bed']}],rooms:{BLOCK:'BLOCKED'}},2);
 if(kind==='service window')await query("update houseos_requirements set source_ref='stayover:r:unit:2099-01-01',updated_at=now() where id=$1",[id(1)]);
 expect(await hidden()).not.toContain(id(1));expect(await hidden()).toHaveLength(50);
});
it('does not hide newly created obligations or convert physical/work states to completed, VERIFIED or READY',async()=>{
 await commit((await preview()).token);await requirement(db,66,{source_ref:'new-source-version',status:'WAITING_VERIFICATION'},false);
 await query("update houseos_requirements set updated_at=now(),priority='CRITICAL',deadline=now()::text where id=$1",[id(2)]);
 expect(await hidden()).toHaveLength(51);expect(await hidden()).not.toContain(id(66));expect((await query('select status from houseos_requirements where id=$1',[id(66)]))[0].status).toBe('WAITING_VERIFICATION');
 expect((await query("select state_json->'guestCases' c from houseos_shared_documents where scope='house'"))[0].c[0].blockedUnitIds).toEqual(['physical-bed']);
});
it('retains governed No-show history through actual source-confirmation clocks, but restores changed status and physical facts',async()=>{
 const caseId='FD-AUTO-NOSHOW-synthetic';
 const observation:NoShowSourceObservation={reservationID:'synthetic',guestName:'Synthetic Guest',detectionKind:'OVERDUE_NON_ARRIVAL',path:'ONE_NIGHT',nights:1,checkIn:day,checkOut:day,sourceStatus:'confirmed',operatingDate:day,observedAt:'2026-11-23T13:00:00Z'};
 const original={id:caseId,time:'2026-11-23T13:00:00Z',category:'No-show',status:'OPEN',blockedUnitIds:[],noShow:newNoShowCaseControl(observation)};
 await query("update houseos_requirements set source='GUEST',source_ref=$1,guest_case_id=$1,policy_json=jsonb_build_object('source','PUBLISHED_STANDARD','standardId','std-frontdesk-noshow') where id=$2",[caseId,id(1)]);
 await document(db,'house',{operatingDate:day,guestCases:[original],rooms:{BLOCK:'BLOCKED'}});
 selection.versions[0].rowHash=(await query('select md5(to_jsonb(r)::text) h from houseos_requirements r where id=$1',[id(1)]))[0].h;
 const next=createHash('sha256').update(attentionSelectionText(selection)).digest('hex');
 for(const name of ['houseos_selected_attention_snapshot','houseos_record_selected_attention'])await db.exec((await query('select pg_get_functiondef(oid) def from pg_proc where proname=$1',[name]))[0].def.replaceAll(digest,next));digest=next;
 await commit((await preview()).token);
 // These are the actual mergeNoShowSource fields and autoCase.time written by
 // front-desk-automation on a confirmation with unchanged reservation facts.
 const confirmed={...original,time:'2026-11-23T13:10:00Z',noShow:mergeNoShowSource(original.noShow,{...observation,observedAt:'2026-11-23T13:10:00Z'})};
 await document(db,'house',{operatingDate:day,guestCases:[confirmed],rooms:{BLOCK:'BLOCKED'}},2);
 expect(await hidden()).toContain(id(1));
 expect((await query("select state_json->'guestCases' c from houseos_shared_documents where scope='house'"))[0].c[0]).toEqual(confirmed);
 await document(db,'house',{operatingDate:day,guestCases:[{...confirmed,status:'RECOVERY_IN_PROGRESS',blockedUnitIds:['new-physical-hold']}],rooms:{BLOCK:'BLOCKED'}},3);
 expect(await hidden()).not.toContain(id(1));
});
it('denies Maintenance inclusion, substituted/duplicate selections, other roles/properties and revoked Owners',async()=>{
 const p=await preview();await expect(preview(OTHER)).rejects.toThrow(/Owner/);
 await expect(query('select houseos_preview_selected_attention($1,$2,$3::jsonb)',[OWNER,'other',JSON.stringify(selection)])).rejects.toThrow(/property/i);
 for(const bad of [{...selection,versions:[...selection.versions.slice(1),selection.keepMaintenance]},{...selection,versions:Array(51).fill(selection.versions[0])},{...selection,versions:selection.versions.slice(1)}])await expect(preview(OWNER,bad)).rejects.toThrow();
 await query('update houseos_users set active=false where id=$1',[OWNER]);await expect(commit(p.token)).rejects.toThrow(/Owner/);
});
it('rolls back audit and history together on a storage failure',async()=>{
 const p=await preview();await db.exec("create function synthetic_history_failure() returns trigger language plpgsql as $$begin if new.scope like 'requirement-attention-history-v1:%' then raise exception 'Synthetic storage failure';end if;return new;end$$;create trigger synthetic_history_failure before insert on houseos_shared_documents for each row execute function synthetic_history_failure();");
 try{await expect(commit(p.token)).rejects.toThrow(/Synthetic storage failure/);expect(await query("select id from houseos_operational_events where event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED'")).toHaveLength(0);expect(await hidden()).toEqual([]);}finally{await db.exec('drop trigger synthetic_history_failure on houseos_shared_documents;drop function synthetic_history_failure()');}
});
it('requires the exact same-transaction receipt for scope changes and preserves history against deletion/rename/replacement',async()=>{
 await expect(document(db,scope,{schemaVersion:1,propertyId:PROPERTY,entries:{},lastReceipt:{requestId:randomUUID()}})).rejects.toThrow(/atomic Owner receipt/);
 await commit((await preview()).token);
 await expect(query('delete from houseos_shared_documents where scope=$1',[scope])).rejects.toThrow(/retained/);
 await expect(query("update houseos_shared_documents set scope='renamed' where scope=$1",[scope])).rejects.toThrow(/retained/);
 await expect(query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{entries}','{}') where scope=$1",[scope])).rejects.toThrow(/unchanged/);
});
it('exposes only the three dedicated contracts to service_role, never anon/authenticated',async()=>{
 const rows=await query("select proname,prosecdef,proconfig,proacl::text acl from pg_proc where proname in('houseos_preview_selected_attention','houseos_record_selected_attention','houseos_read_selected_attention_receipt','houseos_attention_context','houseos_selected_attention_snapshot')");
 for(const row of rows){expect(row.prosecdef).toBe(true);expect(row.proconfig).toContain('search_path=pg_catalog, public');expect(row.acl).not.toMatch(/(?:anon|authenticated|[{,]=X\/)/);if(row.proname.includes('context')||row.proname.includes('snapshot'))expect(row.acl).not.toContain('service_role');else expect(row.acl).toContain('service_role=X/');}
 await db.exec('set role anon');try{await expect(preview()).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role');}
});
it('executes through the actual service_role grants without widening legacy functions or table permissions',async()=>{
 expect(await query("select proname,pg_get_functiondef(oid) definition,proacl::text acl,proconfig from pg_proc where proname in('houseos_same_managed_confirmation','houseos_commissioning_owner','houseos_commissioning_baseline_rows','houseos_preview_commissioning_reset','houseos_reset_commissioning_backlog','houseos_preserve_commissioning_baseline') order by proname")).toEqual(installedBefore);
 await db.exec('set role service_role');try{const p=await preview(),r=await commit(p.token);expect(r.actualRetired).toBe(51);expect((await query('select houseos_read_selected_attention_receipt($1,$2,$3) v',[OWNER,PROPERTY,r.requestId]))[0].v.receipt.requestId).toBe(r.requestId);}finally{await db.exec('reset role');}
});
it('validates the same canonical digest input and command fields in the application',async()=>{
 expect((await query('select houseos_attention_selection_digest($1::jsonb) d',[JSON.stringify(selection)]))[0].d).toBe(digest);
 expect(attentionSelection({...selection,versions:[...selection.versions].reverse()})).toEqual(selection);
 const p=await preview(),command={operation:'SELECTED_ATTENTION_HISTORY',expectedActorId:OWNER,requestId:randomUUID(),previewToken:p.token,reason:'Selected history only',selection};
 expect(attentionHistoryCommand(command,OWNER).selection).toEqual(selection);expect(()=>attentionHistoryCommand(command,OTHER)).toThrow(/current Owner/);
 expect(()=>attentionHistoryCommand({...command,all:true},OWNER)).toThrow(/scope/);
});
