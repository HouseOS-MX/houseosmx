-- DRAFT / NOT INSTALLED. Equivalent-result baseline read optimization only.
-- No reset, table/index change, grants, timeout changes or data writes.
-- Execute only after exact Control approval; the transaction rejects source/ACL drift.
-- UNION deduplicates each (Requirement ID, event ID) link before aggregation.
-- A shared event still contributes once to every Requirement it actually matches.
-- All other row/source/human hashes and the current proof/window reader are unchanged.
begin;
do $guard$begin
 if not exists(select 1 from pg_proc
   where oid=to_regprocedure('public.houseos_commissioning_baseline_rows(text)')
   and md5(prosrc)='d9fdfa421cc85c580c6bf31e9f2e6073' and pg_get_userbyid(proowner)='postgres'
   and proacl::text='{postgres=X/postgres}'
   and provolatile='s' and prosecdef and proretset
   and pg_get_function_result(oid)='TABLE(id uuid, key_hash text, row_hash text, source_hash text, human_hash text, audit_hash text, source text, status text, priority text, service_day text, already_history boolean, updated_at timestamp with time zone)'
   and prolang=(select oid from pg_language where lanname='sql')
   and proconfig=array['search_path=pg_catalog, public']) then
  raise exception 'Reviewed baseline row helper differs; inspect before installation';
 end if;
 if not exists(select 1 from pg_proc
   where oid=to_regprocedure('public.houseos_current_commissioning_baseline(text)')
   and md5(prosrc)='fb83ed915a7e6a9b46f91d5f754a5e0e'
   and pg_get_userbyid(proowner)='postgres'
   and proacl::text='{postgres=X/postgres,service_role=X/postgres}'
   and provolatile='s' and prosecdef and not proretset
   and prolang=(select oid from pg_language where lanname='plpgsql')
   and pg_get_function_result(oid)='jsonb'
   and proconfig=array['search_path=pg_catalog, public']) then
  raise exception 'Reviewed baseline proof reader differs; inspect before installation';
 end if;
end$guard$;

CREATE OR REPLACE FUNCTION public.houseos_commissioning_baseline_rows(p_property text)
 RETURNS TABLE(id uuid, key_hash text, row_hash text, source_hash text, human_hash text, audit_hash text, source text, status text, priority text, service_day text, already_history boolean, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $baseline_read$
with life as materialized(select state_json->'controls' c from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
cases as materialized(select c from public.houseos_shared_documents h,jsonb_array_elements(coalesce(h.state_json->'guestCases','[]'::jsonb))c where h.scope='house'),
events as materialized(select e from public.houseos_shared_documents t,jsonb_array_elements(coalesce(t.state_json->'calendarEvents','[]'::jsonb))e where t.scope='tools'),
b as materialized(select r.*,coalesce((select c->r.id::text from life),'{}'::jsonb) control from public.houseos_requirements r
 where r.property_id=p_property and r.status not in('VERIFIED','CANCELLED','SUPERSEDED')
 and coalesce((select c->r.id::text->>'statusOverride' from life),r.status) not in('VERIFIED','CANCELLED','SUPERSEDED')),
human_links as materialized(
 select b.id requirement_id,e.id event_id from b join public.houseos_operational_events e on e.requirement_id=b.id where e.property_id=p_property and (e.actor not like 'SYSTEM%' or e.person_id is not null or coalesce(e.payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or e.payload_json->>'actorUserId' is not null)
 union select b.id,e.id from b join public.houseos_operational_events e on e.entity_type='GUEST_CASE' and e.entity_id=b.guest_case_id where e.property_id=p_property and (e.actor not like 'SYSTEM%' or e.person_id is not null or coalesce(e.payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or e.payload_json->>'actorUserId' is not null)
 union select b.id,e.id from b join public.houseos_operational_events e on e.source_ref=b.source_ref where e.property_id=p_property and (e.actor not like 'SYSTEM%' or e.person_id is not null or coalesce(e.payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or e.payload_json->>'actorUserId' is not null)),
audit_hashes as materialized(select requirement_id,md5(string_agg(event_id::text,',' order by event_id)) audit_hash from human_links group by requirement_id)
select b.id,md5(b.requirement_key),md5(to_jsonb(b)::text),
 md5(jsonb_build_object('key',b.requirement_key,'source',b.source,'sourceRef',b.source_ref,'subjectType',b.subject_type,'subjectId',b.subject_id,
  'observation',b.observation,'requiredOutcome',b.required_outcome,'ownerFunction',b.owner_function,'roomId',b.room_id,'caseId',b.guest_case_id,'eventId',b.event_id,'maintenanceId',b.maintenance_id,
  'policy',jsonb_build_object('source',b.policy_json->'source','standardId',b.policy_json->'standardId','standardVersion',b.policy_json->'standardVersion',
   'checklistId',b.policy_json->'checklistId','exceptionSubjects',b.policy_json->'exceptionSubjects','conflictSubjects',b.policy_json->'conflictSubjects','unknownPopulation',b.policy_json->'unknownPopulation','signalKey',b.policy_json->'signalKey'))::text),
 md5(jsonb_build_object('status',b.status,'assignedPersonId',b.assigned_person_id,'evidence',b.evidence_ids,'verification',b.verification_json,
  'related',b.related_requirement_ids,'caseVersion',b.policy_json->'guestCaseVersion','workEpoch',b.policy_json->'guestCaseWorkEpoch',
  'cleaningObstructions',(select coalesce(jsonb_agg(jsonb_build_object('id',c->>'id','status',c->'status','blockedUnitIds',c->'blockedUnitIds','work',c->'cleaningObstruction') order by c->>'id'),'[]'::jsonb) from cases where c->'cleaningObstruction'->>'requirementId'=b.id::text),
  'control',b.control-'updatedAt'-'commissioningHistory')::text),
 coalesce(audit_hashes.audit_hash,md5('')),
 b.source,b.status,b.priority,
 coalesce(substring(b.source_ref from '^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$'),
  substring(b.source_ref from '^(?:turnover|arrival-ready|departure-reconcile|occupancy-reconcile)-(\d{4}-\d{2}-\d{2})-'),
  substring(b.source_ref from '^(?:future-occupancy|guest-data-completeness|bar-revenue-pace):(\d{4}-\d{2}-\d{2})$'),
  case when b.source_ref like 'FD-AUTO-MOVE-%' or b.source_ref like 'birthday:%' then substring(b.source_ref from '(\d{4}-\d{2}-\d{2})$') end,
  substring(b.subject_id from '^capacity:(\d{4}-\d{2}-\d{2})$'),
  (select c->'noShow'->>'checkIn' from cases where c->>'id'=b.guest_case_id),
  (select e->>'date' from events where e->>'id'=b.event_id)),
 coalesce((select c->'commissioningDisposition'->'requirementIds'?b.id::text from cases where c->>'id'=b.guest_case_id),false),b.updated_at from b left join audit_hashes on audit_hashes.requirement_id=b.id;
$baseline_read$;

do $guard$begin
 if not exists(select 1 from pg_proc
   where oid=to_regprocedure('public.houseos_commissioning_baseline_rows(text)')
   and md5(prosrc)='2c068983e5b004fbea92b6adb8b974df' and pg_get_userbyid(proowner)='postgres'
   and proacl::text='{postgres=X/postgres}'
   and provolatile='s' and prosecdef and proretset
   and pg_get_function_result(oid)='TABLE(id uuid, key_hash text, row_hash text, source_hash text, human_hash text, audit_hash text, source text, status text, priority text, service_day text, already_history boolean, updated_at timestamp with time zone)'
   and prolang=(select oid from pg_language where lanname='sql')
   and proconfig=array['search_path=pg_catalog, public']) then
  raise exception 'Reviewed baseline row helper differs; inspect before installation';
 end if;
 if not exists(select 1 from pg_proc
   where oid=to_regprocedure('public.houseos_current_commissioning_baseline(text)')
   and md5(prosrc)='fb83ed915a7e6a9b46f91d5f754a5e0e'
   and pg_get_userbyid(proowner)='postgres'
   and proacl::text='{postgres=X/postgres,service_role=X/postgres}'
   and provolatile='s' and prosecdef and not proretset
   and prolang=(select oid from pg_language where lanname='plpgsql')
   and pg_get_function_result(oid)='jsonb'
   and proconfig=array['search_path=pg_catalog, public']) then
  raise exception 'Reviewed baseline proof reader differs; inspect before installation';
 end if;
end$guard$;
commit;

