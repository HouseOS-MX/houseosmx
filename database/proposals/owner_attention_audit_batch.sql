-- Forward/recovery only for the exact reviewed installed Owner snapshot.
-- No table, ACL, trigger, eligibility, source clock or operational data changes.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $$begin
 if not exists(select 1 from pg_proc where oid='public.houseos_owner_attention_snapshot(text,jsonb)'::regprocedure
  and md5(prosrc)='e5212c78b58a4de0aa1c5b9738e49aab' and pg_get_userbyid(proowner)='postgres' and prosecdef and provolatile='v'
  and proconfig=array['search_path=pg_catalog, public'] and proacl::text='{postgres=X/postgres}') then
  raise exception 'Installed Owner snapshot differs; inspect before replacement';
 end if;
end$$;
create or replace function public.houseos_owner_attention_snapshot(p_property text,p_versions jsonb)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,public as $$
declare result jsonb;observed_at timestamptz:=clock_timestamp();
begin
 if p_property<>'8335835769864192' then raise exception 'Property access required' using errcode='42501';end if;
 perform public.houseos_owner_attention_digest(p_versions);
 with h as materialized(select revision,state_json->>'operatingDate' as day,state_json->'rooms' rooms,state_json->'roomControls' room_controls,state_json->'tasks' tasks,
  state_json->'guestCases' cases from public.houseos_shared_documents where scope='house'),
 house_archive as materialized(select coalesce(state_json->'developmentTaskArchive','[]'::jsonb) archive from public.houseos_shared_documents where scope='house'),
 p as materialized(select revision,state_json->>'propertyId' property_id,state_json->>'source' source,state_json->>'domain' domain,state_json->>'syncedAt' confirmed,state_json->'data' data from public.houseos_shared_documents where scope='canonical:'||p_property||':pms-today'),
 l as materialized(select revision,state_json->'controls' controls from public.houseos_shared_documents where scope='requirement-lifecycle-v1'),
 t as materialized(select revision,coalesce(state_json->'maintenanceTickets','[]'::jsonb) tickets from public.houseos_shared_documents where scope='tools'),
 history as materialized(select revision,state_json from public.houseos_shared_documents where scope='requirement-attention-history-v1:'||p_property),
 source as materialized(select h.day,p.confirmed,p.data->>'asOf' observed,
  coalesce(h.day=to_char(timezone('America/Mexico_City',observed_at)-interval '7 hours','YYYY-MM-DD')
   and p.property_id=p_property and p.source='CLOUDBEDS_PMS' and p.domain='pms-today' and p.data->>'ok'='true' and p.data->'property'->>'id'=p_property
   and p.data->>'date'=h.day and p.data->'counts'->>'housekeepingAvailable'='true'
   and jsonb_typeof(p.data->'housekeeping')='array' and jsonb_typeof(h.rooms)='object' and jsonb_typeof(h.room_controls)='object' and jsonb_typeof(h.tasks)='array'
   and jsonb_typeof((select archive from house_archive))='array' and jsonb_typeof(h.cases)='array' and jsonb_typeof(l.controls)='object' and jsonb_typeof(t.tickets)='array'
   and not exists(select 1 from house_archive h,jsonb_array_elements(case when jsonb_typeof(h.archive)='array' then h.archive else '[]'::jsonb end)d where jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d->'tasks') is distinct from 'array')
   and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(h.cases)='array' then h.cases else '[]'::jsonb end)c where jsonb_typeof(c) is distinct from 'object' or jsonb_typeof(c->'id') is distinct from 'string')
   and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(t.tickets)='array' then t.tickets else '[]'::jsonb end)m where jsonb_typeof(m) is distinct from 'object' or jsonb_typeof(m->'id') is distinct from 'string')
   and case when pg_input_is_valid(p.confirmed,'timestamptz') and pg_input_is_valid(p.data->>'asOf','timestamptz') then
    (p.data->>'asOf')::timestamptz<=(p.confirmed)::timestamptz and (p.confirmed)::timestamptz<=observed_at
    and observed_at-(p.confirmed)::timestamptz<=interval '5 minutes' and observed_at-(p.data->>'asOf')::timestamptz<=interval '5 minutes' else false end,false) valid
  from h cross join p cross join l cross join t),
 wanted as materialized(select e from jsonb_array_elements(p_versions)e),
 rows as materialized(select w.e,r.*,md5(to_jsonb(r)::text) raw_hash,substring(r.source_ref from '^stayover:[^:]+:([^:]+):\d{4}-\d{2}-\d{2}$') unit_id,
  substring(r.source_ref from '^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$') service_day from wanted w left join public.houseos_requirements r on r.id=(w.e->>'id')::uuid),
 selected_audit as materialized(select a.id,a.actor,a.event_type,a.person_id,a.payload_json,a.requirement_id,a.source_ref
  from public.houseos_operational_events a where a.property_id=p_property
   and (a.requirement_id in(select id from rows) or a.source_ref in(select source_ref from rows))),
 task_references as materialized(
  select x->>'requirementId' requirement_id,x->>'sourceRef' source_ref,x->>'id' id
   from h,jsonb_array_elements(case when jsonb_typeof(h.tasks)='array' then h.tasks else '[]'::jsonb end)x
  union all
  select x->>'requirementId',x->>'sourceRef',x->>'id'
   from house_archive h,jsonb_array_elements(case when jsonb_typeof(h.archive)='array' then h.archive else '[]'::jsonb end)d,
    jsonb_array_elements(case when jsonb_typeof(d->'tasks')='array' then d->'tasks' else '[]'::jsonb end)x),
 task_keys as materialized(select distinct k.key,k.id_only from task_references x
  cross join lateral(values(x.requirement_id,true),(x.source_ref,false),(substring(x.id from '^requirement:([^:]+):'),true))k(key,id_only)
  where k.key in(select id::text from rows union select source_ref from rows)),
 incoming_links as materialized(select q.related_requirement_ids from public.houseos_requirements q
  where q.property_id=p_property and q.related_requirement_ids is not null and q.related_requirement_ids<>'[]'::jsonb),
 facts as materialized(select r.*,l.controls?r.id::text has_control,l.controls->r.id::text control,
  h.rooms->>r.room_id room_state,h.room_controls->r.room_id room_control,h.room_controls?r.room_id has_room_control,
  (select x from jsonb_array_elements(case when jsonb_typeof(p.data->'housekeeping')='array' then p.data->'housekeeping' else '[]'::jsonb end)x where x->>'roomID'=r.unit_id) physical,
  (select coalesce(jsonb_agg(c order by c->>'id'),'[]'::jsonb) from jsonb_array_elements(case when jsonb_typeof(h.cases)='array' then h.cases else '[]'::jsonb end)c where c->>'roomId'=r.room_id or coalesce(c->'blockedUnitIds','[]'::jsonb)?r.unit_id) cases,
  exists(select 1 from task_keys x where x.key=r.id::text or not x.id_only and x.key=r.source_ref) task_link,
  exists(select 1 from incoming_links q where coalesce(q.related_requirement_ids,'[]'::jsonb)?r.id::text) incoming_link,
  (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'actor',a.actor,'type',a.event_type,'person',a.person_id,'payload',a.payload_json) order by a.id),'[]'::jsonb) from selected_audit a
   where a.requirement_id=r.id or a.source_ref=r.source_ref) audit,
  exists(select 1 from jsonb_array_elements(case when jsonb_typeof(t.tickets)='array' then t.tickets else '[]'::jsonb end)m where m->>'status' not in('RESOLVED','CLOSED','COMPLETED','VERIFIED','CANCELLED') and (m->>'roomId'=r.room_id or m->>'requirementId'=r.id::text)) maintenance_link
 from rows r left join h on true left join p on true left join l on true left join t on true),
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
commit;
