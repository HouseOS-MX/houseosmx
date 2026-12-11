-- Additive, read-only, service-role lookups. No staff, guest or history writes.
begin;
create function public.houseos_front_desk_document_v1()
returns jsonb language sql stable security invoker set search_path=pg_catalog,public as $desk$
 select jsonb_build_object('scope',scope,'revision',revision,'updatedAt',updated_at,'updatedBy',updated_by,
    'state',(state_json - array['developmentTaskArchive','auditTrail','cleaningObstructions']::text[]) ||
      jsonb_build_object('auditTrail',coalesce((
        select jsonb_agg(entry - array['before','after']::text[] order by pos)
        from jsonb_array_elements(state_json->'auditTrail') with ordinality a(entry,pos)
      ),'[]'::jsonb)))
 from public.houseos_shared_documents where scope='house'
$desk$;
revoke all on function public.houseos_front_desk_document_v1() from public,anon,authenticated;
grant execute on function public.houseos_front_desk_document_v1() to service_role;

-- A candidate is NOT a retirement. The application still checks the confirmed
-- service window, blocks, controls, tasks and linked work before omitting it.
create function public.houseos_dashboard_requirements_v1(p_day date,p_operational boolean)
returns jsonb language sql stable security invoker set search_path=pg_catalog,public as $dashboard$
 with active as (
   select r, coalesce((
     source='CLOUDBEDS' and status='OPEN' and source_ref ~ '^stayover:[^:]+:[^:]+:[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     and right(source_ref,10)<to_char(p_day,'YYYY-MM-DD')
     and policy_json->>'source'='PUBLISHED_STANDARD' and policy_json->>'standardId'='std-stayover-clean'
     and policy_json->>'creationIssue' is null and assigned_person_id is null
     and evidence_ids='[]'::jsonb and verification_json is null and satisfied_at is null
     and event_id is null and maintenance_id is null and guest_case_id is null and related_requirement_ids='[]'::jsonb
   ),false) as candidate
   from public.houseos_requirements r
   where property_id='8335835769864192' and status not in ('VERIFIED','CANCELLED','SUPERSEDED')
     and (p_operational is false or source in ('CLOUDBEDS','HOUSEKEEPING','MAINTENANCE','EVENT','GUEST'))
 )
 select jsonb_build_object('version',1,'day',p_day,'operational',p_operational,'total',count(*),
    'rows',coalesce(jsonb_agg(r order by (r).id) filter(where not candidate),'[]'::jsonb),
    'routine',coalesce(jsonb_agg(jsonb_build_array((r).id,(r).source_ref,(r).room_id,(r).updated_at)) filter(where candidate),'[]'::jsonb))
 from active
$dashboard$;
revoke all on function public.houseos_dashboard_requirements_v1(date,boolean) from public,anon,authenticated;
grant execute on function public.houseos_dashboard_requirements_v1(date,boolean) to service_role;
commit;
