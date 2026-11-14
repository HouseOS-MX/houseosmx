-- DRAFT / NOT INSTALLED. Fixed-scope single-pass saved Overview projection.
-- No provider calls, writes, rollover, cache, table/RLS changes or other function replacement.
-- Install before the matching application; old readers remain valid for rollback.
begin;
do $guard$begin
 if to_regprocedure('public.houseos_get_overview_document(text)') is not null then
  raise exception 'Overview projection already exists; inspect before installation';end if;
 if to_regclass('public.houseos_shared_documents') is null then raise exception 'Canonical storage missing';end if;
end$guard$;
create function public.houseos_get_overview_document(p_scope text)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $projection$
declare result jsonb;
begin
 if p_scope is null or p_scope not in('house','tools') then raise exception 'Overview scope required' using errcode='42501';end if;
 if p_scope='house' then
  select jsonb_build_object('scope',d.scope,'revision',d.revision,'state',to_jsonb(x),'updatedAt',d.updated_at,'updatedBy',d.updated_by)
  into result from public.houseos_shared_documents d
  cross join lateral jsonb_to_record(case when jsonb_typeof(d.state_json)='object' then d.state_json else '{}'::jsonb end)
  as x("operatingDate" jsonb,"rooms" jsonb,"roomControls" jsonb,"guestCases" jsonb,"tasks" jsonb,"exceptions" jsonb,"eventPreflight" jsonb) where d.scope='house';
 else
  select jsonb_build_object('scope',d.scope,'revision',d.revision,'state',to_jsonb(x),'updatedAt',d.updated_at,'updatedBy',d.updated_by)
  into result from public.houseos_shared_documents d
  cross join lateral jsonb_to_record(case when jsonb_typeof(d.state_json)='object' then d.state_json else '{}'::jsonb end)
  as x("calendarEvents" jsonb,"scheduleAssignments" jsonb,"people" jsonb,"scheduleStatus" jsonb,"maintenanceTickets" jsonb,"standards" jsonb,"schedulePublications" jsonb,"scheduleResponsibilityDefinitions" jsonb,"scheduleTemplateWeeks" jsonb) where d.scope='tools';
 end if;
 return result;
end;$projection$;
revoke all on function public.houseos_get_overview_document(text) from public,anon,authenticated;
grant execute on function public.houseos_get_overview_document(text) to service_role;
notify pgrst,'reload schema';
commit;
