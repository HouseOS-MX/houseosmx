-- House OS morning-cycle transport and autonomous retry.
-- 07:00 Mexico City operating-day rollover is handled separately by 0013.
-- From 07:05 onward this job retries every five minutes until today's immutable
-- published Daily Brief exists. After publication each cron tick is a DB-only
-- no-op and does not call House OS or Cloudbeds.

create extension if not exists pg_net with schema extensions;

drop function if exists private.houseos_morning_cycle_call();

create function private.houseos_morning_cycle_call()
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, vault, net
as $$
declare
  v_key text;
  v_date text := to_char(timezone('America/Mexico_City', now()), 'YYYY-MM-DD');
  v_local_time time := timezone('America/Mexico_City', now())::time;
  v_request_id bigint;
begin
  if v_local_time < time '07:05' then
    return null;
  end if;

  if exists (
    select 1
      from public.houseos_shared_documents
     where scope = 'published-daily-house-brief:' || v_date
       and state_json->>'date' = v_date
  ) then
    return null;
  end if;

  select decrypted_secret
    into v_key
    from vault.decrypted_secrets
   where name = 'houseos_morning_scheduler_key'
   limit 1;

  if v_key is null or v_key = '' then
    raise exception 'House OS morning scheduler credential is unavailable';
  end if;

  select net.http_post(
    url := 'https://houseosmx.vercel.app/api/system/morning-cycle',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-houseos-scheduler-key',v_key
    ),
    timeout_milliseconds := 60000
  ) into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function private.houseos_morning_cycle_call() from public;

DO $$
BEGIN
  PERFORM cron.unschedule('houseos-morning-cycle-retry');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

select cron.schedule(
  'houseos-morning-cycle-retry',
  '*/5 * * * *',
  'select private.houseos_morning_cycle_call();'
);
