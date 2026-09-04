-- House OS morning cycle
-- The scheduler credential is generated separately inside Supabase Vault as
-- houseos_morning_scheduler_key. No raw credential belongs in source control.

create or replace function private.houseos_morning_cycle_call()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, vault
as $$
declare
  v_key text;
  v_response extensions.http_response;
begin
  select decrypted_secret
    into v_key
    from vault.decrypted_secrets
   where name = 'houseos_morning_scheduler_key'
   limit 1;

  if v_key is null or v_key = '' then
    raise exception 'House OS morning scheduler credential is unavailable';
  end if;

  select extensions.http((
    'POST',
    'https://houseosmx-git-house-os-3-11-parity-marioaguilar08-9094.vercel.app/api/system/morning-cycle',
    array[
      extensions.http_header('content-type','application/json'),
      extensions.http_header('x-houseos-scheduler-key',v_key)
    ],
    'application/json',
    '{}'
  )::extensions.http_request)
  into v_response;

  return v_response.status;
end;
$$;

revoke all on function private.houseos_morning_cycle_call() from public;

DO $$
declare r record;
begin
  for r in select jobid from cron.job where jobname = 'houseos-morning-cycle' loop
    perform cron.unschedule(r.jobid);
  end loop;
end $$;

select cron.schedule(
  'houseos-morning-cycle',
  '*/5 13-16 * * *',
  'select private.houseos_morning_cycle_call();'
);
