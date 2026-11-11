-- PROPOSED CONTRACT ONLY. No Production execution is authorized by this file.
-- Deletes only eligible, obsolete generated daily stayover Requirements. Sources,
-- real work, immutable events, House/archive JSON and all other domains are retained.
begin;

create function public.houseos_commissioning_reset_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with h as materialized (
 select revision,state_json->>'operatingDate' as day,state_json->'rooms' as rooms,
        state_json->'tasks' as tasks,state_json->'developmentTaskArchive' as archive
 from public.houseos_shared_documents where scope='house'
), lifecycle as materialized (
 select revision,coalesce(state_json->'controls','{}'::jsonb) as controls,jsonb_typeof(state_json->'controls')='object' as valid
 from public.houseos_shared_documents where scope='requirement-lifecycle-v1'
), mode as (select revision,state_json from public.houseos_shared_documents where scope='operating-mode'),
cutoff as (select revision,state_json from public.houseos_shared_documents where scope='commissioning-reset-v1:'||p_property),
base as materialized (
 select r.* from public.houseos_requirements r,h
 where r.property_id=p_property and r.source='CLOUDBEDS' and r.source_ref like 'stayover:%'
 and r.status not in ('VERIFIED','CANCELLED','SUPERSEDED')
 and substring(r.source_ref from '^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$')<h.day
 order by r.id limit 10001
), incoming as materialized (
 -- Extract once, not a correlated cross-join for every candidate.
 select distinct lower(ref) as ref from public.houseos_requirements q cross join lateral
 jsonb_array_elements_text(case when jsonb_typeof(q.related_requirement_ids)='array' then q.related_requirement_ids else '[]'::jsonb end) refs(ref)
 where q.property_id=p_property and q.related_requirement_ids<>'[]'::jsonb
), task_refs as materialized (
 select distinct lower(coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):'))) as id from h,lateral jsonb_array_elements(coalesce(h.tasks,'[]'::jsonb)) t
 union
 select distinct lower(coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):'))) from h,lateral jsonb_array_elements(coalesce(h.archive,'[]'::jsonb)) with ordinality days(d,n),
 lateral jsonb_array_elements(coalesce(d->'tasks','[]'::jsonb)) t where n<=120
), audit as materialized (
 select e.requirement_id,
 bool_or(e.event_type='REQUIREMENT_CREATED' and e.actor='SYSTEM · Requirement engine') as generated,
 bool_or(e.actor not like 'SYSTEM%' or e.person_id is not null or coalesce(e.payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb
   or e.payload_json->>'actorUserId' is not null or e.event_type not in ('REQUIREMENT_CREATED','REQUIREMENT_UPDATED','REQUIREMENT_ASSIGNED','REQUIREMENT_STATUS_CHANGED')
   or e.payload_json->>'status' in ('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED')
   or e.payload_json->>'previousStatus' in ('IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','VERIFIED','REJECTED')) as protected
 from public.houseos_operational_events e join base b on b.id=e.requirement_id
 where e.property_id=p_property group by e.requirement_id
), classified as materialized (
 select b.id,md5(to_jsonb(b)::text) as version,
 case
 when not coalesce(a.generated,false) then 'ORIGIN_UNPROVEN'
 when b.policy_json->>'source' is distinct from 'PUBLISHED_STANDARD' or b.policy_json->>'standardId' is distinct from 'std-stayover-clean' then 'OTHER_POLICY'
 when b.status<>'OPEN' or b.assigned_person_id is not null then 'STARTED_OR_ASSIGNED'
 when coalesce(b.evidence_ids,'[]'::jsonb)<>'[]'::jsonb or b.verification_json is not null then 'EVIDENCE_OR_VERIFICATION'
 when b.guest_case_id is not null or b.event_id is not null or b.maintenance_id is not null or coalesce(b.related_requirement_ids,'[]'::jsonb)<>'[]'::jsonb then 'LINKED_CONSEQUENCE'
 when i.ref is not null then 'INCOMING_REFERENCE'
 when t.id is not null then 'SAVED_TASK_REFERENCE'
 when coalesce((select controls from lifecycle),'{}'::jsonb)?b.id::text then 'LIFECYCLE_CONTROL'
 when h.rooms->>b.room_id in ('BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK') then 'ROOM_SAFETY'
 when coalesce(a.protected,false) then 'AUDITED_WORK_OR_HUMAN_ACTION'
 when b.policy_json->'creationIssue' is not null and b.policy_json->'creationIssue'<>'null'::jsonb
   or b.policy_json->'deadlineIssue' is not null and b.policy_json->'deadlineIssue'<>'null'::jsonb then 'UNRESOLVED_CHRONOLOGY'
 else 'ELIGIBLE' end as disposition
 from base b cross join h left join audit a on a.requirement_id=b.id
 left join incoming i on lower(i.ref)=b.id::text left join task_refs t on lower(t.id)=b.id::text
), summary as (
 select count(*) as candidates,count(*) filter(where disposition='ELIGIBLE') as eligible,
 coalesce(jsonb_agg(id::text order by id) filter(where disposition='ELIGIBLE'),'[]'::jsonb) as ids,
 md5(coalesce(string_agg(id::text||':'||version||':'||disposition,',' order by id),'')) as rows_hash from classified
), exclusions as (select disposition,count(*) as count from classified where disposition<>'ELIGIBLE' group by disposition),
snapshot as (
 select jsonb_build_object('propertyId',p_property,'houseRevision',(select revision from h),'modeRevision',(select revision from mode),
 'lifecycleRevision',coalesce((select revision from lifecycle),0),'cutoffRevision',coalesce((select revision from cutoff),0),
 'cutoffDay',(select day from h),'rowsHash',rows_hash) as fingerprint,summary.* from summary
)
select jsonb_build_object('schemaVersion',1,'cutoffDay',(select day from h),'candidates',candidates,'eligible',eligible,
 'exclusions',coalesce((select jsonb_object_agg(disposition,count) from exclusions),'{}'::jsonb),
 'token',md5(fingerprint::text),'ids',ids,'houseRevision',(select revision from h),
 'complete',candidates<=10000 and (select day from h)~'^\d{4}-\d{2}-\d{2}$'
   and pg_input_is_valid((select day from h),'date')
   and (select day from h)<=to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD')
   and (select jsonb_typeof(tasks)='array' and jsonb_typeof(archive)='array' and jsonb_typeof(rooms)='object' from h)
   and (not exists(select 1 from lifecycle) or coalesce((select valid from lifecycle),false))
   and not exists(select 1 from public.houseos_requirements q where q.property_id=p_property and jsonb_typeof(q.related_requirement_ids) is distinct from 'array')
   and not exists(select 1 from incoming where ref!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
   and (not exists(select 1 from cutoff) or (select state_json->>'schemaVersion'='1' and state_json->>'propertyId'=p_property and pg_input_is_valid(state_json->>'cutoffDay','date') and state_json->>'cutoffDay'<=(select day from h) from cutoff))
   and coalesce((select jsonb_array_length(archive) from h),0)<=120,
 'previousCutoffDay',(select state_json->>'cutoffDay' from cutoff)) from snapshot;
$$;

create function public.houseos_commissioning_owner(p_actor uuid,p_property text)
returns text language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare name text;
begin
 if p_property<>'8335835769864192' then raise exception 'Owner property access required' using errcode='42501'; end if;
 select display_name into name from public.houseos_users where id=p_actor and active and role='Owner';
 if name is null then raise exception 'Active Owner required' using errcode='42501'; end if;
 return name;
end;$$;

create function public.houseos_preview_commissioning_reset(p_actor uuid,p_property text,p_receipt uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m jsonb;s jsonb;receipt jsonb;available boolean;
begin
 perform public.houseos_commissioning_owner(p_actor,p_property);
 select state_json into m from public.houseos_shared_documents where scope='operating-mode';
 available:=coalesce(m->>'mode'='DEVELOPMENT',false) and m->>'propertyId'=p_property and not exists(select 1 from jsonb_array_elements(coalesce(m->'history','[]'::jsonb)) e where e->>'to'='LIVE') and nullif(m->>'goLiveAt','') is null;
 if p_receipt is not null then
  select payload_json into receipt from public.houseos_operational_events where id=p_receipt and property_id=p_property and event_type='COMMISSIONING_RESET';
  return jsonb_build_object('available',available,'receipt',receipt);
 end if;
 select e.payload_json into receipt from public.houseos_operational_events e
 where e.property_id=p_property and e.event_type='COMMISSIONING_RESET' order by e.occurred_at desc,e.id desc limit 1;
 if not available then return jsonb_build_object('available',false,'lastReceipt',receipt,'reason','Reset is available only during DEVELOPMENT before go-live.');end if;
 s:=public.houseos_commissioning_reset_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) then raise exception 'Complete reset scope could not be established';end if;
 return (s-'ids')||jsonb_build_object('available',true,'lastReceipt',receipt,'observedAt',clock_timestamp(),'token',md5((s->>'token')||p_actor::text));
end;$$;

create function public.houseos_reset_commissioning_backlog(p_actor uuid,p_property text,p_request uuid,p_token text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='2s' as $$
declare name text;m jsonb;s jsonb;receipt jsonb;reset_scope text;scope_name text;revision bigint;stamp timestamptz:=clock_timestamp();removed integer;
begin
 name:=public.houseos_commissioning_owner(p_actor,p_property);
 if p_request is null or p_token is null or length(p_token)<>32 or length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'A reviewed preview, request ID and reason are required';end if;
 reset_scope:='commissioning-reset-v1:'||p_property;
 -- Same sorted admission order as the established shared-document contract.
 for scope_name in select x from unnest(array[reset_scope,'house','operating-mode','requirement-lifecycle-v1']) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended(scope_name,0));
  perform 1 from public.houseos_shared_documents where public.houseos_shared_documents.scope=scope_name for update;
 end loop;
 -- Serializes retries; an acknowledged operation remains findable after another reset or go-live.
 select payload_json into receipt from public.houseos_operational_events where id=p_request;
 if receipt is not null then
  if not exists(select 1 from public.houseos_operational_events where id=p_request and event_type='COMMISSIONING_RESET' and property_id=p_property) or receipt->>'actorUserId' is distinct from p_actor::text or receipt->>'propertyId' is distinct from p_property or receipt->>'previewToken' is distinct from p_token or receipt->>'reason' is distinct from btrim(p_reason) then raise exception 'Request ID belongs to a different reset' using errcode='42501';end if;
  return receipt||jsonb_build_object('replayed',true);
 end if;
 perform 1 from public.houseos_users where id=p_actor and active and role='Owner' for share;
 if not found then raise exception 'Active Owner required' using errcode='42501';end if;
 select state_json into m from public.houseos_shared_documents where public.houseos_shared_documents.scope='operating-mode';
 if m->>'mode' is distinct from 'DEVELOPMENT' or m->>'propertyId' is distinct from p_property or exists(select 1 from jsonb_array_elements(coalesce(m->'history','[]'::jsonb)) e where e->>'to'='LIVE') or nullif(m->>'goLiveAt','') is not null then raise exception 'Reset is disabled outside pre-go-live DEVELOPMENT' using errcode='42501';end if;
 -- Ordinary producers write Requirements independently of shared documents. Lock
 -- their table briefly so eligibility, incoming references and deletion are atomic.
 lock table public.houseos_requirements in share row exclusive mode;
 lock table public.houseos_operational_events in share row exclusive mode;
 s:=public.houseos_commissioning_reset_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) then raise exception 'Complete reset scope could not be established';end if;
 if md5((s->>'token')||p_actor::text)<>p_token then return jsonb_build_object('conflict',true,'error','Sources or account changed. Review a fresh preview.');end if;
 if s->>'previousCutoffDay' is not null and s->>'previousCutoffDay'>s->>'cutoffDay' then raise exception 'Commissioning cutoff cannot move backwards';end if;
 delete from public.houseos_requirements where id::text in(select jsonb_array_elements_text(s->'ids'));
 get diagnostics removed=row_count;
 if removed<>(s->>'eligible')::integer then raise exception 'Reset count changed; no reset committed';end if;
 receipt:=jsonb_build_object('schemaVersion',1,'requestId',p_request,'propertyId',p_property,'actorUserId',p_actor,'actor',name,
  'recordedAt',stamp,'reason',btrim(p_reason),'cutoffDay',s->>'cutoffDay','cutoffAt',stamp,'removed',removed,
  'candidates',s->'candidates','exclusions',s->'exclusions','previewToken',p_token);
 select d.revision into revision from public.houseos_shared_documents d where d.scope=reset_scope;
 insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by)
 values(reset_scope,coalesce(revision,0)+1,jsonb_build_object('schemaVersion',1,'propertyId',p_property,'cutoffDay',s->>'cutoffDay','cutoffAt',stamp,'lastReceipt',receipt),stamp,name)
 on conflict on constraint houseos_shared_documents_pkey do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'COMMISSIONING_RESET','HOUSE_OS',reset_scope,'COMMISSIONING',p_request::text,name,p_request::text,receipt);
 return receipt;
end;$$;

create function public.houseos_guard_commissioning_history()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare saved jsonb;cutoff text;day text;
begin
 if new.source='CLOUDBEDS' and new.policy_json->>'source'='PUBLISHED_STANDARD' and new.policy_json->>'standardId'='std-stayover-clean' then
  select state_json into saved from public.houseos_shared_documents where scope='commissioning-reset-v1:'||new.property_id;
  if found and not coalesce(saved->>'schemaVersion'='1' and saved->>'propertyId'=new.property_id and saved->>'cutoffDay'~'^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(saved->>'cutoffDay','date'),false) then
   raise exception 'Commissioning cutoff is unavailable. Re-read current sources.' using errcode='40001';
  end if;
  cutoff:=saved->>'cutoffDay';
  day:=substring(new.source_ref from '^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$');
  if day<cutoff and not exists(select 1 from public.houseos_requirements where requirement_key=new.requirement_key) then
   raise exception 'Commissioning cutoff excludes this historical generated service. Re-read current sources.' using errcode='40001';
  end if;
 end if;
 return new;
end;$$;
create trigger houseos_commissioning_history_guard before insert on public.houseos_requirements for each row execute function public.houseos_guard_commissioning_history();

revoke all on function public.houseos_commissioning_reset_snapshot(text),public.houseos_commissioning_owner(uuid,text),public.houseos_preview_commissioning_reset(uuid,text,uuid),public.houseos_reset_commissioning_backlog(uuid,text,uuid,text,text),public.houseos_guard_commissioning_history() from public,anon,authenticated;
grant execute on function public.houseos_preview_commissioning_reset(uuid,text,uuid),public.houseos_reset_commissioning_backlog(uuid,text,uuid,text,text) to service_role;
commit;
