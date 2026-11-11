-- PROPOSAL ONLY. Execute this reviewed combined installation once, not its fragments.
-- C SELECT SHA256 b64b3c498b1ca6f11a13cf5f377ad888400bbb8773a89f94fbc5547d4bb3fe9b; no canonical data rewrite.
begin;
do $$begin if to_regprocedure('public.houseos_commissioning_owner(uuid,text)') is null then raise exception 'Existing Owner commissioning contract is required';end if;if to_regprocedure('public.houseos_commissioning_room_move_snapshot(text)') is not null or to_regprocedure('public.houseos_commissioning_capacity_snapshot(text)') is not null or to_regprocedure('public.houseos_record_commissioning_history(uuid,text,uuid,text,text)') is not null then raise exception 'Commissioning contract already exists; inspect committed state before retrying';end if;end$$;
-- SOURCE FRAGMENT ONLY. Install the combined commissioning_history.sql proposal once.
-- No independently exposed capacity action. Canonical records remain retained.
create function public.houseos_commissioning_capacity_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with house_raw as materialized(select revision,state_json from public.houseos_shared_documents where scope='house'),
h as materialized(select revision,jsonb_build_object('operatingDate',state_json->'operatingDate') as state_json from house_raw),
house_work as materialized(select state_json->'tasks' as tasks,state_json->'developmentTaskArchive' as archive from house_raw),
l as materialized(select revision,state_json from public.houseos_shared_documents where scope='capacity-control-ledger-v1'),
lc as materialized(select revision,state_json from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
m as(select revision from public.houseos_shared_documents where scope='operating-mode'),
records as materialized(select c from l,jsonb_array_elements(case when jsonb_typeof(state_json->'records')='array' then state_json->'records' else '[]'::jsonb end) c),
b as materialized(select r.* from public.houseos_requirements r where r.property_id=p_property and r.source='CLOUDBEDS' and r.policy_json->>'standardId'='std-capacity-exception' and r.status not in('VERIFIED','CANCELLED','SUPERSEDED') order by r.id limit 501),
incoming as materialized(select distinct lower(ref) as ref from public.houseos_requirements r,jsonb_array_elements_text(case when jsonb_typeof(r.related_requirement_ids)='array' then r.related_requirement_ids else '[]'::jsonb end) refs(ref) where r.property_id=p_property and r.related_requirement_ids<>'[]'::jsonb),
tasks as materialized(select distinct coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):')) as id from house_work,jsonb_array_elements(coalesce(tasks,'[]'::jsonb)) t
 union select distinct coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):')) from house_work,jsonb_array_elements(coalesce(archive,'[]'::jsonb)) d,jsonb_array_elements(coalesce(d->'tasks','[]'::jsonb)) t),
audit as materialized(select e.requirement_id,bool_or(e.event_type='REQUIREMENT_CREATED' and e.actor='SYSTEM · Capacity control') as created,
 bool_or(e.actor not like 'SYSTEM%' or e.person_id is not null or coalesce(e.payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or e.payload_json->>'actorUserId' is not null or e.event_type not in('REQUIREMENT_CREATED','REQUIREMENT_UPDATED','REQUIREMENT_ASSIGNED','REQUIREMENT_STATUS_CHANGED') or e.payload_json->>'status' in('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED') or e.payload_json->>'previousStatus' in('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED')) as protected
 from public.houseos_operational_events e join b on b.id=e.requirement_id where e.property_id=p_property group by e.requirement_id),
classified as materialized(select b.id,b.requirement_key,b.source_ref,c,md5(to_jsonb(b)::text) as row_hash,
 case when b.status<>'OPEN' then 'WORK_STARTED'
 when b.policy_json->>'source' is distinct from 'PUBLISHED_STANDARD' or b.policy_json->>'standardVersion' is distinct from '1' then 'OTHER_POLICY'
 when c is null then 'SOURCE_LEDGER_UNAVAILABLE'
 when not coalesce((c->'latestSignal'->>'date')~'^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(c->'latestSignal'->>'date','date'),false) then 'SOURCE_DATE_UNKNOWN'
 when c->'latestSignal'->>'date'>=h.state_json->>'operatingDate' then 'CURRENT_OR_FUTURE'
 when c->'sourceActive' is distinct from 'false'::jsonb or not coalesce(pg_input_is_valid(c->>'sourceClearedAt','timestamptz'),false) then 'SOURCE_NOT_CLEARED'
 when (c->>'sourceClearedAt')::timestamptz>statement_timestamp() then 'SOURCE_NOT_CLEARED'
 when jsonb_typeof(c->'resolutionItems') is distinct from 'array' then 'SOURCE_LEDGER_UNAVAILABLE'
 when c->>'id' is distinct from (c->>'signalId')||':control:'||(c->>'cycle') or b.source_ref is distinct from (c->>'signalId')||':cycle:'||(c->>'cycle') or b.subject_type<>'HOUSE' or b.subject_id is distinct from 'capacity:'||(c->'latestSignal'->>'date') then 'SOURCE_IDENTITY_UNKNOWN'
 when c->>'status' is distinct from 'OPEN' then 'SOURCE_HUMAN_RESOLUTION'
 when b.assigned_person_id is not null or b.evidence_ids<>'[]'::jsonb or b.verification_json is not null or b.satisfied_at is not null then 'WORK_EVIDENCE'
 when b.guest_case_id is not null or b.event_id is not null or b.maintenance_id is not null or to_jsonb(b)->>'signal_id' is not null or to_jsonb(b)->>'standard_id' is not null or b.related_requirement_ids<>'[]'::jsonb then 'LINKED_RECORD'
 when exists(select 1 from incoming i where i.ref=b.id::text) then 'INCOMING_REFERENCE'
 when exists(select 1 from tasks t where lower(t.id)=b.id::text) then 'TASK_REFERENCE'
 when coalesce(c->'resolutionItems','[]'::jsonb)<>'[]'::jsonb or c->>'resolutionSubmittedAt' is not null or c->>'resolutionSubmittedBy' is not null or c->>'resolutionSubmittedById' is not null or c->>'verifiedAt' is not null or c->>'verifiedBy' is not null or coalesce(c->'humanAttribution','{}'::jsonb)<>'{}'::jsonb then 'SOURCE_HUMAN_RESOLUTION'
 when not coalesce(a.created,false) then 'ORIGIN_UNPROVEN'
 when coalesce(a.protected,false) then 'AUDITED_WORK'
 when b.policy_json->'creationIssue' is not null and b.policy_json->'creationIssue'<>'null'::jsonb or b.policy_json->'deadlineIssue' is not null and b.policy_json->'deadlineIssue'<>'null'::jsonb then 'CHRONOLOGY'
 when lc.state_json->'controls'->b.id::text->>'statusOverride'='CANCELLED' and lc.state_json->'controls'->b.id::text->'commissioningHistory'->>'kind'='COMMISSIONING_HISTORY' and lc.state_json->'controls'->b.id::text->'commissioningHistory'->>'sourceRef'=b.source_ref then 'ALREADY_HISTORY'
 when coalesce(lc.state_json->'controls','{}'::jsonb)?b.id::text then 'LIFECYCLE_CONTROL'
 else 'ELIGIBLE' end as disposition
 from b cross join h left join records on c->>'requirementSourceRef'=b.source_ref left join audit a on a.requirement_id=b.id left join lc on true),
summary as(select count(*) as candidates,count(*) filter(where disposition='ELIGIBLE') as eligible,
 coalesce(jsonb_agg(jsonb_build_object('id',id,'key',requirement_key,'sourceRef',source_ref,'controlId',c->>'id','serviceDate',c->'latestSignal'->>'date') order by id) filter(where disposition='ELIGIBLE'),'[]'::jsonb) as entries,
 md5(coalesce(string_agg(id::text||row_hash||coalesce(md5(c::text),'')||disposition,',' order by id),'')) as rows_hash from classified),
exclusions as(select disposition,count(*) as n from classified where disposition<>'ELIGIBLE' group by disposition)
select jsonb_build_object('schemaVersion',1,'cutoffDay',(select state_json->>'operatingDate' from h),'candidates',candidates,'eligible',eligible,'entries',entries,
 'exclusions',coalesce((select jsonb_object_agg(disposition,n) from exclusions),'{}'::jsonb),
 'token',md5(jsonb_build_object('property',p_property,'house',(select revision from h),'ledger',(select revision from l),'lifecycle',coalesce((select revision from lc),0),'mode',(select revision from m),'rows',rows_hash)::text),
 'complete',p_property='8335835769864192' and candidates<=500 and (select state_json->>'version'='1' and jsonb_typeof(state_json->'records')='array' and jsonb_array_length(state_json->'records')<=500 from l)
 and (select count(*)=count(distinct c->>'requirementSourceRef') and count(*)=count(c->>'id') and count(*)=count(distinct c->>'id') from records)
 and (not exists(select 1 from lc) or (select jsonb_typeof(state_json->'controls')='object' from lc))
 and (select jsonb_typeof(tasks)='array' and jsonb_typeof(archive)='array' and jsonb_array_length(archive)<=120 from house_work)
 and (select coalesce(pg_input_is_valid(state_json->>'operatingDate','date'),false) and state_json->>'operatingDate'<=to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') from h)
 and not exists(select 1 from public.houseos_requirements where property_id=p_property and jsonb_typeof(related_requirement_ids) is distinct from 'array')
 and not exists(select 1 from incoming where ref!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) from summary;
$$;

create function public.houseos_guard_capacity_commissioning_history()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare controls jsonb;c jsonb;prior jsonb;replacement jsonb;
begin
 if old.scope<>'capacity-control-ledger-v1' then if tg_op='DELETE' then return old;else return new;end if;end if;
 -- Capacity precedes lifecycle in the same shared-document admission order.
 perform pg_advisory_xact_lock(hashtextextended('requirement-lifecycle-v1',0));
 select state_json->'controls' into controls from public.houseos_shared_documents where scope='requirement-lifecycle-v1' for share;
 for c in select value from jsonb_each(coalesce(controls,'{}'::jsonb)) where value->>'statusOverride'='CANCELLED' and value->'commissioningHistory'->>'kind'='COMMISSIONING_HISTORY' loop
  select value into prior from jsonb_array_elements(old.state_json->'records') where value->>'id'=c->'commissioningHistory'->>'controlId';
  if prior is null then continue;end if;
  if tg_op='DELETE' then raise exception 'Commissioning capacity history and source backing must be retained' using errcode='40001';end if;
  select value into replacement from jsonb_array_elements(new.state_json->'records') where value->>'id'=c->'commissioningHistory'->>'controlId';
  if prior is distinct from replacement then raise exception 'Commissioning capacity history must be retained unchanged; use a current control cycle' using errcode='40001';end if;
 end loop;
 if tg_op='DELETE' then return old;else return new;end if;
end;$$;
create trigger houseos_capacity_commissioning_history_guard before update or delete on public.houseos_shared_documents for each row execute function public.houseos_guard_capacity_commissioning_history();

revoke all on function public.houseos_commissioning_capacity_snapshot(text),public.houseos_guard_capacity_commissioning_history() from public,anon,authenticated,service_role;
-- Read-only fragment for the existing Owner/DEVELOPMENT commissioning action.
-- The combined action owns locks, write/audit atomicity and receipt/retry.
-- This classifier NEVER changes cases, Requirements, occupancy or readiness.
create or replace function public.houseos_commissioning_room_move_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with house_raw as materialized(select revision,state_json from public.houseos_shared_documents where scope='house'),
-- Project the small case/control input once. Never detoast the full historical
-- House/archive document again for each candidate's correlated checks.
h as materialized(select revision,jsonb_build_object('operatingDate',state_json->'operatingDate','guestCases',state_json->'guestCases',
 'rooms',state_json->'rooms','roomControls',state_json->'roomControls') as state_json from house_raw),
house_work as materialized(select state_json->'tasks' as tasks,state_json->'developmentTaskArchive' as archive from house_raw),
p as materialized(select revision,state_json from public.houseos_shared_documents where scope='canonical:'||p_property||':pms-today'),
m as materialized(select revision,state_json from public.houseos_shared_documents where scope='operating-mode'),
lc as materialized(select revision,state_json from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
gate as materialized(select
 p_property='8335835769864192'
 and (select state_json->>'mode'='DEVELOPMENT' and state_json->>'propertyId'=p_property
  and nullif(state_json->>'goLiveAt','') is null and not exists(select 1 from jsonb_array_elements(coalesce(state_json->'history','[]'::jsonb)) x where x->>'to'='LIVE') from m)
 and (select jsonb_typeof(state_json->'guestCases')='array' and jsonb_array_length(state_json->'guestCases')<=1000
  and state_json->>'operatingDate'=to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') from h)
 and (select jsonb_typeof(tasks)='array' and jsonb_typeof(archive)='array' and jsonb_array_length(archive)<=120 from house_work)
 and (select state_json->>'propertyId'=p_property and state_json->>'domain'='pms-today'
  and state_json->'data'->'property'->>'id'=p_property and state_json->'data'->'counts'->'housekeepingAvailable'='true'::jsonb
  and jsonb_typeof(state_json->'data'->'housekeeping')='array' and jsonb_array_length(state_json->'data'->'housekeeping')<=1000
  and jsonb_typeof(state_json->'data'->'inHouse')='array' and jsonb_array_length(state_json->'data'->'inHouse')<=1000
  and (select count(*)=count(distinct nullif(s->>'reservationID','')) from jsonb_array_elements(state_json->'data'->'inHouse')s)
  and (select count(*)=count(distinct u->>'roomID') and bool_and(coalesce(u->>'roomID','')<>'') from jsonb_array_elements(state_json->'data'->'housekeeping')u)
  and (state_json->'data'->>'date'=to_char(timezone('America/Mexico_City',statement_timestamp()),'YYYY-MM-DD')
   or state_json->'data'->>'date'=(select state_json->>'operatingDate' from h))
  and case when pg_input_is_valid(state_json->>'syncedAt','timestamptz') then (state_json->>'syncedAt')::timestamptz between statement_timestamp()-interval '5 minutes' and statement_timestamp() else false end
  and case when pg_input_is_valid(state_json->'data'->>'asOf','timestamptz') then (state_json->'data'->>'asOf')::timestamptz between statement_timestamp()-interval '5 minutes' and statement_timestamp() else false end from p)
 and (not exists(select 1 from lc) or (select jsonb_typeof(state_json->'controls')='object' from lc)) as safe),
cases as materialized(select c,regexp_match(c->>'id','^FD-AUTO-MOVE-([^-]+)-(\d+-\d+)-(\d{4}-\d{2}-\d{2})$') as identity
 from h,jsonb_array_elements(case when jsonb_typeof(state_json->'guestCases')='array' then state_json->'guestCases' else '[]'::jsonb end)c
 where c->>'id' like 'FD-AUTO-MOVE-%' and c->>'status'<>'RESOLVED'
 order by c->>'id' limit 1001),
linked as materialized(select r.* from public.houseos_requirements r where r.property_id=p_property
 and exists(select 1 from cases where r.guest_case_id=c->>'id' or r.source_ref=c->>'id')),
case_events as materialized(
 -- Governed guest actions use exact GUEST_CASE identity; checklist/task actions
 -- use the canonical Requirement FK. Both paths have existing database indexes.
 select e.* from cases join public.houseos_operational_events e on e.entity_type='GUEST_CASE' and e.entity_id=c->>'id' where e.property_id=p_property
 union select e.* from linked r join public.houseos_operational_events e on e.requirement_id=r.id where e.property_id=p_property
 -- Source-only human/history references remain protected even when an older
 -- writer used another entity type and omitted the Requirement FK.
 union select e.* from public.houseos_operational_events e where e.property_id=p_property and e.source_ref in(select c->>'id' from cases)),
events as materialized(select e.* from case_events e where
 -- Automatic materialization is not evidence that Cleaning was performed.
 (e.actor not like 'SYSTEM%' or e.person_id is not null
 or coalesce(e.payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or e.payload_json->>'actorUserId' is not null
 or e.event_type not in('REQUIREMENT_CREATED','REQUIREMENT_UPDATED','REQUIREMENT_ASSIGNED','REQUIREMENT_STATUS_CHANGED','WORK_CREATED')
 or e.payload_json->>'status' in('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED')
 or e.payload_json->>'previousStatus' in('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED'))),
human as materialized(select distinct c->>'id' as id from cases join events e on e.entity_id=c->>'id' or e.source_ref=c->>'id' or e.requirement_id in(select r.id from linked r where r.guest_case_id=c->>'id' or r.source_ref=c->>'id')),
incoming as materialized(select distinct lower(ref) as id from public.houseos_requirements q,jsonb_array_elements_text(case when jsonb_typeof(q.related_requirement_ids)='array' then q.related_requirement_ids else '[]'::jsonb end) refs(ref)
 where q.property_id=p_property and q.related_requirement_ids<>'[]'::jsonb),
raw_tasks as materialized(select t from house_work,jsonb_array_elements(coalesce(tasks,'[]'::jsonb))t
 union all select t from house_work,jsonb_array_elements(coalesce(archive,'[]'::jsonb))d,jsonb_array_elements(coalesce(d->'tasks','[]'::jsonb))t),
tasks as materialized(select t->>'id' as task_id,t->>'requirementId' as requirement_id,t->>'sourceRef' as task_source_ref,t->>'guestCaseId' as task_case_id,
 t->>'source' as task_source,t->>'checklistId' as checklist_id,t->>'checklistItemId' as item_id,
 substring(t->>'id' from '^requirement:([0-9a-f-]{36}):') as tagged_id,
 coalesce(t->>'status'='OPEN' and coalesce(t->'evidence','[]'::jsonb)='[]'::jsonb and coalesce(t->'performedByUserIds','[]'::jsonb)='[]'::jsonb
  and coalesce(t->'humanAttribution','{}'::jsonb)='{}'::jsonb and t->>'assignedPersonId' is null and t->>'submittedByUserId' is null
  and t->>'verifiedByUserId' is null and t->>'verifier' is null and t->>'rejectionReason' is null
  and t->>'verifiedAt' is null and coalesce(t->'recoveryVerification','null'::jsonb)='null'::jsonb,false) as untouched from raw_tasks),
task_links as materialized(select t.*,r.id,r.guest_case_id,r.source_ref,r.policy_json from tasks t
 cross join lateral(values(t.requirement_id),(case when t.task_source='REQUIREMENT' then t.task_source_ref end),(t.tagged_id)) refs(ref)
 join linked r on r.id::text=refs.ref),
protected_task_cases as materialized(
 select coalesce(guest_case_id,source_ref) as id from task_links
 where not coalesce(task_source='REQUIREMENT' and requirement_id=id::text and task_source_ref=id::text
  and checklist_id=policy_json->>'checklistId' and nullif(item_id,'') is not null
  and task_id='requirement:'||id::text||':'||item_id and untouched,false)
 union select c->>'id' from cases join tasks on task_case_id=c->>'id'
 union select c->>'id' from cases join tasks on task_source_ref=c->>'id'),
classified as materialized(select c,identity,
 (select jsonb_agg(r.id order by r.id) from linked r where r.guest_case_id=c->>'id' or r.source_ref=c->>'id') as requirements,
 case
 when not coalesce((select safe from gate),false) then 'SOURCE_OR_MODE_UNAVAILABLE'
 when c->>'status' is distinct from 'OPEN' or c->>'severity' is distinct from 'medium' then 'HUMAN_OR_SAFETY'
 when identity is null or identity[1] is distinct from c->>'reservationID' or not pg_input_is_valid(identity[3],'date')
  or c->>'category' is distinct from 'Room move turnover' or c->>'immediateAction' is distinct from 'AUTO_DETECTED · Room move turnover'
  or jsonb_typeof(c->'blockedUnitIds') is distinct from 'array' or c->'blockedUnitIds' is distinct from jsonb_build_array(identity[2]) then 'SOURCE_IDENTITY_UNKNOWN'
 when c->'containment'='true'::jsonb or c->'conduct' not in('null'::jsonb) or c->'noShow' not in('null'::jsonb)
  or c->>'guestOutcome' is distinct from 'UNKNOWN' or c->>'operationalOutcome' not in('UNCONFIRMED')
  or c->>'followUpStatus' not in('NOT_REQUIRED') or c->>'followUpDue' is not null or c->>'followUpNote' is not null
  or c->>'operationalOutcomeNote' is not null or c->>'operationalOutcomeAt' is not null or c->>'guestOutcomeAt' is not null
  or coalesce(c->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or coalesce(c->'lifecycleHistory','[]'::jsonb)<>'[]'::jsonb
  or coalesce(c->'followUpHistory','[]'::jsonb)<>'[]'::jsonb or coalesce(c->>'lifecycleVersion','0')<>'0'
  or exists(select 1 from human where id=c->>'id') then 'HUMAN_OR_SAFETY'
 when h.state_json->'rooms'->>(c->>'roomId') in('BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK')
  or h.state_json->'roomControls'->(c->>'roomId')->>'status' in('BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK') then 'ROOM_SAFETY'
 when exists(select 1 from linked r where (r.guest_case_id=c->>'id' or r.source_ref=c->>'id') and
  (r.status<>'OPEN' or r.assigned_person_id is not null or r.evidence_ids<>'[]'::jsonb or r.verification_json is not null or r.satisfied_at is not null
   or r.event_id is not null or r.maintenance_id is not null or r.related_requirement_ids<>'[]'::jsonb
   or r.policy_json->>'source' is distinct from 'PUBLISHED_STANDARD' or r.policy_json->>'standardId' is distinct from 'std-frontdesk-room-move-turnover'
   or exists(select 1 from incoming i where i.id=r.id::text)
   or coalesce((select state_json->'controls' from lc),'{}'::jsonb)?r.id::text)) then 'LINKED_WORK_OR_EVIDENCE'
 when exists(select 1 from protected_task_cases t where t.id=c->>'id') then 'SAVED_TASK_REFERENCE'
 when identity[3]>=h.state_json->>'operatingDate' then 'CURRENT_OR_FUTURE'
 when exists(select 1 from p,jsonb_array_elements(state_json->'data'->'inHouse')s where s->>'reservationID'=identity[1]) then
  case when exists(select 1 from p,jsonb_array_elements(state_json->'data'->'inHouse')s where s->>'reservationID'=identity[1]
   and lower(replace(replace(s->>'status',' ','_'),'-','_')) in('checked_in','in_house','inhouse')) then 'CURRENT_SOURCE' else 'SOURCE_MEMBERSHIP_UNKNOWN' end
 when not exists(select 1 from p,jsonb_array_elements(state_json->'data'->'housekeeping')u
  where u->>'roomID'=identity[2] and 'room-'||((regexp_match(u->>'roomName','^(?:room\s*)?0?(\d{1,2})(?:\s*[-–—:|]|\s+)','i'))[1])::int::text=c->>'roomId'
  and u->'roomBlocked'='false'::jsonb and u->'roomOccupied' in('true'::jsonb,'false'::jsonb)
  and coalesce(u->>'occupancyState',case when u->'roomOccupied'='true'::jsonb then 'OCCUPIED' else 'VACANT' end) in('OCCUPIED','VACANT')) then 'UNIT_UNKNOWN_OR_BLOCKED'
 when c->'commissioningDisposition' is not null then case when c->'commissioningDisposition'->>'kind'='DEVELOPMENT_HISTORY'
  and c->'commissioningDisposition'->>'propertyId'=p_property and c->'commissioningDisposition'->>'sourceDate'=identity[3]
  and c->'commissioningDisposition'->>'caseVersion'=coalesce(c->>'lifecycleVersion','0') then 'ALREADY_HISTORY' else 'DISPOSITION_NEEDS_REVIEW' end
 else 'ELIGIBLE' end as disposition
 from cases cross join h),
summary as(select count(*) as candidates,count(*) filter(where disposition='ELIGIBLE') as eligible,
 coalesce(jsonb_agg(jsonb_build_object('caseId',c->>'id','version',md5(c::text),'caseVersion',coalesce((c->>'lifecycleVersion')::int,0),
  'sourceDate',identity[3],'unitId',identity[2],'reservationID',identity[1],'roomId',c->>'roomId','requirementIds',coalesce(requirements,'[]'::jsonb)) order by c->>'id') filter(where disposition='ELIGIBLE'),'[]'::jsonb) as entries,
 coalesce(jsonb_agg(jsonb_build_object('caseId',c->>'id','unitIds',c->'blockedUnitIds','reason',disposition) order by c->>'id') filter(where disposition<>'ELIGIBLE'),'[]'::jsonb) as retained,
 md5(coalesce(string_agg(md5(c::text)||disposition,',' order by c->>'id'),'')) as rows_hash from classified),
exclusions as(select disposition,count(*) as n from classified where disposition<>'ELIGIBLE' group by disposition),
before_units as(select distinct u from h,jsonb_array_elements(state_json->'guestCases')c,jsonb_array_elements_text(coalesce(c->'blockedUnitIds','[]'::jsonb))u where c->>'status'<>'RESOLVED'),
after_units as(select distinct u from h,jsonb_array_elements(state_json->'guestCases') as raw(case_record),jsonb_array_elements_text(coalesce(raw.case_record->'blockedUnitIds','[]'::jsonb))u where raw.case_record->>'status'<>'RESOLVED'
 and not exists(select 1 from classified x where x.c->>'id'=raw.case_record->>'id' and x.disposition in('ELIGIBLE','ALREADY_HISTORY'))),
unconfirmed_units as(select distinct identity[2] as u from classified where disposition in('ELIGIBLE','ALREADY_HISTORY') except select u from after_units)
select jsonb_build_object('schemaVersion',1,'available',coalesce((select safe from gate),false),'complete',coalesce((select safe from gate),false) and candidates<=1000,
 'cutoffDay',(select state_json->>'operatingDate' from h),'candidates',candidates,'eligible',eligible,'entries',entries,'retained',retained,
 'exclusions',coalesce((select jsonb_object_agg(disposition,n) from exclusions),'{}'::jsonb),
 'sourceScope','canonical:'||p_property||':pms-today','sourceRevision',(select revision from p),'sourceConfirmedAt',(select state_json->>'syncedAt' from p),
 'houseRevision',(select revision from h),'modeRevision',(select revision from m),
 'beforeDistinctUnits',(select count(*) from before_units),'afterDistinctUnits',(select count(*) from after_units),
 'unknownReadinessUnits',coalesce((select jsonb_agg(u order by u) from unconfirmed_units),'[]'::jsonb),
 'token',md5(jsonb_build_object('property',p_property,'house',(select revision from h),'source',(select revision from p),'mode',(select revision from m),
  'lifecycle',coalesce((select revision from lc),0),'rows',rows_hash,'requirements',(select md5(coalesce(string_agg(md5(to_jsonb(r)::text),',' order by r.id),'')) from linked r),
  'events',(select md5(coalesce(string_agg(md5(to_jsonb(e)::text),',' order by e.id),'')) from events e),'incoming',(select md5(coalesce(string_agg(id,',' order by id),'')) from incoming))::text)) from summary;
$$;
revoke all on function public.houseos_commissioning_room_move_snapshot(text) from public,anon,authenticated;
grant execute on function public.houseos_commissioning_room_move_snapshot(text) to service_role;
-- PROPOSAL ONLY. Combined Owner/DEVELOPMENT commissioning history contract.
-- Apply the reviewed private capacity and C room-move snapshot definitions in
-- the SAME approved transaction before this contract. No daily deletion replay.

create function public.houseos_commissioning_history_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with cap as materialized(select public.houseos_commissioning_capacity_snapshot(p_property) v),
cases as materialized(select public.houseos_commissioning_room_move_snapshot(p_property) v)
select jsonb_build_object('schemaVersion',1,'cutoffDay',cap.v->>'cutoffDay',
 'available',coalesce((cap.v->>'complete')::boolean,false) and coalesce((cases.v->>'available')::boolean,false),
 'complete',coalesce((cap.v->>'complete')::boolean,false) and coalesce((cases.v->>'complete')::boolean,false)
  and cap.v->>'cutoffDay'=cases.v->>'cutoffDay'
  and (select count(*)=count(distinct g->>'id') and count(*)=count(g->>'id') from public.houseos_shared_documents h,jsonb_array_elements(h.state_json->'guestCases')g where h.scope='house'),
 'capacity',cap.v,'roomMoves',cases.v,
 'eligible',(cap.v->>'eligible')::int+(cases.v->>'eligible')::int,
 'candidates',(cap.v->>'candidates')::int+(cases.v->>'candidates')::int,
 'token',md5(jsonb_build_object('property',p_property,'capacity',cap.v->>'token','roomMoves',cases.v->>'token')::text)) from cap,cases;
$$;

create function public.houseos_preview_commissioning_history(p_actor uuid,p_property text,p_receipt uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare s jsonb;receipt jsonb;mode jsonb;excluded jsonb;
begin
 perform public.houseos_commissioning_owner(p_actor,p_property);
 if p_receipt is not null then
  select payload_json into receipt from public.houseos_operational_events where id=p_receipt and property_id=p_property and event_type='COMMISSIONING_HISTORY';
  return jsonb_build_object('receipt',receipt);
 end if;
 select payload_json into receipt from public.houseos_operational_events where property_id=p_property and event_type='COMMISSIONING_HISTORY' order by occurred_at desc,id desc limit 1;
 select state_json into mode from public.houseos_shared_documents where scope='operating-mode';
 if mode->>'mode' is distinct from 'DEVELOPMENT' or mode->>'propertyId' is distinct from p_property or nullif(mode->>'goLiveAt','') is not null or exists(select 1 from jsonb_array_elements(coalesce(mode->'history','[]'::jsonb))x where x->>'to'='LIVE') then
  return jsonb_build_object('available',false,'reason','Available only during DEVELOPMENT before go-live.','lastReceipt',receipt);
 end if;
 s:=public.houseos_commissioning_history_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) or not coalesce((s->>'available')::boolean,false) then
  return jsonb_build_object('available',false,'complete',false,'reason','Complete current saved source, case, capacity and work evidence is unavailable. No empty scope or successful disposition is inferred.','lastReceipt',receipt);
 end if;
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into excluded from (
  select 'Capacity · '||key as key,value from jsonb_each(s->'capacity'->'exclusions')
  union all select 'Room moves · '||key,value from jsonb_each(s->'roomMoves'->'exclusions')) e;
 return jsonb_build_object('schemaVersion',1,'available',true,'complete',true,'cutoffDay',s->>'cutoffDay','eligible',s->'eligible','candidates',s->'candidates',
  'token',md5((s->>'token')||p_actor::text),'observedAt',clock_timestamp(),'lastReceipt',receipt,'exclusions',excluded,
  'classes',jsonb_build_object('capacity',(s->'capacity')-'entries'-'token',
   'roomMoves',((s->'roomMoves')-'entries'-'retained'-'token')||jsonb_build_object('affectedUnits',(select count(distinct e->>'unitId') from jsonb_array_elements(s->'roomMoves'->'entries')e))));
end;$$;

create function public.houseos_record_commissioning_history(p_actor uuid,p_property text,p_request uuid,p_token text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='2s' as $$
declare name text;scope_name text;s jsonb;receipt jsonb;mode jsonb;doc jsonb;rev bigint;additions jsonb;cases jsonb;stamp timestamptz:=clock_timestamp();excluded jsonb;
begin
 name:=public.houseos_commissioning_owner(p_actor,p_property);
 if p_request is null or p_token is null or p_token!~'^[0-9a-f]{32}$' or length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'Reviewed preview, request ID and reason required';end if;
 for scope_name in select x from unnest(array['capacity-control-ledger-v1','canonical:'||p_property||':pms-today','cloudbeds-room-move-ledger-v1','frontdesk-assignment-history','house','operating-mode','requirement-lifecycle-v1'])x order by x loop
  perform pg_advisory_xact_lock(hashtextextended(scope_name,0));
  perform 1 from public.houseos_shared_documents where scope=scope_name for update;
 end loop;
 select payload_json into receipt from public.houseos_operational_events where id=p_request;
 if receipt is not null then
  if not exists(select 1 from public.houseos_operational_events where id=p_request and property_id=p_property and event_type='COMMISSIONING_HISTORY') or receipt->>'actorUserId' is distinct from p_actor::text or receipt->>'previewToken' is distinct from p_token or receipt->>'reason' is distinct from btrim(p_reason) then raise exception 'Request ID belongs to a different operation' using errcode='42501';end if;
  return receipt||jsonb_build_object('replayed',true);
 end if;
 perform 1 from public.houseos_users where id=p_actor and active and role='Owner' for share;
 if not found then raise exception 'Active Owner required' using errcode='42501';end if;
 select state_json into mode from public.houseos_shared_documents where scope='operating-mode';
 if mode->>'mode' is distinct from 'DEVELOPMENT' or mode->>'propertyId' is distinct from p_property or nullif(mode->>'goLiveAt','') is not null or exists(select 1 from jsonb_array_elements(coalesce(mode->'history','[]'::jsonb))x where x->>'to'='LIVE') then raise exception 'Disabled outside pre-go-live DEVELOPMENT' using errcode='42501';end if;
 lock table public.houseos_requirements in share row exclusive mode;
 lock table public.houseos_operational_events in share row exclusive mode;
 s:=public.houseos_commissioning_history_snapshot(p_property);
 -- A request can wait for admission. Recheck actual wall-clock expiry after
 -- locks; statement_timestamp() alone would retain the request's start time.
 if not coalesce((s->>'complete')::boolean,false) or not coalesce((s->>'available')::boolean,false) or md5((s->>'token')||p_actor::text) is distinct from p_token
  or s->>'cutoffDay' is distinct from to_char(timezone('America/Mexico_City',clock_timestamp())-interval '7 hours','YYYY-MM-DD')
  or not exists(select 1 from public.houseos_shared_documents p where p.scope='canonical:'||p_property||':pms-today'
   and case when pg_input_is_valid(p.state_json->>'syncedAt','timestamptz') then (p.state_json->>'syncedAt')::timestamptz between clock_timestamp()-interval '5 minutes' and clock_timestamp() else false end
   and case when pg_input_is_valid(p.state_json->'data'->>'asOf','timestamptz') then (p.state_json->'data'->>'asOf')::timestamptz between clock_timestamp()-interval '5 minutes' and clock_timestamp() else false end) then
  return jsonb_build_object('conflict',true,'error','Saved sources, cases, work or freshness changed. Review a fresh complete preview.');
 end if;
 if (s->>'eligible')::int=0 then raise exception 'No eligible commissioning history';end if;
 stamp:=clock_timestamp();
 select coalesce(jsonb_agg(jsonb_build_object('caseId',e->>'caseId','disposition',jsonb_build_object(
  'schemaVersion',1,'kind','DEVELOPMENT_HISTORY','propertyId',p_property,'sourceDate',e->>'sourceDate','cutoffDay',s->>'cutoffDay',
  'requestId',p_request,'actorUserId',p_actor,'actor',name,'recordedAt',stamp,'reason',btrim(p_reason),'originalCaseFingerprint',e->>'version',
  'caseVersion',(e->>'caseVersion')::int,'originalStatus','OPEN','unitId',e->>'unitId','reservationID',e->>'reservationID',
  'sourceScope',s->'roomMoves'->>'sourceScope','sourceRevision',(s->'roomMoves'->>'sourceRevision')::bigint,'sourceConfirmedAt',s->'roomMoves'->>'sourceConfirmedAt',
  'requirementIds',e->'requirementIds','physicalReadiness','UNCONFIRMED')) order by e->>'caseId'),'[]'::jsonb) into cases from jsonb_array_elements(s->'roomMoves'->'entries')e;
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into excluded from (
  select 'Capacity · '||key as key,value from jsonb_each(s->'capacity'->'exclusions')
  union all select 'Room moves · '||key,value from jsonb_each(s->'roomMoves'->'exclusions'))e;
 receipt:=jsonb_build_object('schemaVersion',1,'requestId',p_request,'propertyId',p_property,'actorUserId',p_actor,'actor',name,'recordedAt',stamp,'reason',btrim(p_reason),
  'cutoffDay',s->>'cutoffDay','retired',s->'eligible','candidates',s->'candidates','exclusions',excluded,'previewToken',p_token,
  'classes',jsonb_build_object('capacity',jsonb_build_object('retired',s->'capacity'->'eligible'),
   'roomMoves',jsonb_build_object('retired',s->'roomMoves'->'eligible','unitCount',(select count(distinct e->>'unitId') from jsonb_array_elements(s->'roomMoves'->'entries')e),
    'requirementCount',(select count(distinct r) from jsonb_array_elements(s->'roomMoves'->'entries')e,jsonb_array_elements_text(e->'requirementIds')r))),
  'sourceScope',s->'roomMoves'->>'sourceScope','sourceRevision',s->'roomMoves'->'sourceRevision','sourceConfirmedAt',s->'roomMoves'->>'sourceConfirmedAt','caseDispositions',cases);
 -- Receipt and source disposition are one transaction. A failed write rolls
 -- back the receipt too; its identity also authenticates the trigger addition.
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'COMMISSIONING_HISTORY','HOUSE_OS','commissioning-history','COMMISSIONING',p_request::text,name,p_request::text,receipt);
 if (s->'capacity'->>'eligible')::int>0 then
  select state_json,revision into doc,rev from public.houseos_shared_documents where scope='requirement-lifecycle-v1';
  select jsonb_object_agg(e->>'id',jsonb_build_object('requirementId',e->>'id','dependencyIds','[]'::jsonb,'updatedAt',stamp,'statusOverride','CANCELLED',
   'cancellation',jsonb_build_object('reason','COMMISSIONING HISTORY · '||btrim(p_reason),'evidence','Past source-inactive untouched capacity control; source and work history retained. No restored capacity claimed.','cancelledAt',stamp,'cancelledBy',name),
   'commissioningHistory',jsonb_build_object('kind','COMMISSIONING_HISTORY','propertyId',p_property,'controlId',e->>'controlId','sourceRef',e->>'sourceRef','serviceDate',e->>'serviceDate','cutoffDay',s->>'cutoffDay','requestId',p_request,'recordedAt',stamp))) into additions from jsonb_array_elements(s->'capacity'->'entries')e;
  insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by)
  values('requirement-lifecycle-v1',coalesce(rev,0)+1,coalesce(doc,'{}'::jsonb)||jsonb_build_object('controls',coalesce(doc->'controls','{}'::jsonb)||additions),stamp,name)
  on conflict on constraint houseos_shared_documents_pkey do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 end if;
 if jsonb_array_length(cases)>0 then
  update public.houseos_shared_documents h set state_json=jsonb_set(h.state_json,'{guestCases}',
   (select jsonb_agg(case when e is null then g else g||jsonb_build_object('commissioningDisposition',e->'disposition') end order by ord)
    from jsonb_array_elements(h.state_json->'guestCases')with ordinality a(g,ord)
    left join lateral(select value e from jsonb_array_elements(cases) where value->>'caseId'=g->>'id')x on true)),
   revision=revision+1,updated_at=stamp,updated_by=name where h.scope='house';
 end if;
 return receipt;
end;$$;

create function public.houseos_guard_case_commissioning_history()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare prior_cases jsonb;next_cases jsonb;g jsonb;prior jsonb;metadata jsonb;restored jsonb:='[]'::jsonb;
begin
 if tg_op='INSERT' then
  if new.scope<>'house' then return new;end if;
  -- Shared CAS uses INSERT ... ON CONFLICT. Its BEFORE INSERT phase must
  -- compare with canonical history too, before the UPDATE trigger runs.
  select case when jsonb_typeof(state_json->'guestCases')='array' then state_json->'guestCases' else '[]'::jsonb end into prior_cases from public.houseos_shared_documents where scope='house' for update;
  prior_cases:=coalesce(prior_cases,'[]'::jsonb);
 else if old.scope<>'house' then if tg_op='DELETE' then return old;else return new;end if;end if;
  prior_cases:=case when jsonb_typeof(old.state_json->'guestCases')='array' then old.state_json->'guestCases' else '[]'::jsonb end;
 end if;
 if tg_op='DELETE' then
  if exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null) then raise exception 'Commissioning cases and their history must be retained' using errcode='40001';end if;return old;
 end if;
 next_cases:=case when jsonb_typeof(new.state_json->'guestCases')='array' then new.state_json->'guestCases' else '[]'::jsonb end;
 if not exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null)
  and not exists(select 1 from jsonb_array_elements(next_cases)c where c->'commissioningDisposition' is not null) then return new;end if;
 if (select count(*)<>count(distinct c->>'id') or count(*)<>count(c->>'id') from jsonb_array_elements(next_cases)c) then raise exception 'Case identity is ambiguous; commissioning history retained' using errcode='40001';end if;
 if exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null and not exists(select 1 from jsonb_array_elements(next_cases)n where n->>'id'=c->>'id')) then raise exception 'Commissioning cases and references must be retained' using errcode='40001';end if;
 for g in select value from jsonb_array_elements(next_cases) loop
  select value into prior from jsonb_array_elements(prior_cases) where value->>'id'=g->>'id';
  metadata:=g->'commissioningDisposition';
  if prior->'commissioningDisposition' is not null then
   if metadata is null or metadata='null'::jsonb then g:=g||jsonb_build_object('commissioningDisposition',prior->'commissioningDisposition');
   elsif metadata is distinct from prior->'commissioningDisposition' then raise exception 'Commissioning history is server-owned and immutable' using errcode='42501';end if;
  elsif metadata is not null then
   if prior is null or g-'commissioningDisposition' is distinct from prior or metadata->>'originalCaseFingerprint' is distinct from md5(prior::text)
    or not exists(select 1 from public.houseos_operational_events e,jsonb_array_elements(e.payload_json->'caseDispositions')d
      where e.id=case when metadata->>'requestId'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (metadata->>'requestId')::uuid end
       and e.property_id=metadata->>'propertyId' and e.event_type='COMMISSIONING_HISTORY'
       and e.xmin::text=mod(pg_current_xact_id()::text::numeric,4294967296)::text
       and d->>'caseId'=g->>'id' and d->'disposition'=metadata) then
    raise exception 'Commissioning disposition requires its exact atomic Owner receipt' using errcode='42501';
   end if;
  end if;
  restored:=restored||jsonb_build_array(g);
 end loop;
 new.state_json:=jsonb_set(new.state_json,'{guestCases}',restored);
 return new;
end;$$;
create trigger houseos_case_commissioning_history_guard before insert or update or delete on public.houseos_shared_documents for each row execute function public.houseos_guard_case_commissioning_history();
revoke all on function public.houseos_commissioning_history_snapshot(text),public.houseos_guard_case_commissioning_history(),public.houseos_commissioning_capacity_snapshot(text),public.houseos_guard_capacity_commissioning_history() from public,anon,authenticated,service_role;
revoke all on function public.houseos_preview_commissioning_history(uuid,text,uuid),public.houseos_record_commissioning_history(uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.houseos_preview_commissioning_history(uuid,text,uuid),public.houseos_record_commissioning_history(uuid,text,uuid,text,text) to service_role;
commit;
