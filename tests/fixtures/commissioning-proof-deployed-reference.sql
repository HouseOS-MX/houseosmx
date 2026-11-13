-- Static deployed proof-reader definitions captured 2026-11-13; no operational data.
-- Used only in isolated equivalence tests. The candidate must not replace either.
CREATE OR REPLACE FUNCTION public.houseos_same_managed_confirmation(p_id uuid, p_human_hash text, p_recorded_at timestamp with time zone, p_cutoff_day text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare r public.houseos_requirements%rowtype;current_audit jsonb;old_audit jsonb;control jsonb;obstructions jsonb;expected_actor text;reconstructed text;
begin
 if p_recorded_at is null or p_recorded_at>statement_timestamp() or p_cutoff_day is null or p_cutoff_day is distinct from (select state_json->>'operatingDate' from public.houseos_shared_documents where scope='house') then return false;end if;
 select * into r from public.houseos_requirements where id=p_id and property_id='8335835769864192' and source='SYSTEM'
  and ((source_ref='dob-capture-current' and policy_json->>'standardId'='std-frontdesk-dob-capture') or (source_ref='nationality-capture-current' and policy_json->>'standardId'='std-frontdesk-nationality-capture'))
  and policy_json->>'standardVersion'='1' and policy_json->>'verificationPolicy'='SYSTEM · CLOUDBEDS';
 if not found or jsonb_typeof(r.evidence_ids) is distinct from 'array' then return false;end if;
 if jsonb_array_length(r.evidence_ids)<>1 or coalesce(r.evidence_ids->>0,'')!~'^[0-9a-f]{64}$' then return false;end if;
 expected_actor:=case when r.source_ref='dob-capture-current' then 'SYSTEM · DOB Three-S' else 'SYSTEM · Nationality Three-S' end;
 select payload_json into current_audit from public.houseos_operational_events where property_id=r.property_id and event_type='STANDARD_AUDIT_RECORDED' and source='SYSTEM'
  and entity_type='STANDARD' and entity_id=r.policy_json->>'standardId' and source_ref=(r.policy_json->>'standardId')||':v1' and actor=expected_actor and person_id is null
  and payload_json->>'standardId'=r.policy_json->>'standardId' and payload_json->>'standardVersion'='1'
  and payload_json->>'fingerprint'=r.evidence_ids->>0 and occurred_at<=statement_timestamp() order by occurred_at desc,id desc limit 1;
 if current_audit is null then return false;end if;
 select coalesce(state_json->'controls'->r.id::text,'{}'::jsonb) into control from public.houseos_shared_documents where scope='requirement-lifecycle-v1';control:=coalesce(control,'{}'::jsonb);
 select coalesce(jsonb_agg(jsonb_build_object('id',c->>'id','status',c->'status','blockedUnitIds',c->'blockedUnitIds','work',c->'cleaningObstruction') order by c->>'id'),'[]'::jsonb) into obstructions
  from public.houseos_shared_documents h,jsonb_array_elements(coalesce(h.state_json->'guestCases','[]'::jsonb))c where h.scope='house' and c->'cleaningObstruction'->>'requirementId'=r.id::text;
 -- Bounded prior trusted audit candidates. A partial earlier write cannot be
 -- guessed: the reconstructed captured hash must match exactly.
 for old_audit in select payload_json from public.houseos_operational_events where property_id=r.property_id and event_type='STANDARD_AUDIT_RECORDED' and source='SYSTEM'
  and entity_type='STANDARD' and entity_id=r.policy_json->>'standardId' and source_ref=(r.policy_json->>'standardId')||':v1' and actor=expected_actor and person_id is null
  and payload_json->>'standardId'=r.policy_json->>'standardId' and payload_json->>'standardVersion'='1' and payload_json->>'fingerprint'~'^[0-9a-f]{64}$'
  and occurred_at<=p_recorded_at order by occurred_at desc,id desc limit 16 loop
  if (old_audit-array['fingerprint','sourceTimestamp','populationTimestamp','dobEvidenceTimestamp','freshness'])
    is distinct from (current_audit-array['fingerprint','sourceTimestamp','populationTimestamp','dobEvidenceTimestamp','freshness']) then continue;end if;
  reconstructed:=md5(jsonb_build_object('status',r.status,'assignedPersonId',r.assigned_person_id,'evidence',jsonb_build_array(old_audit->>'fingerprint'),'verification',r.verification_json,
   'related',r.related_requirement_ids,'caseVersion',r.policy_json->'guestCaseVersion','workEpoch',r.policy_json->'guestCaseWorkEpoch','cleaningObstructions',obstructions,'control',control-'updatedAt'-'commissioningHistory')::text);
  if reconstructed=p_human_hash then return true;end if;
 end loop;
 return false;
end;$function$;
CREATE OR REPLACE FUNCTION public.houseos_current_commissioning_baseline(p_property text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare saved jsonb;proof jsonb;
begin
 if p_property<>'8335835769864192' then raise exception 'Property access required' using errcode='42501';end if;
 select state_json->'baseline' into saved from public.houseos_shared_documents where scope='commissioning-reset-v1:'||p_property;
 if saved is null then return jsonb_build_object('schemaVersion',1,'propertyId',p_property,'proofs','[]'::jsonb);end if;
 if saved->>'schemaVersion' is distinct from '1' or jsonb_typeof(saved->'entries') is distinct from 'object'
  or (select count(*) from jsonb_object_keys(saved->'entries'))>10000
  or exists(select 1 from public.houseos_shared_documents where scope='requirement-lifecycle-v1' and jsonb_typeof(state_json->'controls') is distinct from 'object') then raise exception 'Baseline evidence unavailable';end if;
 with p as materialized(select state_json from public.houseos_shared_documents where scope='canonical:'||p_property||':pms-today'),
 h as materialized(select state_json->>'operatingDate' as day from public.houseos_shared_documents where scope='house'),
 rows as materialized(select * from public.houseos_commissioning_baseline_rows(p_property))
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'updatedAt',to_char(r.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'controlUpdatedAt',(select state_json->'controls'->r.id::text->>'updatedAt' from public.houseos_shared_documents where scope='requirement-lifecycle-v1')) order by r.id),'[]'::jsonb) into proof
 from rows r join jsonb_each(saved->'entries')e(k,v) on k=r.key_hash
 where v->>'sourceHash'=r.source_hash and (v->>'humanHash'=r.human_hash or public.houseos_same_managed_confirmation(r.id,v->>'humanHash',case when pg_input_is_valid(saved->>'recordedAt','timestamptz') then (saved->>'recordedAt')::timestamptz else null end,saved->>'cutoffDay')) and v->>'auditHash'=r.audit_hash
 -- A future window is new work only after a saved authoritative source
 -- confirms that window. This is window proof, never proof of overbooking or
 -- physical readiness. The witness remains valid as
 -- last-confirmed history when the provider later becomes unavailable.
 and not case when pg_input_is_valid(r.service_day,'date') then coalesce(r.service_day>saved->>'cutoffDay' and r.service_day<=(select day from h)
  and exists(select 1 from p where state_json->>'propertyId'=p_property and state_json->'data'->'property'->>'id'=p_property
   and state_json->'data'->>'date'>=r.service_day and state_json->'data'->'counts'->'housekeepingAvailable'='true'::jsonb
   and case when pg_input_is_valid(state_json->>'syncedAt','timestamptz') and pg_input_is_valid(state_json->'data'->>'asOf','timestamptz') then
    (state_json->>'syncedAt')::timestamptz between timezone('America/Mexico_City',r.service_day::date+time '07:00') and statement_timestamp()
    and (state_json->'data'->>'asOf')::timestamptz between timezone('America/Mexico_City',r.service_day::date+time '07:00') and statement_timestamp() else false end),false) else false end;
 return jsonb_build_object('schemaVersion',1,'propertyId',p_property,'requestId',saved->>'requestId','proofs',proof);
end;$function$;

