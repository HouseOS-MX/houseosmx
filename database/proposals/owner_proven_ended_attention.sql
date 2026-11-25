-- PREPARATION ONLY. Install only after exact SQL/ACL/rollback review and specific
-- database authorization. No existing function, trigger, table or grant changes.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $$begin
 if md5((select prosrc from pg_proc where oid='public.houseos_current_commissioning_baseline(text)'::regprocedure)) is distinct from '899e17b95150fe0c2bc8c09af3cdac5d'
 or md5((select prosrc from pg_proc where oid='public.houseos_commissioning_baseline_rows(text)'::regprocedure)) is distinct from '92596e38333bfa54407cc342d6066f74'
 or md5((select prosrc from pg_proc where oid='public.houseos_selected_attention_snapshot(text,jsonb)'::regprocedure)) is distinct from 'fd993c5cd2c20ac0f33f960b318c855a'
 or not exists(select 1 from pg_proc where oid='public.houseos_current_commissioning_baseline(text)'::regprocedure and prosecdef and pg_get_userbyid(proowner)='postgres' and proconfig=array['search_path=pg_catalog, public'] and proacl::text='{postgres=X/postgres,service_role=X/postgres}')
 or not exists(select 1 from pg_proc where oid='public.houseos_commissioning_baseline_rows(text)'::regprocedure and prosecdef and pg_get_userbyid(proowner)='postgres' and proconfig=array['search_path=pg_catalog, public'] and proacl::text='{postgres=X/postgres}')
 or not exists(select 1 from pg_proc where oid='public.houseos_selected_attention_snapshot(text,jsonb)'::regprocedure and prosecdef and pg_get_userbyid(proowner)='postgres' and proconfig=array['search_path=pg_catalog, public'] and proacl::text='{postgres=X/postgres}')
 or not exists(select 1 from pg_trigger where tgname='houseos_selected_attention_preservation' and not tgisinternal) then
 raise exception 'Installed administrative contracts differ; inspect before installation';end if;
end$$;

-- The normal application resolves the same Owner/default/custom access policy.
-- Definer is required to call the existing private Owner reader, not to grant
-- clients table access. Every new function explicitly revokes PUBLIC below.
create function public.houseos_owner_attention_actor(p_actor uuid,p_property text)
returns text language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare actor text;access_state jsonb;a jsonb;
begin
 actor:=public.houseos_commissioning_owner(p_actor,p_property);
 select state_json into access_state from public.houseos_shared_documents where scope='access';
 if jsonb_typeof(access_state->'assignments') is distinct from 'object' then raise exception 'Canonical access unavailable' using errcode='42501';end if;
 if access_state->'assignments'?p_actor::text then
  a:=access_state->'assignments'->p_actor::text;
  if jsonb_typeof(a) is distinct from 'object' or a->>'userId' is distinct from p_actor::text
   or not coalesce(a->>'permissions' in('ALL','ROLE_DEFAULT') or jsonb_typeof(a->'permissions')='array' and a->'permissions'?'SYSTEM_CONFIG_EDIT',false)
   or not coalesce(a->>'properties'='ALL' or jsonb_typeof(a->'properties')='array' and a->'properties'?p_property,false) then
   raise exception 'Owner system/property access required' using errcode='42501';end if;
 end if;
 return actor;
end;$$;

create function public.houseos_owner_attention_digest(p_versions jsonb)
returns text language plpgsql immutable set search_path=pg_catalog,public as $$
declare v jsonb;digest text;
begin
 if jsonb_typeof(p_versions) is distinct from 'array' or jsonb_array_length(p_versions) not between 1 and 100
  or (select count(distinct e->>'id') from jsonb_array_elements(p_versions)e)<>jsonb_array_length(p_versions) then raise exception 'Bounded distinct exact versions required';end if;
 for v in select value from jsonb_array_elements(p_versions) loop
  if jsonb_typeof(v) is distinct from 'object' or (select array_agg(key order by key) from jsonb_object_keys(v)key) is distinct from array['id','rowHash','updatedAt']
   or not coalesce(v->>'id'~'^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',false)
   or not coalesce(v->>'rowHash'~'^[0-9a-f]{32}$',false) or not coalesce(v->>'updatedAt'~'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$',false)
   or not pg_input_is_valid(v->>'updatedAt','timestamptz') then raise exception 'Exact row fingerprint and version required';end if;
 end loop;
 select encode(sha256(convert_to(string_agg((e->>'id')||'|'||(e->>'updatedAt')||'|'||(e->>'rowHash'),chr(10) order by e->>'id'),'UTF8')),'hex') into digest from jsonb_array_elements(p_versions)e;
 return digest;
end;$$;

-- Deliberately narrower than general current-demand classification: only the
-- existing untouched prior DAILY STAYOVER window rule. Unknown/current/material
-- and all other categories are ineligible. No source expiry becomes clearance.
create function public.houseos_owner_attention_snapshot(p_property text,p_versions jsonb)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,public as $$
declare result jsonb;observed_at timestamptz:=clock_timestamp();
begin
 if p_property<>'8335835769864192' then raise exception 'Property access required' using errcode='42501';end if;
 perform public.houseos_owner_attention_digest(p_versions);
 with h as materialized(select revision,state_json->>'operatingDate' as day,state_json->'rooms' rooms,state_json->'roomControls' room_controls,state_json->'tasks' tasks,
  coalesce(state_json->'developmentTaskArchive','[]'::jsonb) archive,state_json->'guestCases' cases from public.houseos_shared_documents where scope='house'),
 p as materialized(select revision,state_json->>'propertyId' property_id,state_json->>'source' source,state_json->>'domain' domain,state_json->>'syncedAt' confirmed,state_json->'data' data from public.houseos_shared_documents where scope='canonical:'||p_property||':pms-today'),
 l as materialized(select revision,state_json->'controls' controls from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
 t as materialized(select revision,coalesce(state_json->'maintenanceTickets','[]'::jsonb) tickets from public.houseos_shared_documents where scope='tools'),
 history as materialized(select revision,state_json from public.houseos_shared_documents where scope='requirement-attention-history-v1:'||p_property),
 source as materialized(select h.day,p.confirmed,p.data->>'asOf' observed,
  coalesce(h.day=to_char(timezone('America/Mexico_City',observed_at)-interval '7 hours','YYYY-MM-DD')
   and p.property_id=p_property and p.source='CLOUDBEDS_PMS' and p.domain='pms-today' and p.data->>'ok'='true' and p.data->'property'->>'id'=p_property
   and p.data->>'date'=h.day and p.data->'counts'->>'housekeepingAvailable'='true'
   and jsonb_typeof(p.data->'housekeeping')='array' and jsonb_typeof(h.rooms)='object' and jsonb_typeof(h.room_controls)='object' and jsonb_typeof(h.tasks)='array'
   and jsonb_typeof(h.archive)='array' and jsonb_typeof(h.cases)='array' and jsonb_typeof(l.controls)='object' and jsonb_typeof(t.tickets)='array'
   and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(h.archive)='array' then h.archive else '[]'::jsonb end)d where jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d->'tasks') is distinct from 'array')
   and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(h.cases)='array' then h.cases else '[]'::jsonb end)c where jsonb_typeof(c) is distinct from 'object' or jsonb_typeof(c->'id') is distinct from 'string')
   and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(t.tickets)='array' then t.tickets else '[]'::jsonb end)m where jsonb_typeof(m) is distinct from 'object' or jsonb_typeof(m->'id') is distinct from 'string')
   and case when pg_input_is_valid(p.confirmed,'timestamptz') and pg_input_is_valid(p.data->>'asOf','timestamptz') then
    (p.data->>'asOf')::timestamptz<=(p.confirmed)::timestamptz and (p.confirmed)::timestamptz<=observed_at
    and observed_at-(p.confirmed)::timestamptz<=interval '5 minutes' and observed_at-(p.data->>'asOf')::timestamptz<=interval '5 minutes' else false end,false) valid
  from h cross join p cross join l cross join t),
 wanted as materialized(select e from jsonb_array_elements(p_versions)e),
 rows as materialized(select w.e,r.*,md5(to_jsonb(r)::text) raw_hash,substring(r.source_ref from '^stayover:[^:]+:([^:]+):\d{4}-\d{2}-\d{2}$') unit_id,
  substring(r.source_ref from '^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$') service_day from wanted w left join public.houseos_requirements r on r.id=(w.e->>'id')::uuid),
 facts as materialized(select r.*,(select controls?r.id::text from l) has_control,(select controls->r.id::text from l) control,
  (select rooms->>r.room_id from h) room_state,(select room_controls->r.room_id from h) room_control,(select room_controls?r.room_id from h) has_room_control,
  (select x from p,jsonb_array_elements(case when jsonb_typeof(p.data->'housekeeping')='array' then p.data->'housekeeping' else '[]'::jsonb end)x where x->>'roomID'=r.unit_id) physical,
  (select coalesce(jsonb_agg(c order by c->>'id'),'[]'::jsonb) from h,jsonb_array_elements(case when jsonb_typeof(h.cases)='array' then h.cases else '[]'::jsonb end)c where c->>'roomId'=r.room_id or coalesce(c->'blockedUnitIds','[]'::jsonb)?r.unit_id) cases,
  exists(select 1 from h,jsonb_array_elements(case when jsonb_typeof(h.tasks)='array' then h.tasks else '[]'::jsonb end)x where x->>'requirementId'=r.id::text or x->>'sourceRef' in(r.id::text,r.source_ref) or x->>'id' like 'requirement:'||r.id::text||':%')
   or exists(select 1 from h,jsonb_array_elements(case when jsonb_typeof(h.archive)='array' then h.archive else '[]'::jsonb end)d,
    jsonb_array_elements(case when jsonb_typeof(d->'tasks')='array' then d->'tasks' else '[]'::jsonb end)x where x->>'requirementId'=r.id::text or x->>'sourceRef' in(r.id::text,r.source_ref) or x->>'id' like 'requirement:'||r.id::text||':%') task_link,
  exists(select 1 from public.houseos_requirements q where q.property_id=p_property and coalesce(q.related_requirement_ids,'[]'::jsonb)?r.id::text) incoming_link,
  (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'actor',a.actor,'type',a.event_type,'person',a.person_id,'payload',a.payload_json) order by a.id),'[]'::jsonb) from public.houseos_operational_events a
   where a.property_id=p_property and (a.requirement_id=r.id or a.source_ref=r.source_ref)) audit,
  exists(select 1 from t,jsonb_array_elements(case when jsonb_typeof(t.tickets)='array' then t.tickets else '[]'::jsonb end)m where m->>'status' not in('RESOLVED','CLOSED','COMPLETED','VERIFIED','CANCELLED') and (m->>'roomId'=r.room_id or m->>'requirementId'=r.id::text)) maintenance_link
 from rows r),
 checked as materialized(select f.*,md5(jsonb_build_object('row',raw_hash,'control',control,'room',room_state,'roomControl',room_control,'physical',physical,'cases',cases,'audit',audit,'task',task_link,'incoming',incoming_link,'maintenance',maintenance_link)::text) context_hash,
 case when id is null or property_id is distinct from p_property then 'MISSING_OR_WRONG_PROPERTY'
 when source='MAINTENANCE' or subject_type='MAINTENANCE' or maintenance_id is not null then 'MAINTENANCE_PROTECTED'
 when status='VERIFIED' and (not coalesce(has_control,false) or jsonb_typeof(control)='object' and coalesce(control->>'statusOverride','VERIFIED')='VERIFIED') then 'ALREADY_VERIFIED'
 when not coalesce((select valid from source),false) then 'SOURCE_UNAVAILABLE'
 when updated_at is distinct from (e->>'updatedAt')::timestamptz or raw_hash is distinct from e->>'rowHash' then 'CHANGED_VERSION'
 when source<>'CLOUDBEDS' or policy_json->>'source' is distinct from 'PUBLISHED_STANDARD' or policy_json->>'standardId' is distinct from 'std-stayover-clean' then 'OTHER_CANONICAL_WORKFLOW'
 when service_day is null or not pg_input_is_valid(service_day,'date') or service_day>=(select day from source) then 'CURRENT_OR_UNPROVEN_WINDOW'
 when status<>'OPEN' or assigned_person_id is not null or coalesce(has_control,false) or evidence_ids is distinct from '[]'::jsonb or verification_json is not null or satisfied_at is not null
  or guest_case_id is not null or event_id is not null or related_requirement_ids is distinct from '[]'::jsonb or policy_json?'creationIssue' or task_link or incoming_link then 'HUMAN_OR_LINKED_WORK_PROTECTED'
 when room_state is null or room_state not in('READY','OCCUPIED','CLEANING','INSPECTION_DUE') or coalesce(has_room_control,false) and (jsonb_typeof(room_control) is distinct from 'object' or room_control->>'status' is null or room_control->>'status' not in('READY','OCCUPIED','CLEANING','INSPECTION_DUE')) or physical is null or physical->'roomBlocked' is distinct from 'false'::jsonb
  or maintenance_link or cases<>'[]'::jsonb then 'PHYSICAL_OR_MATERIAL_PROTECTED'
 when not exists(select 1 from jsonb_array_elements(audit)a where a->>'type'='REQUIREMENT_CREATED' and a->>'actor'='SYSTEM · Requirement engine') or
 exists(select 1 from jsonb_array_elements(audit)a where a->>'actor' is null or a->>'actor' not like 'SYSTEM%' or a->>'person' is not null or coalesce(a->'payload'->'humanAttribution','{}'::jsonb)<>'{}'::jsonb
  or jsonb_typeof(a->'payload') is distinct from 'object' or exists(select 1 from jsonb_object_keys(case when jsonb_typeof(a->'payload')='object' then a->'payload' else '{}'::jsonb end) k where k not in('status','previousStatus','requiredOutcome','standardId','standardVersion','deadline','deadlineIssue','assignedPersonId','verification'))
  or a->'payload'->>'assignedPersonId' is not null or a->'payload'->>'verification' is not null
  or a->'payload'?'actorUserId' or a->>'type' not in('REQUIREMENT_CREATED','REQUIREMENT_UPDATED','REQUIREMENT_ASSIGNED','REQUIREMENT_STATUS_CHANGED')
  or a->'payload'->>'status' in('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED') or a->'payload'->>'previousStatus' in('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED')) then 'HUMAN_OR_ORIGIN_PROTECTED'
 else 'PROVEN_ENDED' end qualification from facts f),
 output as materialized(select c.*,exists(select 1 from history,jsonb_each(case when jsonb_typeof(history.state_json->'entries')='object' then history.state_json->'entries' else '{}'::jsonb end)a where a.value->>'kind'='OWNER_PROVEN_ENDED_V1' and a.value->'reviewProof'->>'id'=c.id::text and a.value->'reviewProof'->>'rowHash'=c.raw_hash and a.value->'reviewProof'->>'contextHash'=c.context_hash) archived from checked c)
 select jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object('id',e->>'id','updatedAt',to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'rowHash',raw_hash,
  'contextHash',context_hash,'qualification',qualification,'archived',qualification='PROVEN_ENDED' and archived) order by e->>'id'),'[]'::jsonb),
  'sourceValid',coalesce((select valid from source),false),'operatingDate',(select day from h),'sourceAsOf',(select observed from source),'sourceConfirmedAt',(select confirmed from source),
  'selectionDigest',public.houseos_owner_attention_digest(p_versions),
  'snapshotHash',md5(jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object('row',raw_hash,'context',context_hash,'state',qualification,'archived',archived) order by e->>'id'),'[]'::jsonb),
   'house',(select revision from h),'pms',(select revision from p),'tools',(select revision from t),'life',(select revision from l),'history',coalesce((select revision from history),0),'day',(select day from h))::text)) into result from output;
 return result;
end;$$;

create function public.houseos_owner_attention_versions(p_actor uuid,p_property text,p_ids uuid[])
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,public as $$
declare versions jsonb;
begin
 perform public.houseos_owner_attention_actor(p_actor,p_property);
 if coalesce(cardinality(p_ids),0) not between 1 and 100 or (select count(distinct x) from unnest(p_ids)x)<>cardinality(p_ids) then raise exception 'Bounded exact IDs required';end if;
 select jsonb_agg(jsonb_build_object('id',r.id,'updatedAt',to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'rowHash',md5(to_jsonb(r)::text)) order by id) into versions from public.houseos_requirements r where property_id=p_property and id=any(p_ids);
 if jsonb_array_length(versions) is distinct from cardinality(p_ids) then raise exception 'A selected canonical row is unavailable';end if;
 return public.houseos_owner_attention_snapshot(p_property,versions);
end;$$;

create function public.houseos_preview_owner_attention(p_actor uuid,p_property text,p_versions jsonb,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,public as $$
declare s jsonb;archive_count integer;skip_count integer;
begin
 perform public.houseos_owner_attention_actor(p_actor,p_property);
 if length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'A review reason is required';end if;
 s:=public.houseos_owner_attention_snapshot(p_property,p_versions);
 select count(*)filter(where e->>'qualification'='PROVEN_ENDED' and e->>'archived'='false'),count(*)filter(where e->>'qualification'='ALREADY_VERIFIED') into archive_count,skip_count from jsonb_array_elements(s->'rows')e;
 return jsonb_build_object('versions',p_versions,'selectedCount',jsonb_array_length(p_versions),'archiveCount',archive_count,'alreadyVerifiedSkipped',skip_count,'selectionDigest',s->>'selectionDigest',
  'available',(s->>'sourceValid')::boolean and archive_count+skip_count=jsonb_array_length(p_versions),'reason','Only exact untouched source-proven ended daily versions are eligible; current, changed, unknown and protected work remains.',
  'token','review:'||md5((s->>'snapshotHash')||p_actor::text||btrim(p_reason)||(select revision::text from public.houseos_shared_documents where scope='access')));
end;$$;

create function public.houseos_read_owner_attention_receipt(p_actor uuid,p_property text,p_request uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare receipt jsonb;
begin
 perform public.houseos_owner_attention_actor(p_actor,p_property);
 select payload_json->'clientReceipt' into receipt from public.houseos_operational_events where id=p_request and property_id=p_property and event_type='REQUIREMENT_ATTENTION_HISTORY_RECORDED' and payload_json->>'decisionType'='OWNER_PROVEN_ENDED_V1' and payload_json->>'actorUserId'=p_actor::text;
 return jsonb_build_object('receipt',receipt);
end;$$;

create function public.houseos_record_owner_attention(p_actor uuid,p_property text,p_versions jsonb,p_request uuid,p_token text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='2s' as $$
declare actor text;scope_name text;previous jsonb;rev bigint;receipt jsonb;preview jsonb;s jsonb;entries jsonb;next_state jsonb;stamp timestamptz;digest text;archive_count integer;skip_count integer;
begin
 actor:=public.houseos_owner_attention_actor(p_actor,p_property);
 if p_request is null or not coalesce(p_token~'^review:[0-9a-f]{32}$',false) or length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'Original request, reason and preview required';end if;
 -- Same established lock order; no network/provider calls inside the transaction.
 lock table public.houseos_requirements in share row exclusive mode;
 lock table public.houseos_operational_events in share row exclusive mode;
 scope_name:='requirement-attention-history-v1:'||p_property;
 perform pg_advisory_xact_lock(hashtextextended(scope_name,0));
 select state_json,revision into previous,rev from public.houseos_shared_documents where scope=scope_name for update;
 select payload_json into receipt from public.houseos_operational_events where id=p_request;
 -- Validate the original selected input before accepting an idempotent replay.
 digest:=public.houseos_owner_attention_digest(p_versions);
 if receipt is not null then
  if receipt->>'decisionType' is distinct from 'OWNER_PROVEN_ENDED_V1' or receipt->>'actorUserId' is distinct from p_actor::text or receipt->>'propertyId' is distinct from p_property
   or receipt->'clientReceipt'->>'selectionDigest' is distinct from digest or receipt->'clientReceipt'->>'previewToken' is distinct from p_token or receipt->'clientReceipt'->>'reason' is distinct from btrim(p_reason) then raise exception 'Request belongs to another operation' using errcode='42501';end if;
  return receipt->'clientReceipt';
 end if;
 perform 1 from public.houseos_users where id=p_actor for share;
 perform 1 from public.houseos_shared_documents where scope in('access','house','tools','requirement-lifecycle-v1','canonical:'||p_property||':pms-today') order by scope for share;
 actor:=public.houseos_owner_attention_actor(p_actor,p_property);
 -- One locked source/row snapshot supplies eligibility, token AND entries.
 s:=public.houseos_owner_attention_snapshot(p_property,p_versions);
 select count(*)filter(where e->>'qualification'='PROVEN_ENDED' and e->>'archived'='false'),count(*)filter(where e->>'qualification'='ALREADY_VERIFIED') into archive_count,skip_count from jsonb_array_elements(s->'rows')e;
 preview:=jsonb_build_object('archiveCount',archive_count,'alreadyVerifiedSkipped',skip_count,'available',(s->>'sourceValid')::boolean and archive_count+skip_count=jsonb_array_length(p_versions),
  'token','review:'||md5((s->>'snapshotHash')||p_actor::text||btrim(p_reason)||(select revision::text from public.houseos_shared_documents where scope='access')));
 if not coalesce((preview->>'available')::boolean,false) or preview->>'token' is distinct from p_token then return jsonb_build_object('conflict',true,'notCommitted',true,'requestId',p_request,'error','Selected versions, authority or source evidence changed. Nothing was archived.');end if;
 if previous is not null and (previous->>'schemaVersion' is distinct from '1' or previous->>'propertyId' is distinct from p_property or jsonb_typeof(previous->'entries') is distinct from 'object') then raise exception 'Existing history is unavailable';end if;
 stamp:=clock_timestamp();
 if stamp-(s->>'sourceAsOf')::timestamptz>interval '5 minutes' or stamp-(s->>'sourceConfirmedAt')::timestamptz>interval '5 minutes'
  or s->>'operatingDate' is distinct from to_char(timezone('America/Mexico_City',stamp)-interval '7 hours','YYYY-MM-DD') then
  return jsonb_build_object('conflict',true,'notCommitted',true,'requestId',p_request,'error','The original source window expired. Nothing was archived.');end if;
 receipt:=jsonb_build_object('operation','ARCHIVE_SELECTED_ATTENTION','requestId',p_request,'actorUserId',p_actor,'propertyId',p_property,'selectionDigest',digest,'previewToken',p_token,
  'selectedCount',jsonb_array_length(p_versions),'archivedCount',preview->'archiveCount','alreadyVerifiedSkipped',preview->'alreadyVerifiedSkipped','removed',0,'reason',btrim(p_reason),
  'recordedAt',to_char(stamp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'actor',actor);
 if(preview->>'archiveCount')::integer>0 then
  select jsonb_object_agg(p_request::text||':'||(e->>'id'),jsonb_build_object('kind','OWNER_PROVEN_ENDED_V1','requestId',p_request,'recordedAt',receipt->>'recordedAt',
   'reviewProof',jsonb_build_object('id',e->>'id','updatedAt',e->>'updatedAt','rowHash',e->>'rowHash','contextHash',e->>'contextHash','serviceWindowSource',s->>'sourceAsOf','recordedOperatingDate',s->>'operatingDate'))) into entries
   from jsonb_array_elements(s->'rows')e where e->>'qualification'='PROVEN_ENDED' and e->>'archived'='false';
  next_state:=coalesce(previous,'{}'::jsonb)||jsonb_build_object('schemaVersion',1,'propertyId',p_property,'entries',coalesce(previous->'entries','{}'::jsonb)||entries,'lastReceipt',receipt);
  if(select count(*) from jsonb_object_keys(next_state->'entries'))>10000 then raise exception 'Retained history bound reached';end if;
 end if;
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'REQUIREMENT_ATTENTION_HISTORY_RECORDED','HOUSE_OS',scope_name,'REQUIREMENT_ATTENTION_HISTORY',p_request::text,actor,p_request::text,
  jsonb_build_object('operation','SELECTED_ATTENTION_HISTORY','decisionType','OWNER_PROVEN_ENDED_V1','actorUserId',p_actor,'propertyId',p_property,'clientReceipt',receipt,'entries',coalesce(entries,'{}'::jsonb),'documentHash',case when next_state is not null then md5(next_state::text) end));
 if next_state is not null then
  insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by) values(scope_name,coalesce(rev,0)+1,next_state,stamp,actor)
  on conflict on constraint houseos_shared_documents_pkey do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 end if;
 return receipt;
end;$$;

revoke all on function public.houseos_owner_attention_actor(uuid,text),public.houseos_owner_attention_digest(jsonb),public.houseos_owner_attention_snapshot(text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.houseos_owner_attention_versions(uuid,text,uuid[]),public.houseos_preview_owner_attention(uuid,text,jsonb,text),public.houseos_record_owner_attention(uuid,text,jsonb,uuid,text,text),public.houseos_read_owner_attention_receipt(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.houseos_owner_attention_versions(uuid,text,uuid[]),public.houseos_preview_owner_attention(uuid,text,jsonb,text),public.houseos_record_owner_attention(uuid,text,jsonb,uuid,text,text),public.houseos_read_owner_attention_receipt(uuid,text,uuid) to service_role;
commit;
