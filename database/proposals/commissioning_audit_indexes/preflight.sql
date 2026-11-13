-- Read-only guards. Run separately before either concurrent CREATE; do not concatenate.
-- Revalidate the actual serving deployment separately. No function or grant changes.
-- INSTALLATION PROTOCOL (only after exact Control approval):
-- 1. Use an existing authenticated administrator connection supporting top-level
--    CREATE INDEX CONCURRENTLY. A transaction-wrapped migration is not suitable.
-- 2. Run this guard separately, then source_hash.sql and requirement.sql as TWO
--    separate top-level calls, never concatenated or wrapped in BEGIN/COMMIT.
-- 3. Run verify.sql; require BOTH named definitions and VALID/READY/LIVE true.
--    Verify the three function hashes/ACLs/config remain unchanged, then inspect
--    bounded normal read timings. No provider refresh, test records or app build.
-- 4. If a call times out, inspect these exact index names and build progress;
--    do not blindly retry. An invalid partial build may still add write cost.
-- 5. Rollback is only the TWO separately executed rollback_*.sql statements.
--    Do not drop an existing index, alter a function, reset history or change grants.
-- Concurrent builds permit writes but still consume CPU/I/O and wait for older
-- transactions. If the channel cannot run them outside a transaction, STOP.
do $guard$begin
 if current_setting('server_version_num')::int<100000 then raise exception 'Crash-safe native hash support required';end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.houseos_commissioning_baseline_rows(text)')
  and md5(prosrc)='2c068983e5b004fbea92b6adb8b974df' and pg_get_userbyid(proowner)='postgres'
  and proacl::text='{postgres=X/postgres}' and provolatile='s' and prosecdef and proretset
  and proconfig=array['search_path=pg_catalog, public']) then raise exception 'Reviewed row reader differs';end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.houseos_current_commissioning_baseline(text)')
  and md5(prosrc)='fb83ed915a7e6a9b46f91d5f754a5e0e' and pg_get_userbyid(proowner)='postgres'
  and proacl::text='{postgres=X/postgres,service_role=X/postgres}' and provolatile='s' and prosecdef
  and proconfig=array['search_path=pg_catalog, public']) then raise exception 'Reviewed proof reader differs';end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.houseos_same_managed_confirmation(uuid,text,timestamptz,text)')
  and md5(prosrc)='c0bef590cf89325f90ece1acdf3bc14f' and pg_get_userbyid(proowner)='postgres'
  and proacl::text='{postgres=X/postgres}' and provolatile='s' and prosecdef
  and proconfig=array['search_path=pg_catalog, public']) then raise exception 'Reviewed managed proof differs';end if;
 if to_regclass('public.houseos_operational_events_human_requirement_idx') is not null
  or to_regclass('public.houseos_operational_events_human_source_ref_hash_idx') is not null then
  raise exception 'Index name already exists; inspect validity and definition, do not retry blindly';end if;
 if exists(select 1 from pg_stat_progress_create_index where relid='public.houseos_operational_events'::regclass) then
  raise exception 'Another index build is active on operational events';end if;
end$guard$;
