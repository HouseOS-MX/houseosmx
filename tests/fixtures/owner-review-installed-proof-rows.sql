-- Exact semantic-preserving batching of linked case facts for the timed-out
-- proof. No records, hashes, filters, permissions or limits change.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $$begin
 if not exists(select 1 from pg_proc where oid='public.houseos_commissioning_baseline_rows(text)'::regprocedure and md5(prosrc)='2c068983e5b004fbea92b6adb8b974df') then
  raise exception 'Installed baseline rows differ; review before correction';
 end if;
end$$;

CREATE OR REPLACE FUNCTION public.houseos_commissioning_baseline_rows(p_property text)
 RETURNS TABLE(id uuid, key_hash text, row_hash text, source_hash text, human_hash text, audit_hash text, source text, status text, priority text, service_day text, already_history boolean, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
with life as materialized(select state_json->'controls' c from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
cases as materialized(select c from public.houseos_shared_documents h,jsonb_array_elements(coalesce(h.state_json->'guestCases','[]'::jsonb))c where h.scope='house'),
case_facts as materialized(select c->>'id' case_id,c->'noShow'->>'checkIn' check_in,c->'commissioningDisposition'->'requirementIds' history_ids from cases),
case_groups as materialized(select case_id,array_agg(check_in) check_ins,array_agg(history_ids) history_ids from case_facts group by case_id),
obstructions as materialized(select c->'cleaningObstruction'->>'requirementId' requirement_id,
 jsonb_agg(jsonb_build_object('id',c->>'id','status',c->'status','blockedUnitIds',c->'blockedUnitIds','work',c->'cleaningObstruction') order by c->>'id') items
 from cases group by c->'cleaningObstruction'->>'requirementId'),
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
  'cleaningObstructions',coalesce(obstructions.items,'[]'::jsonb),
  'control',b.control-'updatedAt'-'commissioningHistory')::text),
 coalesce(audit_hashes.audit_hash,md5('')),
 b.source,b.status,b.priority,
 coalesce(substring(b.source_ref from '^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$'),
  substring(b.source_ref from '^(?:turnover|arrival-ready|departure-reconcile|occupancy-reconcile)-(\d{4}-\d{2}-\d{2})-'),
  substring(b.source_ref from '^(?:future-occupancy|guest-data-completeness|bar-revenue-pace):(\d{4}-\d{2}-\d{2})$'),
  case when b.source_ref like 'FD-AUTO-MOVE-%' or b.source_ref like 'birthday:%' then substring(b.source_ref from '(\d{4}-\d{2}-\d{2})$') end,
  substring(b.subject_id from '^capacity:(\d{4}-\d{2}-\d{2})$'),
  (select d from unnest(case_groups.check_ins) d),
  (select e->>'date' from events where e->>'id'=b.event_id)),
 coalesce((select d?b.id::text from unnest(case_groups.history_ids) d),false),b.updated_at from b left join audit_hashes on audit_hashes.requirement_id=b.id
 left join case_groups on case_groups.case_id=b.guest_case_id
 left join obstructions on obstructions.requirement_id=b.id::text;
$function$;

commit;
