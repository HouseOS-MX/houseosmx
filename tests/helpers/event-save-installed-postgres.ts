import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {triggersSQL} from './front-desk-bounded-save-fixture';
/** In-memory only. Exact retained installed function bodies; never accepts a URL. */
export async function eventSaveContractDatabase(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);
 create table houseos_operational_events(id uuid primary key,occurred_at timestamptz not null,property_id text not null,event_type text not null,source text not null,source_ref text,entity_type text not null,entity_id text not null,requirement_id uuid,person_id text,actor text not null,correlation_id text,payload_json jsonb not null);
 alter table houseos_shared_documents enable row level security;alter table houseos_operational_events enable row level security;
 revoke all on houseos_shared_documents,houseos_operational_events from public,anon,authenticated,service_role;`);
 const contract=readFileSync('tests/fixtures/front-desk-bounded-save/installed-contract.sql','utf8');
 await db.exec(contract);await db.exec(triggersSQL);
 const fingerprint=async()=>JSON.stringify((await db.query("select proname,pg_get_functiondef(oid) body from pg_proc where proname in ('houseos_commit_shared_documents','houseos_save_shared_document') order by proname")).rows);
 return {db,fingerprint,contractSha256:createHash('sha256').update(contract).digest('hex')};
}
