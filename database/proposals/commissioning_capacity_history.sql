-- SOURCE FRAGMENT ONLY. Install the combined commissioning_history.sql proposal once.
-- No independently exposed capacity action. Canonical records remain retained.
begin;
create function public.houseos_commissioning_capacity_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with house_raw as materialized(select revision,state_json from public.houseos_shared_documents where scope='house'),
h as materialized(select revision,jsonb_build_object('operatingDate',state_json->'operatingDate') as state_json from house_raw),
house_work as materialized(select state_json->'tasks' as tasks,state_json->'developmentTaskArchive' as archive from house_raw),
l as materialized(select revision,state_json from public.houseos_shared_documents where scope='capacity-control-ledger-v1'),
lc as materialized(select revision,state_json from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
m as(select revision from public.houseos_shared_documents where scope='operating-mode'),
records as materialized(select c from l,jsonb_array_elements(case when jsonb_typeof(state_json->'records')='array' then state_json->'records' else '[]'::jsonb end) c),
b as materialized(select r.* from public.houseos_requirements r where r.property_id=p_property and r.source='CLOUDBEDS' and r.policy_json->>'standardId'='std-capacity-exception' and r.status not in('VERIFIED','CANCELLED','SUPERSEDED') order by r.id limit 501),
incoming as materialized(select distinct lower(ref) as ref from public.houseos_requirements r,jsonb_array_elements_text(case when jsonb_typeof(r.related_requirement_ids)='array' then r.related_requirement_ids else '[]'::jsonb end) refs(ref) where r.property_id=p_property and r.related_requirement_ids<>'[]'::jsonb),
tasks as materialized(select distinct coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):')) as id from house_work,jsonb_array_elements(coalesce(tasks,'[]'::jsonb)) t
 union select distinct coalesce(t->>'requirementId',case when t->>'source'='REQUIREMENT' then t->>'sourceRef' end,substring(t->>'id' from '^requirement:([0-9a-f-]{36}):')) from house_work,jsonb_array_elements(coalesce(archive,'[]'::jsonb)) d,jsonb_array_elements(coalesce(d->'tasks','[]'::jsonb)) t),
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
 and (select jsonb_typeof(tasks)='array' and jsonb_typeof(archive)='array' and jsonb_array_length(archive)<=120 from house_work)
 and (select coalesce(pg_input_is_valid(state_json->>'operatingDate','date'),false) and state_json->>'operatingDate'<=to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') from h)
 and not exists(select 1 from public.houseos_requirements where property_id=p_property and jsonb_typeof(related_requirement_ids) is distinct from 'array')
 and not exists(select 1 from incoming where ref!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) from summary;
$$;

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

revoke all on function public.houseos_commissioning_capacity_snapshot(text),public.houseos_guard_capacity_commissioning_history() from public,anon,authenticated,service_role;
commit;
