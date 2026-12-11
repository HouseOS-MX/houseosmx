import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {it,expect,vi,afterEach} from 'vitest';
import {applyHouseDelta,houseDelta} from '@/domain/house-write';
import {priorRoutineWindow,type RequirementCurrentContext} from '@/domain/requirement-current-demand';
import {resolveDashboardCandidates} from '@/server/current-requirement-demand';
import * as store from '@/server/binding-store';
import type {Requirement} from '@/domain/requirement';

const propertyId='8335835769864192',day='2026-12-11',stamp=day+'T16:00:00Z';
const context:RequirementCurrentContext={operatingDate:day,source:null,guestCases:[],at:day+'T17:00:00Z',
 retainedServiceWindow:{purpose:'ENDED_ROUTINE_WINDOW_ONLY',propertyId,serviceDate:day,refreshedAt:stamp,authoritative:true,complete:true}};
const row={id:'a',propertyId,sourceRef:'stayover:room:bed:2026-12-10',roomId:'room',updatedAt:stamp};
const compact:store.DashboardCandidates={day,operational:true,rows:[],routine:[[row.id,row.sourceRef,row.roomId,stamp]]};
afterEach(()=>{vi.restoreAllMocks()});

it('requires dated evidence and protects all staff links before dispensing with old routine details',()=>{
 expect(priorRoutineWindow(row,context)).toBe(true);
 for(const change of [{retainedServiceWindow:null},{rooms:{room:'SPECIAL_HOLD'}},{controls:{a:{}}},
  {guestCases:[{status:'OPEN',roomId:'room',containment:true}]},{tasks:[{requirementId:'a'}]},
  {tasks:[{sourceRef:row.sourceRef}]},{at:'2026-12-10T18:00:00Z'}]){
  expect(priorRoutineWindow(row,{...context,...change} as RequirementCurrentContext)).toBe(false);
 }
 for(const date of [day,'2026-02-31','2026-12-12']){
  expect(priorRoutineWindow({...row,sourceRef:'stayover:room:bed:'+date},context)).toBe(false);
 }
});

it('rechecks exceptions, falling back to complete evidence if changed, uncertain or on a different day',async()=>{
 const full=vi.spyOn(store,'listAllRequirements').mockResolvedValue([{id:'fallback'} as Requirement]);
 const exact=vi.spyOn(store,'getRequirementById').mockResolvedValue(row as Requirement);
 expect(await resolveDashboardCandidates(compact,context)).toEqual([]);
 expect(exact).not.toHaveBeenCalled();
 const held={...context,rooms:{room:'BLOCKED'}};
 expect(await resolveDashboardCandidates(compact,held)).toEqual([row]);
 const linked={id:'b',relatedRequirementIds:['a']} as Requirement;
 expect(await resolveDashboardCandidates({...compact,rows:[linked]},context)).toEqual([row,linked]);
 expect(full).not.toHaveBeenCalled();
 exact.mockResolvedValue({...row,updatedAt:day+'T16:05:00Z'} as Requirement);
 expect(await resolveDashboardCandidates(compact,held)).toEqual([{id:'fallback'}]);
 expect(await resolveDashboardCandidates({...compact,day:'2026-12-10'},context)).toEqual([{id:'fallback'}]);
 expect(await resolveDashboardCandidates({...compact,routine:Array(9).fill(compact.routine[0])},{...context,retainedServiceWindow:null})).toEqual([{id:'fallback'}]);
 expect(full).toHaveBeenCalledTimes(3);
});

it('executes both real readers, preserves full audit on a desk save and rolls back without touching stored records',async()=>{
 const db=new PGlite();
 const script=(suffix='')=>readFileSync('database/proposals/dashboard_read_v1'+suffix+'.sql','utf8');
 const audit={id:'prior',actor:'desk',before:{value:1},after:{value:2}};
 const original={operatingDate:day,auditTrail:[audit],developmentTaskArchive:[{id:'archive'}],tasks:[{id:'active'}]};
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create table houseos_shared_documents(scope text primary key,revision bigint,state_json jsonb,updated_at timestamptz,updated_by text);
   create table houseos_requirements(id uuid default gen_random_uuid(),property_id text default '8335835769864192',
    source text default 'CLOUDBEDS',status text default 'OPEN',source_ref text,room_id text,updated_at timestamptz default now(),
    policy_json jsonb default '{"source":"PUBLISHED_STANDARD","standardId":"std-stayover-clean"}',assigned_person_id text,
    evidence_ids jsonb default '[]',verification_json jsonb,satisfied_at timestamptz,event_id text,maintenance_id text,guest_case_id text,
    related_requirement_ids jsonb default '[]');
   insert into houseos_requirements(source_ref) select 'stayover:'||i||':unit:2026-12-09' from generate_series(1,2421)i;
   insert into houseos_requirements(source_ref) values ('stayover:r:u:2026-12-11'),('bad-date');
   insert into houseos_requirements(source_ref,assigned_person_id) values ('stayover:r:u:2026-12-10','staff');
   insert into houseos_requirements(source_ref,evidence_ids) values ('stayover:r:u:2026-12-10','["proof"]');
   insert into houseos_requirements(property_id) values('other');
   insert into houseos_requirements(status) values('VERIFIED');
   insert into houseos_requirements(source) values('OTHER');
  `);
  await db.query("insert into houseos_shared_documents values ('house',7,$1,now(),'desk')",[JSON.stringify(original)]);
  await db.exec(script());
  const first=async(sql:string)=>(await db.query<any>(sql)).rows[0];
  expect(await first(`select has_function_privilege('anon','houseos_front_desk_document_v1()','execute') as guest,
   has_function_privilege('authenticated','houseos_dashboard_requirements_v1(date,boolean)','execute') as staff,
   has_function_privilege('service_role','houseos_dashboard_requirements_v1(date,boolean)','execute') as server`)).toEqual({guest:false,staff:false,server:true});
  const {doc}=await first('select houseos_front_desk_document_v1() doc');
  expect(doc.state).toEqual({operatingDate:day,tasks:original.tasks,auditTrail:[{id:'prior',actor:'desk'}]});
  const added={id:'new',actor:'staff',after:{value:3}};
  const delta=houseDelta(doc.state,{auditTrail:[added,...doc.state.auditTrail]});
  expect(applyHouseDelta(original,delta)).toEqual({...original,auditTrail:[added,audit]});
  const {ops,allwork}=await first("select houseos_dashboard_requirements_v1('2026-12-11',true) ops,houseos_dashboard_requirements_v1('2026-12-11',false) allwork");
  expect(ops.routine).toHaveLength(2421);
  expect(ops.rows).toHaveLength(4);
  expect(ops.total).toBe(2425);
  expect(allwork.rows).toHaveLength(5);
  await db.exec(script('_rollback'));
  expect(await first('select state_json,(select count(*)::int from houseos_requirements) as n from houseos_shared_documents')).toEqual({state_json:original,n:2428});
 }finally{await db.close()}
},30000);
