-- Only after the application is rolled back and no candidate readers remain.
-- Remove only this exact added projection; preserve all tables, indexes and other functions.
begin;
do $guard$begin
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.houseos_get_overview_document(text)')
  and md5(prosrc)='41abc6ce64b2671a526a37d11a75a114' and not prosecdef and provolatile='s'
  and proconfig=array['search_path=pg_catalog, public']
  and proacl::text='{postgres=X/postgres,service_role=X/postgres}') then
  raise exception 'Reviewed projection differs; inspect before rollback';end if;
end$guard$;
drop function public.houseos_get_overview_document(text);
notify pgrst,'reload schema';
commit;
