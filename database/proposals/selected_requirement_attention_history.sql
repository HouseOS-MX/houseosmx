-- REVIEW PROPOSAL ONLY. No installation or administrative disposition authorized here.
-- Adds one fixed, selected-version history operation. Original work/status/physical
-- state and the global commissioning baseline/cutoff are never updated.
begin;
-- Abort the entire proposal on changed existing semantics, before any DDL.
do $$begin
 if not exists(select 1 from pg_proc where oid='public.houseos_current_commissioning_baseline(text)'::regprocedure and md5(prosrc)='fb83ed915a7e6a9b46f91d5f754a5e0e')
  or not exists(select 1 from pg_proc where oid='public.houseos_same_managed_confirmation(uuid,text,timestamptz,text)'::regprocedure and md5(prosrc)='c0bef590cf89325f90ece1acdf3bc14f') then
  raise exception 'Installed history readers differ from the reviewed baseline; inspect before installation';end if;
end$$;

create function public.houseos_attention_selection_digest(p_selection jsonb)
returns text language plpgsql immutable set search_path=pg_catalog,public as $$
declare v jsonb; k jsonb; text_value text; suffix text;
begin
 if jsonb_typeof(p_selection) is distinct from 'object' or
  (select array_agg(key order by key) from jsonb_object_keys(p_selection) key) is distinct from array['keepMaintenance','propertyId','reviewedAt','schemaVersion','versions'] or
  p_selection->>'schemaVersion' is distinct from '1' or p_selection->>'propertyId' is distinct from '8335835769864192' or
  jsonb_typeof(p_selection->'versions') is distinct from 'array' then raise exception 'Invalid reviewed selection';end if;
 if jsonb_array_length(p_selection->'versions')<>51 or
  (select count(distinct e->>'id') from jsonb_array_elements(p_selection->'versions') e)<>51 then raise exception 'Exactly 51 distinct reviewed versions required';end if;
 if not coalesce(p_selection->>'reviewedAt'~'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$',false) or
  not pg_input_is_valid(p_selection->>'reviewedAt','timestamptz') then raise exception 'Invalid review timestamp';end if;
 k:=p_selection->'keepMaintenance';
 for v in select value from jsonb_array_elements(p_selection->'versions') union all select k loop
  if jsonb_typeof(v) is distinct from 'object' or (select array_agg(key order by key) from jsonb_object_keys(v) key) is distinct from array['id','rowHash','updatedAt'] or
   not coalesce(v->>'id'~'^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',false) or
   not coalesce(v->>'rowHash'~'^[0-9a-f]{32}$',false) or
   not coalesce(v->>'updatedAt'~'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$',false) or
   not pg_input_is_valid(v->>'updatedAt','timestamptz') then raise exception 'Exact saved IDs, versions and row fingerprints required';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_selection->'versions') e where e->>'id'=k->>'id') then raise exception 'Maintenance must remain excluded';end if;
 text_value:='1'||chr(10)||(p_selection->>'propertyId')||chr(10)||(p_selection->>'reviewedAt')||chr(10)||'keep:'||(k->>'id')||'|'||(k->>'updatedAt')||'|'||(k->>'rowHash');
 select string_agg('retire:'||(e->>'id')||'|'||(e->>'updatedAt')||'|'||(e->>'rowHash'),chr(10) order by e->>'id') into suffix from jsonb_array_elements(p_selection->'versions') e;
 return encode(sha256(convert_to(text_value||chr(10)||suffix,'UTF8')),'hex');
end;$$;

-- A changed linked source must not remain hidden merely because the Requirement
-- reconciler has not yet updated that Requirement's own version.
create function public.houseos_attention_context(p_id uuid)
returns text language sql stable security definer set search_path=pg_catalog,public as $$
 select md5(jsonb_build_object('case',(select case
  -- Only this released detector rewrites autoCase.time and these two source
  -- clocks on an otherwise identical confirmation. Retain detectedAt, every
  -- outcome/evidence/physical/status field and all unknown fields unchanged.
  when r.source='GUEST' and r.policy_json->>'standardId'='std-frontdesk-noshow' and r.guest_case_id like 'FD-AUTO-NOSHOW-%'
   and c->>'category'='No-show' and jsonb_typeof(c->'noShow')='object'
  then (c-'time')||jsonb_build_object('noShow',(c->'noShow')-'observedAt'-'lastObservedAt')
  else c end from public.houseos_shared_documents h,jsonb_array_elements(coalesce(h.state_json->'guestCases','[]'::jsonb)) c where h.scope='house' and c->>'id'=r.guest_case_id),
  'event',(select e from public.houseos_shared_documents t,jsonb_array_elements(coalesce(t.state_json->'calendarEvents','[]'::jsonb)) e where t.scope='tools' and e->>'id'=r.event_id))::text)
 from public.houseos_requirements r where r.id=p_id;
$$;

create function public.houseos_selected_attention_snapshot(p_property text,p_selection jsonb)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare digest text; s jsonb; day text;
begin
 if p_property<>'8335835769864192' then raise exception 'Property access required' using errcode='42501';end if;
 digest:=public.houseos_attention_selection_digest(p_selection);
 if digest<>'56b935ab7404e4ce7ca5224c4b6eb3a6e55e23d22c3083bb804abafcd210ac2f' then raise exception 'Selection differs from the reviewed Owner decision' using errcode='42501';end if;
 select state_json->>'operatingDate' into day from public.houseos_shared_documents where scope='house';
 with wanted as materialized(select e from jsonb_array_elements(p_selection->'versions') e),
 life as materialized(select revision,state_json->'controls' controls from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
 semantic as materialized(select * from public.houseos_commissioning_baseline_rows(p_property)),
 rows as materialized(select (w.e->>'id')::uuid id,b.key_hash,b.source_hash,b.human_hash,b.audit_hash,b.service_day,
  public.houseos_attention_context(r.id) context_hash,
  md5(jsonb_build_object('row',to_jsonb(r),'control',(select controls->r.id::text from life),
   'context',public.houseos_attention_context(r.id))::text) snapshot_hash,
  case when r.id is null or r.property_id is distinct from p_property then 'INVALID'
   when r.status='VERIFIED' and coalesce((select controls->r.id::text->>'statusOverride' from life),'VERIFIED')='VERIFIED' then 'ALREADY_VERIFIED'
   when b.id is not null and r.updated_at=(w.e->>'updatedAt')::timestamptz and md5(to_jsonb(r)::text)=w.e->>'rowHash'
    and r.source<>'MAINTENANCE' and r.maintenance_id is null and r.subject_type<>'MAINTENANCE'
    and (b.service_day is null or b.service_day<=day) then 'EXACT_ELIGIBLE'
   else 'INVALID' end target_state
  from wanted w left join public.houseos_requirements r on r.id=(w.e->>'id')::uuid
  left join semantic b on b.id=r.id),
 mode as(select revision,state_json from public.houseos_shared_documents where scope='operating-mode'),
 g as(select count(*) n,count(*)filter(where target_state='EXACT_ELIGIBLE') eligible,
  count(*)filter(where target_state='ALREADY_VERIFIED') skipped,count(*)filter(where target_state='INVALID') invalid,
  coalesce(jsonb_object_agg(id::text,jsonb_build_object('id',id,'keyHash',key_hash,'sourceHash',source_hash,'humanHash',human_hash,'auditHash',audit_hash,'contextHash',context_hash,'serviceDay',service_day))filter(where target_state='EXACT_ELIGIBLE'),'{}'::jsonb) entries,
  md5(coalesce(string_agg(id::text||snapshot_hash||target_state,',' order by id),'')) rows_hash from rows)
 select jsonb_build_object('schemaVersion',1,'selectionDigest',digest,'approvedTargets',51,'actualRetired',eligible,'alreadyVerifiedSkipped',skipped,'invalidTargets',invalid,'maintenanceKept',1,'recordedOperatingDate',day,'entries',entries,
  'complete',n=51 and invalid=0 and exists(select 1 from public.houseos_requirements r where r.id=(p_selection->'keepMaintenance'->>'id')::uuid and r.property_id=p_property and
    r.source='MAINTENANCE' and r.updated_at=(p_selection->'keepMaintenance'->>'updatedAt')::timestamptz and md5(to_jsonb(r)::text)=p_selection->'keepMaintenance'->>'rowHash')
   and day=to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD')
   and (select state_json->>'mode'='DEVELOPMENT' and state_json->>'propertyId'=p_property and nullif(state_json->>'goLiveAt','') is null and
    not exists(select 1 from jsonb_array_elements(coalesce(state_json->'history','[]'::jsonb)) e where e->>'to'='LIVE') from mode)
   and not exists(select 1 from public.houseos_shared_documents where scope='requirement-lifecycle-v1' and jsonb_typeof(state_json->'controls') is distinct from 'object')
   and not exists(select 1 from public.houseos_operational_events where property_id=p_property and event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED' and payload_json->>'selectionDigest'=digest),
  'token',md5(jsonb_build_object('selection',digest,'rows',rows_hash,'day',day,'mode',(select revision from mode),'life',coalesce((select revision from life),0),
   'history',coalesce((select revision from public.houseos_shared_documents where scope='requirement-attention-history-v1:'||p_property),0))::text)) into s from g;
 return s;
end;$$;

create function public.houseos_preview_selected_attention(p_actor uuid,p_property text,p_selection jsonb)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare s jsonb;
begin
 perform public.houseos_commissioning_owner(p_actor,p_property);
 s:=public.houseos_selected_attention_snapshot(p_property,p_selection);
 return (s-'entries')||jsonb_build_object('available',coalesce((s->>'complete')::boolean,false),'reason',case when not coalesce((s->>'complete')::boolean,false) then 'A selected version, Maintenance, source or administrative authority changed. Nothing may be retired.' end,
  'observedAt',clock_timestamp(),'token','selected:'||md5((s->>'token')||p_actor::text));
end;$$;

create function public.houseos_read_selected_attention_receipt(p_actor uuid,p_property text,p_request uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare receipt jsonb;
begin
 perform public.houseos_commissioning_owner(p_actor,p_property);
 select payload_json-'entries'-'documentHash' into receipt from public.houseos_operational_events where id=p_request and property_id=p_property and event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED' and payload_json->>'actorUserId'=p_actor::text;
 return jsonb_build_object('receipt',receipt);
end;$$;

create function public.houseos_record_selected_attention(p_actor uuid,p_property text,p_selection jsonb,p_request uuid,p_token text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='2s' as $$
declare actor text;scope_name text;previous jsonb;rev bigint;s jsonb;m jsonb;receipt jsonb;next_state jsonb;stamp timestamptz;digest text;entries jsonb;
begin
 actor:=public.houseos_commissioning_owner(p_actor,p_property);
 digest:=public.houseos_attention_selection_digest(p_selection);
 if digest<>'56b935ab7404e4ce7ca5224c4b6eb3a6e55e23d22c3083bb804abafcd210ac2f' or p_request is null or not coalesce(p_token~'^selected:[0-9a-f]{32}$',false) or
  length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'Exact reviewed Owner selection, request, preview and reason required';end if;
 -- Match the existing administrative lock order; bounded SQL only, no network.
 lock table public.houseos_requirements in share row exclusive mode;
 lock table public.houseos_operational_events in share row exclusive mode;
 scope_name:='requirement-attention-history-v1:'||p_property;
 perform pg_advisory_xact_lock(hashtextextended(scope_name,0));
 select state_json,revision into previous,rev from public.houseos_shared_documents where scope=scope_name for update;
 select payload_json-'entries'-'documentHash' into receipt from public.houseos_operational_events where id=p_request;
 if receipt is not null then
  if receipt->>'operation' is distinct from 'SELECTED_ATTENTION_HISTORY' or receipt->>'actorUserId' is distinct from p_actor::text or receipt->>'propertyId' is distinct from p_property or
   receipt->>'selectionDigest' is distinct from digest or receipt->>'previewToken' is distinct from p_token or receipt->>'reason' is distinct from btrim(p_reason) or
   not exists(select 1 from public.houseos_operational_events where id=p_request and event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED' and property_id=p_property) then raise exception 'Request ID belongs to another operation' using errcode='42501';end if;
  return receipt||jsonb_build_object('replayed',true);
 end if;
 perform 1 from public.houseos_users where id=p_actor and active and role='Owner' for share;
 if not found then raise exception 'Active Owner required' using errcode='42501';end if;
 -- Lock governing sources in stable order. A concurrent source writer either
 -- precedes this snapshot or waits; it cannot be silently incorporated later.
 perform 1 from public.houseos_shared_documents where scope in('house','tools','operating-mode','requirement-lifecycle-v1') order by scope for share;
 s:=public.houseos_selected_attention_snapshot(p_property,p_selection);
 if not coalesce((s->>'complete')::boolean,false) or 'selected:'||md5((s->>'token')||p_actor::text) is distinct from p_token then
  return jsonb_build_object('conflict',true,'error','Selected versions or governing evidence changed. Nothing was retired.');end if;
 if previous is not null and (previous->>'schemaVersion' is distinct from '1' or previous->>'propertyId' is distinct from p_property or jsonb_typeof(previous->'entries') is distinct from 'object') then raise exception 'Selected history is unavailable';end if;
 stamp:=clock_timestamp();
 receipt:=jsonb_build_object('schemaVersion',1,'operation','SELECTED_ATTENTION_HISTORY','requestId',p_request,'propertyId',p_property,'actorUserId',p_actor,'actor',actor,'recordedAt',stamp,'recordedOperatingDate',s->>'recordedOperatingDate',
  'selectionDigest',digest,'approvedTargets',51,'actualRetired',s->'actualRetired','alreadyVerifiedSkipped',s->'alreadyVerifiedSkipped',
  'outcome',case when(s->>'actualRetired')::integer=0 then 'NO_ACTION_REQUIRED' else 'HISTORY_RECORDED' end,
  'maintenanceKept',1,'removed',0,'reason',btrim(p_reason),'previewToken',p_token);
 if(s->>'actualRetired')::integer=0 then
  -- An immutable no-action receipt remains independently recoverable. No empty
  -- history document or source/work/status mutation is created for completed work.
  insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
  values(p_request,stamp,p_property,'REQUIREMENT_ATTENTION_HISTORY_RECORDED','HOUSE_OS',scope_name,'REQUIREMENT_ATTENTION_HISTORY',p_request::text,actor,p_request::text,receipt);
  return receipt;
 end if;
 select jsonb_object_agg(p_request::text||':'||key,value||jsonb_build_object('requestId',p_request,'recordedAt',stamp,'recordedOperatingDate',s->>'recordedOperatingDate')) into entries from jsonb_each(s->'entries');
 next_state:=coalesce(previous,'{}'::jsonb)||jsonb_build_object('schemaVersion',1,'propertyId',p_property,'entries',coalesce(previous->'entries','{}'::jsonb)||entries,'lastReceipt',receipt);
 if(select count(*) from jsonb_object_keys(next_state->'entries'))>10000 then raise exception 'Selected history exceeds reviewed bound';end if;
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'REQUIREMENT_ATTENTION_HISTORY_RECORDED','HOUSE_OS',scope_name,'REQUIREMENT_ATTENTION_HISTORY',p_request::text,actor,p_request::text,receipt||jsonb_build_object('entries',entries,'documentHash',md5(next_state::text)));
 insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by) values(scope_name,coalesce(rev,0)+1,next_state,stamp,actor)
 on conflict on constraint houseos_shared_documents_pkey do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 return receipt;
end;$$;

create function public.houseos_preserve_selected_attention()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare request_id uuid;prior jsonb;incoming jsonb;
begin
 if tg_op='UPDATE' and old.scope='requirement-attention-history-v1:8335835769864192' and new.scope is distinct from old.scope then raise exception 'Selected history scope must be retained' using errcode='40001';end if;
 if(case when tg_op='DELETE' then old.scope else new.scope end)<>'requirement-attention-history-v1:8335835769864192' then if tg_op='DELETE' then return old;else return new;end if;end if;
 if tg_op='DELETE' then raise exception 'Selected history and receipts must be retained' using errcode='40001';end if;
 if tg_op='UPDATE' then prior:=old.state_json;end if;
 incoming:=new.state_json;
 if prior=incoming then return new;end if;
 if prior is not null and (not coalesce((incoming->'entries') @> (prior->'entries'),false) or incoming->>'propertyId' is distinct from prior->>'propertyId') then raise exception 'Original selected history must remain unchanged' using errcode='40001';end if;
 request_id:=(incoming->'lastReceipt'->>'requestId')::uuid;
 if not exists(select 1 from public.houseos_operational_events e where e.id=request_id and e.property_id='8335835769864192' and e.event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED' and
  e.payload_json->>'operation'='SELECTED_ATTENTION_HISTORY' and e.payload_json->>'documentHash'=md5(incoming::text) and e.xmin::text=mod(pg_current_xact_id()::text::numeric,4294967296)::text) then
  raise exception 'Selected history requires its exact atomic Owner receipt' using errcode='42501';end if;
 return new;
end;$$;
create trigger houseos_selected_attention_preservation before insert or update or delete on public.houseos_shared_documents for each row execute function public.houseos_preserve_selected_attention();

revoke all on function public.houseos_attention_selection_digest(jsonb),public.houseos_attention_context(uuid),public.houseos_selected_attention_snapshot(text,jsonb),public.houseos_preserve_selected_attention() from public,anon,authenticated,service_role;
revoke all on function public.houseos_preview_selected_attention(uuid,text,jsonb),public.houseos_record_selected_attention(uuid,text,jsonb,uuid,text,text),public.houseos_read_selected_attention_receipt(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.houseos_preview_selected_attention(uuid,text,jsonb),public.houseos_record_selected_attention(uuid,text,jsonb,uuid,text,text),public.houseos_read_selected_attention_receipt(uuid,text,uuid) to service_role;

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
 rows as materialized(select * from public.houseos_commissioning_baseline_rows(p_property))
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'updatedAt',to_char(r.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'controlUpdatedAt',(select state_json->'controls'->r.id::text->>'updatedAt' from public.houseos_shared_documents where scope='requirement-lifecycle-v1')) order by r.id),'[]'::jsonb) into proof
 from rows r where exists(select 1 from jsonb_each(saved->'entries')e(k,v) where k=r.key_hash and v->>'sourceHash'=r.source_hash and (v->>'humanHash'=r.human_hash or public.houseos_same_managed_confirmation(r.id,v->>'humanHash',case when pg_input_is_valid(saved->>'recordedAt','timestamptz') then (saved->>'recordedAt')::timestamptz else null end,saved->>'cutoffDay')) and v->>'auditHash'=r.audit_hash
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
  and v->>'contextHash'=public.houseos_attention_context(r.id) and (v->>'serviceDay') is not distinct from r.service_day
  and v->>'recordedOperatingDate'>=coalesce(r.service_day,v->>'recordedOperatingDate'));
 return jsonb_build_object('schemaVersion',1,'propertyId',p_property,'requestId',saved->>'requestId','proofs',proof);
end;$function$;


revoke all on function public.houseos_current_commissioning_baseline(text) from public,anon,authenticated;
grant execute on function public.houseos_current_commissioning_baseline(text) to service_role;

notify pgrst,'reload schema';
commit;
