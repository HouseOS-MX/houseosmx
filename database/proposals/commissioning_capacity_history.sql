-- PROPOSAL ONLY. Requires separate reviewed Production installation/action.
-- Administrative commissioning history: no Requirement/ledger deletion, no
-- physical, financial, guest-recovery, performed or VERIFIED/READY outcome.
begin;

create function public.houseos_commissioning_capacity_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with h as materialized(select revision,state_json from public.houseos_shared_documents where scope='house'),
l as materialized(select revision,state_json from public.houseos_shared_documents where scope='capacity-control-ledger-v1'),
lc as materialized(select revision,state_json from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
m as(select revision from public.houseos_shared_documents where scope='operating-mode'),
records as materialized(select c from l,jsonb_array_elements(case when jsonb_typeof(state_json->'records')='array' then state_json->'records' else '[]'::jsonb end) c),
b as materialized(select r.* from public.houseos_requirements r where r.property_id=p_property and r.source='CLOUDBEDS' and r.policy_json->>'standardId'='std-capacity-exception' and r.status not in('VERIFIED','CANCELLED','SUPERSEDED') order by r.id limit 501),
incoming as materialized(select distinct lower(ref) as ref from public.houseos_requirements r,jsonb_array_elements_text(case when jsonb_typeof(r.related_requirement_ids)='array' then r.related_requirement_ids else '[]'::jsonb end) refs(ref) where r.property_id=p_property and r.related_requirement_ids<>'[]'::jsonb),
tasks as materialized(select distinct coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):')) as id from h,jsonb_array_elements(coalesce(state_json->'tasks','[]'::jsonb)) t
 union select distinct coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):')) from h,jsonb_array_elements(coalesce(state_json->'developmentTaskArchive','[]'::jsonb)) d,jsonb_array_elements(coalesce(d->'tasks','[]'::jsonb)) t),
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
 and (select jsonb_typeof(state_json->'tasks')='array' and jsonb_typeof(state_json->'developmentTaskArchive')='array' and jsonb_array_length(state_json->'developmentTaskArchive')<=120 and coalesce(pg_input_is_valid(state_json->>'operatingDate','date'),false) and state_json->>'operatingDate'<=to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') from h)
 and not exists(select 1 from public.houseos_requirements where property_id=p_property and jsonb_typeof(related_requirement_ids) is distinct from 'array')
 and not exists(select 1 from incoming where ref!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) from summary;
$$;

create function public.houseos_preview_commissioning_capacity(p_actor uuid,p_property text,p_receipt uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare mode jsonb;s jsonb;receipt jsonb;
begin
 perform public.houseos_commissioning_owner(p_actor,p_property);
 if p_receipt is not null then
  select payload_json into receipt from public.houseos_operational_events where id=p_receipt and property_id=p_property and event_type='COMMISSIONING_CAPACITY_HISTORY';
  return jsonb_build_object('receipt',receipt);
 end if;
 select payload_json into receipt from public.houseos_operational_events where property_id=p_property and event_type='COMMISSIONING_CAPACITY_HISTORY' order by occurred_at desc,id desc limit 1;
 select state_json into mode from public.houseos_shared_documents where scope='operating-mode';
 if mode->>'mode' is distinct from 'DEVELOPMENT' or mode->>'propertyId' is distinct from p_property or nullif(mode->>'goLiveAt','') is not null or exists(select 1 from jsonb_array_elements(coalesce(mode->'history','[]'::jsonb)) x where x->>'to'='LIVE') then return jsonb_build_object('available',false,'reason','Available only during DEVELOPMENT before go-live.','lastReceipt',receipt);end if;
 s:=public.houseos_commissioning_capacity_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) then raise exception 'Complete capacity commissioning scope is unavailable';end if;
 return (s-'entries')||jsonb_build_object('available',true,'token',md5((s->>'token')||p_actor::text),'observedAt',clock_timestamp(),'lastReceipt',receipt);
end;$$;

create function public.houseos_retire_commissioning_capacity(p_actor uuid,p_property text,p_request uuid,p_token text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='2s' as $$
declare name text;mode jsonb;s jsonb;receipt jsonb;scope_name text;doc jsonb;rev bigint;additions jsonb;stamp timestamptz:=clock_timestamp();
begin
 name:=public.houseos_commissioning_owner(p_actor,p_property);
 if p_request is null or p_token is null or p_token!~'^[0-9a-f]{32}$' or length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'Reviewed preview, request ID and reason required';end if;
 for scope_name in select x from unnest(array['house','operating-mode','requirement-lifecycle-v1','capacity-control-ledger-v1']) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended(scope_name,0));
  perform 1 from public.houseos_shared_documents where scope=scope_name for update;
 end loop;
 select payload_json into receipt from public.houseos_operational_events where id=p_request;
 if receipt is not null then
  if not exists(select 1 from public.houseos_operational_events where id=p_request and property_id=p_property and event_type='COMMISSIONING_CAPACITY_HISTORY') or receipt->>'actorUserId' is distinct from p_actor::text or receipt->>'previewToken' is distinct from p_token or receipt->>'reason' is distinct from btrim(p_reason) then raise exception 'Request ID belongs to a different operation' using errcode='42501';end if;
  return receipt||jsonb_build_object('replayed',true);
 end if;
 perform 1 from public.houseos_users where id=p_actor and active and role='Owner' for share;
 if not found then raise exception 'Active Owner required' using errcode='42501';end if;
 select state_json into mode from public.houseos_shared_documents where scope='operating-mode';
 if mode->>'mode' is distinct from 'DEVELOPMENT' or mode->>'propertyId' is distinct from p_property or nullif(mode->>'goLiveAt','') is not null or exists(select 1 from jsonb_array_elements(coalesce(mode->'history','[]'::jsonb)) x where x->>'to'='LIVE') then raise exception 'Disabled outside pre-go-live DEVELOPMENT' using errcode='42501';end if;
 lock table public.houseos_requirements in share row exclusive mode;
 lock table public.houseos_operational_events in share row exclusive mode;
 s:=public.houseos_commissioning_capacity_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) then raise exception 'Complete capacity commissioning scope is unavailable';end if;
 if md5((s->>'token')||p_actor::text) is distinct from p_token then return jsonb_build_object('conflict',true,'error','Sources changed; review a fresh preview.');end if;
 if (s->>'eligible')::integer=0 then raise exception 'No eligible capacity controls';end if;
 select state_json,revision into doc,rev from public.houseos_shared_documents where scope='requirement-lifecycle-v1';
 select jsonb_object_agg(e->>'id',jsonb_build_object('requirementId',e->>'id','dependencyIds','[]'::jsonb,'updatedAt',stamp,'statusOverride','CANCELLED',
 'cancellation',jsonb_build_object('reason','COMMISSIONING HISTORY · '||btrim(p_reason),'evidence','Past source-inactive untouched capacity control; original source and work history retained. No resolution or restored capacity is claimed.','cancelledAt',stamp,'cancelledBy',name),
 'commissioningHistory',jsonb_build_object('kind','COMMISSIONING_HISTORY','propertyId',p_property,'controlId',e->>'controlId','sourceRef',e->>'sourceRef','serviceDate',e->>'serviceDate','cutoffDay',s->>'cutoffDay','requestId',p_request,'recordedAt',stamp))) into additions from jsonb_array_elements(s->'entries') e;
 insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by)
 values('requirement-lifecycle-v1',coalesce(rev,0)+1,coalesce(doc,'{}'::jsonb)||jsonb_build_object('controls',coalesce(doc->'controls','{}'::jsonb)||additions),stamp,name)
 on conflict on constraint houseos_shared_documents_pkey do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 receipt:=jsonb_build_object('schemaVersion',1,'requestId',p_request,'propertyId',p_property,'actorUserId',p_actor,'actor',name,'recordedAt',stamp,'reason',btrim(p_reason),'cutoffDay',s->>'cutoffDay','retired',s->'eligible','candidates',s->'candidates','exclusions',s->'exclusions','previewToken',p_token);
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'COMMISSIONING_CAPACITY_HISTORY','HOUSE_OS','capacity-control-ledger-v1','COMMISSIONING',p_request::text,name,p_request::text,receipt);
 return receipt;
end;$$;
-- Old single-document writers must not replace an administratively retained
-- source record after the action commits. Unchanged replays and new cycles pass.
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
revoke all on function public.houseos_commissioning_capacity_snapshot(text),public.houseos_preview_commissioning_capacity(uuid,text,uuid),public.houseos_retire_commissioning_capacity(uuid,text,uuid,text,text) from public,anon,authenticated;
revoke all on function public.houseos_guard_capacity_commissioning_history() from public,anon,authenticated;
grant execute on function public.houseos_preview_commissioning_capacity(uuid,text,uuid),public.houseos_retire_commissioning_capacity(uuid,text,uuid,text,text) to service_role;
commit;
