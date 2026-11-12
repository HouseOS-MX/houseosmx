-- LOCAL REVIEW PROPOSAL. Full pre-launch reporting baseline; no source/work deletion.
-- Install SQL before the matching application. No role/database timeout changes.
begin;
do $$begin
 if not exists(select 1 from pg_proc where oid='public.houseos_reset_commissioning_backlog(uuid,text,uuid,text,text)'::regprocedure
  and md5(prosrc)='1d621325ead6af946a24280845625ab9' and pg_get_userbyid(proowner)='postgres'
  and proacl::text='{postgres=X/postgres,service_role=X/postgres}' and proconfig=array['search_path=pg_catalog, public','lock_timeout=2s']) then
  raise exception 'Reviewed commissioning reset differs; inspect before installation';
 end if;
end$$;

-- A semantic version deliberately excludes priority, deadline, created/updated
-- times and source-confirmation metadata. Evidence/verification times describe
-- actual work and are retained. Audit identities also prevent a later status
-- reversal from silently hiding work performed after a baseline.
create function public.houseos_commissioning_baseline_rows(p_property text)
returns table(id uuid,key_hash text,row_hash text,source_hash text,human_hash text,audit_hash text,
 source text,status text,priority text,service_day text,already_history boolean,updated_at timestamptz)
language sql stable security definer set search_path=pg_catalog,public as $$
with life as materialized(select state_json->'controls' c from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
cases as materialized(select c from public.houseos_shared_documents h,jsonb_array_elements(coalesce(h.state_json->'guestCases','[]'::jsonb))c where h.scope='house'),
events as materialized(select e from public.houseos_shared_documents t,jsonb_array_elements(coalesce(t.state_json->'calendarEvents','[]'::jsonb))e where t.scope='tools'),
b as materialized(select r.*,coalesce((select c->r.id::text from life),'{}'::jsonb) control from public.houseos_requirements r
 where r.property_id=p_property and r.status not in('VERIFIED','CANCELLED','SUPERSEDED')
 and coalesce((select c->r.id::text->>'statusOverride' from life),r.status) not in('VERIFIED','CANCELLED','SUPERSEDED')),
matched as materialized(
 select e.* from b join public.houseos_operational_events e on e.requirement_id=b.id where e.property_id=p_property
 union select e.* from b join public.houseos_operational_events e on e.entity_type='GUEST_CASE' and e.entity_id=b.guest_case_id where e.property_id=p_property
 union select e.* from public.houseos_operational_events e where e.property_id=p_property and e.source_ref in(select source_ref from b)),
human as materialized(select e.* from matched e where e.actor not like 'SYSTEM%' or e.person_id is not null
 or coalesce(e.payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or e.payload_json->>'actorUserId' is not null)
select b.id,md5(b.requirement_key),md5(to_jsonb(b)::text),
 md5(jsonb_build_object('key',b.requirement_key,'source',b.source,'sourceRef',b.source_ref,'subjectType',b.subject_type,'subjectId',b.subject_id,
  'observation',b.observation,'requiredOutcome',b.required_outcome,'ownerFunction',b.owner_function,'roomId',b.room_id,'caseId',b.guest_case_id,'eventId',b.event_id,'maintenanceId',b.maintenance_id,
  'policy',jsonb_build_object('source',b.policy_json->'source','standardId',b.policy_json->'standardId','standardVersion',b.policy_json->'standardVersion',
   'checklistId',b.policy_json->'checklistId','exceptionSubjects',b.policy_json->'exceptionSubjects','conflictSubjects',b.policy_json->'conflictSubjects','unknownPopulation',b.policy_json->'unknownPopulation','signalKey',b.policy_json->'signalKey'))::text),
 md5(jsonb_build_object('status',b.status,'assignedPersonId',b.assigned_person_id,'evidence',b.evidence_ids,'verification',b.verification_json,
  'related',b.related_requirement_ids,'caseVersion',b.policy_json->'guestCaseVersion','workEpoch',b.policy_json->'guestCaseWorkEpoch',
  'cleaningObstructions',(select coalesce(jsonb_agg(jsonb_build_object('id',c->>'id','status',c->'status','blockedUnitIds',c->'blockedUnitIds','work',c->'cleaningObstruction') order by c->>'id'),'[]'::jsonb) from cases where c->'cleaningObstruction'->>'requirementId'=b.id::text),
  'control',b.control-'updatedAt'-'commissioningHistory')::text),
 (select md5(coalesce(string_agg(e.id::text,',' order by e.id),'')) from human e where e.requirement_id=b.id or e.entity_type='GUEST_CASE' and e.entity_id=b.guest_case_id or e.source_ref=b.source_ref),
 b.source,b.status,b.priority,
 coalesce(substring(b.source_ref from '^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$'),
  substring(b.source_ref from '^(?:turnover|arrival-ready|departure-reconcile|occupancy-reconcile)-(\d{4}-\d{2}-\d{2})-'),
  substring(b.source_ref from '^(?:future-occupancy|guest-data-completeness|bar-revenue-pace):(\d{4}-\d{2}-\d{2})$'),
  case when b.source_ref like 'FD-AUTO-MOVE-%' or b.source_ref like 'birthday:%' then substring(b.source_ref from '(\d{4}-\d{2}-\d{2})$') end,
  substring(b.subject_id from '^capacity:(\d{4}-\d{2}-\d{2})$'),
  (select c->'noShow'->>'checkIn' from cases where c->>'id'=b.guest_case_id),
  (select e->>'date' from events where e->>'id'=b.event_id)),
 coalesce((select c->'commissioningDisposition'->'requirementIds'?b.id::text from cases where c->>'id'=b.guest_case_id),false),b.updated_at from b;
$$;
revoke all on function public.houseos_commissioning_baseline_rows(text) from public,anon,authenticated,service_role;

-- Private service reader: only consistency proofs and IDs leave the database.
-- An unavailable PMS never restores the unchanged pre-baseline population.
create function public.houseos_current_commissioning_baseline(p_property text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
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
 where v->>'sourceHash'=r.source_hash and v->>'humanHash'=r.human_hash and v->>'auditHash'=r.audit_hash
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
end;$$;
revoke all on function public.houseos_current_commissioning_baseline(text) from public,anon,authenticated;
grant execute on function public.houseos_current_commissioning_baseline(text) to service_role;

create or replace function public.houseos_commissioning_reset_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with rows as materialized(select * from public.houseos_commissioning_baseline_rows(p_property)),
h as(select state_json->>'operatingDate' as day from public.houseos_shared_documents where scope='house'),
mode as(select revision,state_json from public.houseos_shared_documents where scope='operating-mode'),
life as(select revision from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
cutoff as(select revision,state_json from public.houseos_shared_documents where scope='commissioning-reset-v1:'||p_property),
g as(select count(*) n,count(*)filter(where already_history) already,
 coalesce(jsonb_object_agg(key_hash,jsonb_build_object('id',id,'sourceHash',source_hash,'humanHash',human_hash,'auditHash',audit_hash,'serviceDate',service_day,'source',source)),'{}'::jsonb) entries,
 md5(coalesce(string_agg(id::text||row_hash||source_hash||human_hash||audit_hash,',' order by id),'')) rows_hash from rows)
select jsonb_build_object('schemaVersion',1,'operation','BASELINE_RETIREMENT','cutoffDay',(select day from h),'candidates',n,'eligible',n,'alreadyHistoryCovered',already,
 'entries',entries,'ids',coalesce((select jsonb_agg(id order by id) from rows),'[]'::jsonb),
 'bySource',coalesce((select jsonb_object_agg(source,c) from(select source,count(*) c from rows group by source)x),'{}'::jsonb),
 'byStatus',coalesce((select jsonb_object_agg(status,c) from(select status,count(*) c from rows group by status)x),'{}'::jsonb),'exclusions','{}'::jsonb,
 'complete',n<=10000 and not exists(select 1 from public.houseos_shared_documents where scope='requirement-lifecycle-v1' and jsonb_typeof(state_json->'controls') is distinct from 'object')
  and (select day from h)=to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD')
  and p_property='8335835769864192' and (select state_json->>'mode'='DEVELOPMENT' and state_json->>'propertyId'=p_property and nullif(state_json->>'goLiveAt','') is null
   and not exists(select 1 from jsonb_array_elements(coalesce(state_json->'history','[]'::jsonb))e where e->>'to'='LIVE') from mode),
 'token',md5(jsonb_build_object('rows',rows_hash,'day',(select day from h),'mode',(select revision from mode),'life',coalesce((select revision from life),0),'cutoff',coalesce((select revision from cutoff),0))::text)) from g;
$$;

create or replace function public.houseos_preview_commissioning_reset(p_actor uuid,p_property text,p_receipt uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare s jsonb;receipt jsonb;
begin
 perform public.houseos_commissioning_owner(p_actor,p_property);
 if p_receipt is not null then
  select payload_json-'baselineEntries'-'baselineDocumentHash' into receipt from public.houseos_operational_events where id=p_receipt and property_id=p_property and event_type='COMMISSIONING_RESET';
  return jsonb_build_object('receipt',receipt);
 end if;
 select payload_json-'baselineEntries'-'baselineDocumentHash' into receipt from public.houseos_operational_events where property_id=p_property and event_type='COMMISSIONING_RESET' order by occurred_at desc,id desc limit 1;
 s:=public.houseos_commissioning_reset_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) then return jsonb_build_object('available',false,'complete',false,'lastReceipt',receipt,'reason','Complete Owner DEVELOPMENT baseline scope is unavailable.');end if;
 return (s-'entries')||jsonb_build_object('available',true,'lastReceipt',receipt,'observedAt',clock_timestamp(),'token','baseline:'||md5((s->>'token')||p_actor::text));
end;$$;

create or replace function public.houseos_reset_commissioning_backlog(p_actor uuid,p_property text,p_request uuid,p_token text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='2s' as $$
declare actor text;m jsonb;s jsonb;receipt jsonb;scope_name text;previous jsonb;next_state jsonb;rev bigint;stamp timestamptz;
begin
 actor:=public.houseos_commissioning_owner(p_actor,p_property);
 if p_request is null or p_token is null or p_token!~'^baseline:[0-9a-f]{32}$' or length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'Reviewed full-baseline preview, request and reason required';end if;
 -- Requirements and audit admission precede shared-row locks. No other source
 -- document is locked or changed; genuine concurrent work causes conflict.
 lock table public.houseos_requirements in share row exclusive mode;
 lock table public.houseos_operational_events in share row exclusive mode;
 scope_name:='commissioning-reset-v1:'||p_property;
 perform pg_advisory_xact_lock(hashtextextended(scope_name,0));
 select state_json,revision into previous,rev from public.houseos_shared_documents where scope=scope_name for update;
 select payload_json-'baselineEntries'-'baselineDocumentHash' into receipt from public.houseos_operational_events where id=p_request;
 if receipt is not null then
  if not exists(select 1 from public.houseos_operational_events where id=p_request and property_id=p_property and event_type='COMMISSIONING_RESET')
   or receipt->>'operation' is distinct from 'BASELINE_RETIREMENT' or receipt->>'actorUserId' is distinct from p_actor::text or receipt->>'propertyId' is distinct from p_property
   or receipt->>'previewToken' is distinct from p_token or receipt->>'reason' is distinct from btrim(p_reason) then raise exception 'Request ID belongs to another operation' using errcode='42501';end if;
  return receipt||jsonb_build_object('replayed',true);
 end if;
 perform 1 from public.houseos_users where id=p_actor and active and role='Owner' for share;
 if not found then raise exception 'Active Owner required' using errcode='42501';end if;
 select state_json into m from public.houseos_shared_documents where scope='operating-mode' for share;
 if m->>'mode' is distinct from 'DEVELOPMENT' or m->>'propertyId' is distinct from p_property or nullif(m->>'goLiveAt','') is not null
  or exists(select 1 from jsonb_array_elements(coalesce(m->'history','[]'::jsonb))e where e->>'to'='LIVE') then raise exception 'Disabled after go-live or outside DEVELOPMENT' using errcode='42501';end if;
 perform 1 from public.houseos_shared_documents where scope='requirement-lifecycle-v1' for share;
 s:=public.houseos_commissioning_reset_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) or 'baseline:'||md5((s->>'token')||p_actor::text) is distinct from p_token then
  return jsonb_build_object('conflict',true,'error','Baseline population or work changed. Review the complete scope again.');end if;
 stamp:=clock_timestamp();
 receipt:=jsonb_build_object('schemaVersion',1,'operation','BASELINE_RETIREMENT','requestId',p_request,'propertyId',p_property,'actorUserId',p_actor,'actor',actor,
  'recordedAt',stamp,'cutoffAt',stamp,'cutoffDay',s->>'cutoffDay','reason',btrim(p_reason),'removed',0,'retired',s->'eligible','candidates',s->'candidates',
  'alreadyHistoryCovered',s->'alreadyHistoryCovered','bySource',s->'bySource','byStatus',s->'byStatus','exclusions','{}'::jsonb,'previewToken',p_token);
 next_state:=coalesce(previous,'{}'::jsonb)||jsonb_build_object('schemaVersion',1,'propertyId',p_property,'cutoffDay',s->>'cutoffDay','cutoffAt',stamp,'lastReceipt',receipt,
  'baseline',jsonb_build_object('schemaVersion',1,'requestId',p_request,'recordedAt',stamp,'cutoffDay',s->>'cutoffDay',
   'entries',coalesce(previous->'baseline'->'entries','{}'::jsonb)||(s->'entries')));
 if (select count(*) from jsonb_object_keys(next_state->'baseline'->'entries'))>10000 then raise exception 'Complete baseline exceeds reviewed bound';end if;
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'COMMISSIONING_RESET','HOUSE_OS',scope_name,'COMMISSIONING',p_request::text,actor,p_request::text,
  receipt||jsonb_build_object('baselineEntries',s->'entries','baselineDocumentHash',md5(next_state::text)));
 insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by) values(scope_name,coalesce(rev,0)+1,next_state,stamp,actor)
 on conflict on constraint houseos_shared_documents_pkey do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 return receipt;
end;$$;

create function public.houseos_preserve_commissioning_baseline()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare prior jsonb;incoming jsonb;request_id uuid;
begin
 if tg_op='UPDATE' and old.scope='commissioning-reset-v1:8335835769864192' and new.scope is distinct from old.scope and old.state_json->'baseline' is not null then
  raise exception 'Baseline scope must be retained' using errcode='40001';end if;
 if (case when tg_op='DELETE' then old.scope else new.scope end)<>'commissioning-reset-v1:8335835769864192' then
  if tg_op='DELETE' then return old;else return new;end if;
 end if;
 if tg_op='INSERT' then select state_json into prior from public.houseos_shared_documents where scope=new.scope for update;else prior:=old.state_json;end if;
 if tg_op='DELETE' then if prior->'baseline' is not null then raise exception 'Baseline and receipts must be retained' using errcode='40001';end if;return old;end if;
 incoming:=new.state_json;
 if prior->'baseline' is null and incoming->'baseline' is null or prior=incoming then return new;end if;
 if not coalesce(incoming->'baseline'->>'requestId'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) then raise exception 'Baseline is server-owned; re-read canonical state' using errcode='40001';end if;
 request_id:=(incoming->'baseline'->>'requestId')::uuid;
 if not exists(select 1 from public.houseos_operational_events e where e.id=request_id and e.property_id='8335835769864192'
  and e.event_type='COMMISSIONING_RESET' and e.payload_json->>'operation'='BASELINE_RETIREMENT'
  and e.payload_json->>'baselineDocumentHash'=md5(incoming::text)
  and e.xmin::text=mod(pg_current_xact_id()::text::numeric,4294967296)::text) then
  raise exception 'Baseline change requires its exact atomic Owner receipt' using errcode='42501';end if;
 return new;
end;$$;
revoke all on function public.houseos_preserve_commissioning_baseline() from public,anon,authenticated,service_role;
create trigger houseos_commissioning_baseline_preservation before insert or update or delete on public.houseos_shared_documents
 for each row execute function public.houseos_preserve_commissioning_baseline();
notify pgrst,'reload schema';
commit;
