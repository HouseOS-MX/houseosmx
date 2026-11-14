import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {FRONT_DESK_PROPERTY,FRONT_DESK_WRITER} from '@/domain/front-desk-house-write';
export const property=FRONT_DESK_PROPERTY,actor=FRONT_DESK_WRITER;
export const schemaSQL=`create role anon;create role authenticated;create role service_role;
 create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);
 create table houseos_operational_events(id uuid primary key,occurred_at timestamptz,property_id text,event_type text,source text,source_ref text,entity_type text,entity_id text,requirement_id uuid,person_id text,actor text,correlation_id text,payload_json jsonb);
 alter table houseos_shared_documents enable row level security;alter table houseos_operational_events enable row level security;
 revoke all on houseos_shared_documents,houseos_operational_events from public,anon,authenticated,service_role;`;
export const triggersSQL=`create trigger houseos_case_commissioning_history_guard before insert or update or delete on houseos_shared_documents for each row execute function houseos_guard_case_commissioning_history();
 create trigger houseos_capacity_commissioning_history_guard before update or delete on houseos_shared_documents for each row execute function houseos_guard_capacity_commissioning_history();
 create trigger houseos_commissioning_baseline_preservation before insert or update or delete on houseos_shared_documents for each row execute function houseos_preserve_commissioning_baseline();
 create trigger houseos_shared_revision_journal after insert or update on houseos_shared_documents for each row execute function houseos_journal_shared_revision();
 revoke all on function houseos_commit_shared_documents(jsonb,jsonb,text),houseos_save_shared_document(text,jsonb,bigint,text) from public,anon,authenticated;
 grant execute on function houseos_commit_shared_documents(jsonb,jsonb,text),houseos_save_shared_document(text,jsonb,bigint,text) to service_role;`;
export async function database(install=true){
 const db=new PGlite();
 await db.exec(schemaSQL);
 await db.exec(readFileSync('tests/fixtures/front-desk-bounded-save/installed-contract.sql','utf8'));
 await db.exec(triggersSQL);
 if(install)await db.exec(readFileSync('database/proposals/front_desk_bounded_save.sql','utf8'));
 return db;
}
export const caseRow=(n:number)=>({id:'FD-AUTO-NOSHOW-SYNTHETIC-'+n,time:'2026-11-13T18:00:00Z',guest:'SYNTHETIC ONLY',category:'No-show',severity:'medium',detail:'Synthetic evidence',immediateAction:'AUTO_DETECTED · No-show',guestOwner:'Reception',opsOwner:'Reception',status:'OPEN',containment:false,followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',noShow:{reservationID:'SYNTHETIC-'+n,observedAt:'2026-11-13T18:00:00Z',lastObservedAt:'2026-11-13T18:00:00Z',detectedAt:'2026-11-13T18:00:00Z',contactOutcome:'CONTACTED',contactNote:'Original human evidence'}});
export const auditRow=(id:string)=>({id,time:'2026-11-13T18:10:00Z',type:'FRONT_DESK_AUTOMATION',actor,record:'Synthetic source observation',occurredAt:'2026-11-13T18:10:00Z',source:'HOUSE_OS'});
export function house(){return{operatingDate:'2026-11-13',guestCases:[{...caseRow(1),humanAttribution:{updated:{userId:'synthetic-original',actorName:'Original human'}}}],tasks:[],auditTrail:[{id:'ORIGINAL-AUDIT',before:{original:true},after:{retained:true}}],developmentTaskArchive:[{operatingDate:'2026-11-12',tasks:[{id:'HISTORICAL',status:'OPEN'}]}],payments:[{id:'PRESERVED',status:'APPROVED',amount:123}],rooms:{r1:'BLOCKED'}};}
export async function seed(db:PGlite,state:unknown,revision=7){await db.query("insert into houseos_shared_documents values('house',$1,$2::jsonb,now(),'SYSTEM · synthetic fixture') on conflict(scope) do update set revision=excluded.revision,state_json=excluded.state_json",[revision,JSON.stringify(state)]);}
export async function snapshot(db:PGlite){return(await db.query<any>("select revision,state_json from houseos_shared_documents where scope='house'")).rows[0]}
export async function commit(db:PGlite,delta:unknown,id:string,revision=7,p=property,a=actor){return(await db.query<any>('select houseos_commit_front_desk_house_delta($1,$2,$3,$4,$5::jsonb) result',[p,a,id,revision,JSON.stringify(delta)])).rows[0].result}
export async function receipt(db:PGlite,delta:unknown,id:string,revision=7){return(await db.query<any>('select houseos_read_front_desk_house_receipt($1,$2,$3,$4,$5::jsonb) result',[property,actor,id,revision,JSON.stringify(delta)])).rows[0].result}
