-- Read-only fragment for the existing Owner/DEVELOPMENT commissioning action.
-- The combined action owns locks, write/audit atomicity and receipt/retry.
-- This classifier NEVER changes cases, Requirements, occupancy or readiness.
begin;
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
commit;
