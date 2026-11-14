import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const install=readFileSync(new URL('../database/proposals/overview_document_projection.sql',import.meta.url),'utf8');
const fields={house:['operatingDate','rooms','roomControls','guestCases','tasks','exceptions','eventPreflight'],tools:['calendarEvents','scheduleAssignments','people','scheduleStatus','maintenanceTickets','standards','schedulePublications','scheduleResponsibilityDefinitions','scheduleTemplateWeeks']} as const;
let db:PGlite;
const seed=async(scope:string,state:unknown,revision=17)=>db.query('insert into public.houseos_shared_documents values($1,$2,$3,\'2026-11-13T19:00:00Z\',\'Synthetic\') on conflict(scope) do update set state_json=excluded.state_json,revision=excluded.revision',[scope,revision,JSON.stringify(state)]);
const read=async(scope:string|null)=>(await db.query<{value:unknown}>('select public.houseos_get_overview_document($1) value',[scope])).rows[0].value;
const released=async(scope:keyof typeof fields)=>(await db.query<{value:unknown}>(`select jsonb_build_object('scope',scope,'revision',revision,'state',jsonb_build_object(${fields[scope].map(k=>`'${k}',state_json->'${k}'`).join(',')}),'updatedAt',updated_at,'updatedBy',updated_by) value from public.houseos_shared_documents where scope=$1`,[scope])).rows[0]?.value??null;

beforeAll(async()=>{
 db=new PGlite();
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create table public.houseos_shared_documents(scope text primary key,revision bigint,state_json jsonb,updated_at timestamptz,updated_by text);alter table public.houseos_shared_documents enable row level security;grant select on public.houseos_shared_documents to service_role;');
 await db.exec(install);
},30_000);
beforeEach(async()=>{await db.exec('reset role;truncate public.houseos_shared_documents')});
afterAll(async()=>{await db?.close()});

describe('private fixed single-pass Overview projection',()=>{
 it.each(['house','tools'] as const)('matches the released %s JSON fields, original types and canonical metadata',async scope=>{
  const values=['2026-11-13',[],{nested:'synthetic'},null,false,0,'',17.5,{items:[1,'two',null]}];
  const state={...Object.fromEntries(fields[scope].map((key,i)=>[key,values[i]])),payments:{private:'SECRET_FINANCE'},developmentTaskArchive:['SECRET_ARCHIVE'],auditTrail:['SECRET_AUDIT']};
  await seed(scope,state);const expected=await released(scope);await db.exec('set role service_role');const actual=await read(scope);
  expect(actual).toEqual(expected);expect(JSON.stringify(actual)).not.toContain('SECRET_');
 });
 it.each([{},null,[],false,'malformed',37])('preserves missing fields as null without interpreting malformed JSON: %j',async state=>{await seed('tools',state);expect(await read('tools')).toEqual(await released('tools'))});
 it('returns null for missing canonical evidence and reads a later revision without any cache',async()=>{
  expect(await read('house')).toBeNull();await seed('house',{operatingDate:'2026-11-13',tasks:[{id:'one'}]});const before=await read('house');await seed('house',{operatingDate:'2026-11-13',tasks:[{id:'one'},{id:'two'}]},18);const after=await read('house');expect(before).toMatchObject({revision:17,state:{tasks:[{id:'one'}]}});expect(after).toMatchObject({revision:18,state:{tasks:[{id:'one'},{id:'two'}]}});
 });
 it.each(['anon','authenticated'])('denies %s and makes no table policy or table grant expansion',async role=>{
  await seed('tools',{people:[{id:'private-person'}]});await db.exec(`set role ${role}`);await expect(read('tools')).rejects.toMatchObject({code:'42501'});
 });
 it.each([null,'other-property','house;drop table public.houseos_shared_documents'])('rejects a scope outside the two fixed projections: %s',async scope=>{await db.exec('set role service_role');await expect(read(scope)).rejects.toMatchObject({code:'42501'})});
 it('retains SECURITY INVOKER, STABLE, fixed search path and only service-role execution',async()=>{
  const row=(await db.query<any>(`select p.prosecdef,p.provolatile,p.proconfig,has_function_privilege('service_role',p.oid,'execute') service_exec,has_function_privilege('anon',p.oid,'execute') anon_exec,has_function_privilege('authenticated',p.oid,'execute') auth_exec,c.relrowsecurity,has_table_privilege('authenticated',c.oid,'select') auth_select from pg_proc p cross join pg_class c where p.oid='public.houseos_get_overview_document(text)'::regprocedure and c.oid='public.houseos_shared_documents'::regclass`)).rows[0];
  expect(row).toMatchObject({prosecdef:false,provolatile:'s',proconfig:['search_path=pg_catalog, public'],service_exec:true,anon_exec:false,auth_exec:false,relrowsecurity:true,auth_select:false});
  expect((await db.query('select * from pg_policies where tablename=\'houseos_shared_documents\'')).rows).toEqual([]);
 });
 it('never replaces a pre-existing function during installation',async()=>{await expect(db.exec(install)).rejects.toThrow('already exists');await db.exec('rollback');await seed('tools',{people:[]});expect(await read('tools')).toEqual(await released('tools'))});
 it('rolls back only its exact added function after application rollback; original readers and records survive',async()=>{
  await seed('tools',{people:[{id:'retained'}]});const before=await released('tools');
  await db.exec(readFileSync(new URL('../database/proposals/overview_document_projection_rollback.sql',import.meta.url),'utf8'));
  expect((await db.query<{value:string|null}>("select to_regprocedure('public.houseos_get_overview_document(text)') value")).rows[0].value).toBeNull();expect(await released('tools')).toEqual(before);
  await db.exec(install);expect(await read('tools')).toEqual(before);
 });
});
