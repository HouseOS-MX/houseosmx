CREATE OR REPLACE FUNCTION public.houseos_current_commissioning_baseline(p_property text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare saved jsonb;proof jsonb;selected jsonb;
begin
 if p_property<>'8335835769864192' then raise exception 'Property access required' using errcode='42501';end if;
 select state_json->'baseline' into saved from public.houseos_shared_documents where scope='commissioning-reset-v1:'||p_property;
 select state_json into selected from public.houseos_shared_documents where scope='requirement-attention-history-v1:'||p_property;
 if saved is null and selected is null then return jsonb_build_object('schemaVersion',1,'propertyId',p_property,'proofs','[]'::jsonb);end if;
 if selected is not null and (selected->>'schemaVersion' is distinct from '1' or selected->>'propertyId' is distinct from p_property or jsonb_typeof(selected->'entries') is distinct from 'object' or (select count(*) from jsonb_object_keys(selected->'entries'))>10000) then raise exception 'Selected history evidence unavailable';end if;
 if saved is not null and (saved->>'schemaVersion' is distinct from '1' or jsonb_typeof(saved->'entries') is distinct from 'object'
  or (select count(*) from jsonb_object_keys(saved->'entries'))>10000
  or exists(select 1 from public.houseos_shared_documents where scope='requirement-lifecycle-v1' and jsonb_typeof(state_json->'controls') is distinct from 'object') ) then raise exception 'Baseline evidence unavailable';end if;
 if exists(select 1 from public.houseos_shared_documents where scope='requirement-lifecycle-v1' and jsonb_typeof(state_json->'controls') is distinct from 'object') then raise exception 'Lifecycle evidence unavailable';end if;
 with p as materialized(select state_json from public.houseos_shared_documents where scope='canonical:'||p_property||':pms-today'),
 h as materialized(select state_json->>'operatingDate' as day from public.houseos_shared_documents where scope='house'),
 attention_targets as materialized(select r.* from public.houseos_requirements r where r.property_id=p_property and exists(select 1 from jsonb_each(selected->'entries')e(k,v) where v->>'id'=r.id::text)),
 attention_cases as materialized(select c from public.houseos_shared_documents h,
  jsonb_array_elements(case when exists(select 1 from attention_targets where guest_case_id is not null)
   then coalesce(h.state_json->'guestCases','[]'::jsonb) else '[]'::jsonb end)c
  where h.scope='house' and exists(select 1 from attention_targets where guest_case_id=c->>'id')),
 attention_events as materialized(select e from public.houseos_shared_documents t,
  jsonb_array_elements(case when exists(select 1 from attention_targets where event_id is not null)
   then coalesce(t.state_json->'calendarEvents','[]'::jsonb) else '[]'::jsonb end)e
  where t.scope='tools' and exists(select 1 from attention_targets where event_id=e->>'id')),
 attention_contexts as materialized(select r.id,md5(jsonb_build_object('case',(select case
  when r.source='GUEST' and r.policy_json->>'standardId'='std-frontdesk-noshow' and r.guest_case_id like 'FD-AUTO-NOSHOW-%'
   and c->>'category'='No-show' and jsonb_typeof(c->'noShow')='object'
  then (c-'time')||jsonb_build_object('noShow',(c->'noShow')-'observedAt'-'lastObservedAt')
  else c end from attention_cases where c->>'id'=r.guest_case_id),
  'event',(select e from attention_events where e->>'id'=r.event_id))::text) context_hash from attention_targets r),
 rows as materialized(select * from public.houseos_commissioning_baseline_rows(p_property))
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'updatedAt',to_char(r.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'controlUpdatedAt',(select state_json->'controls'->r.id::text->>'updatedAt' from public.houseos_shared_documents where scope='requirement-lifecycle-v1')) order by r.id),'[]'::jsonb) into proof
 from rows r left join attention_contexts x on x.id=r.id where exists(select 1 from jsonb_each(saved->'entries')e(k,v) where k=r.key_hash and v->>'sourceHash'=r.source_hash and (v->>'humanHash'=r.human_hash or public.houseos_same_managed_confirmation(r.id,v->>'humanHash',case when pg_input_is_valid(saved->>'recordedAt','timestamptz') then (saved->>'recordedAt')::timestamptz else null end,saved->>'cutoffDay')) and v->>'auditHash'=r.audit_hash
 -- A future window is new work only after a saved authoritative source
 -- confirms that window. This is window proof, never proof of overbooking or
 -- physical readiness. The witness remains valid as
 -- last-confirmed history when the provider later becomes unavailable.
 and not case when pg_input_is_valid(r.service_day,'date') then coalesce(r.service_day>saved->>'cutoffDay' and r.service_day<=(select day from h)
  and exists(select 1 from p where state_json->>'propertyId'=p_property and state_json->'data'->'property'->>'id'=p_property
   and state_json->'data'->>'date'>=r.service_day and state_json->'data'->'counts'->'housekeepingAvailable'='true'::jsonb
   and case when pg_input_is_valid(state_json->>'syncedAt','timestamptz') and pg_input_is_valid(state_json->'data'->>'asOf','timestamptz') then
    (state_json->>'syncedAt')::timestamptz between timezone('America/Mexico_City',r.service_day::date+time '07:00') and statement_timestamp()
    and (state_json->'data'->>'asOf')::timestamptz between timezone('America/Mexico_City',r.service_day::date+time '07:00') and statement_timestamp() else false end),false) else false end)
 or exists(select 1 from jsonb_each(selected->'entries')e(k,v) where v->>'id'=r.id::text and v->>'keyHash'=r.key_hash
  and v->>'sourceHash'=r.source_hash and v->>'humanHash'=r.human_hash and v->>'auditHash'=r.audit_hash
  and v->>'contextHash'=x.context_hash and (v->>'serviceDay') is not distinct from r.service_day
  and v->>'recordedOperatingDate'>=coalesce(r.service_day,v->>'recordedOperatingDate'));
 return jsonb_build_object('schemaVersion',1,'propertyId',p_property,'requestId',saved->>'requestId','proofs',proof);
end;$function$
