begin;

-- Server-only, credential-free admission state. No user/session/House rows are changed.
create table public.houseos_login_limits (
 bucket text primary key,
 window_started_at timestamptz not null,
 attempts integer not null default 0 check (attempts between 0 and 100),
 locked_until timestamptz,
 reservations jsonb not null default '{}'::jsonb check (jsonb_typeof(reservations) = 'object'),
 updated_at timestamptz not null
);
create index houseos_login_limits_traffic_expiry on public.houseos_login_limits(updated_at) where bucket like 't:%';
alter table public.houseos_login_limits enable row level security;
revoke all on public.houseos_login_limits from public, anon, authenticated, service_role;

-- Reserve BEFORE checking a PIN, including unfinished requests. A success refunds only
-- its own reservation, never concurrent failures. Database time and row locks arbitrate
-- every server instance; callers cannot supply a clock or reset an account's failures.
create function public.houseos_login_attempt(
 p_user_code text, p_source_key text, p_attempt_id uuid, p_success boolean default null
) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $function$
declare
 account_bucket text;
 traffic_bucket text;
 account public.houseos_login_limits%rowtype;
 traffic public.houseos_login_limits%rowtype;
 checked_at timestamptz;
 admitted_at timestamptz;
begin
 if p_user_code is null or p_user_code !~ '^(0[1-9]|[1-9][0-9]|invalid)$'
    or p_source_key is null or p_source_key !~ '^[0-9a-f]{64}$' or p_attempt_id is null then
  raise exception 'Invalid login protection request' using errcode = '22023';
 end if;
 account_bucket := 'a:' || p_user_code;
 traffic_bucket := 't:' || p_source_key;

 if p_success is not null then
  select * into account from public.houseos_login_limits where bucket = account_bucket for update;
  checked_at := clock_timestamp();
  if not found or not (account.reservations ? p_attempt_id::text) then
   return jsonb_build_object('allowed', false);
  end if;
  admitted_at := (account.reservations ->> p_attempt_id::text)::timestamptz;
  if admitted_at + interval '15 minutes' <= checked_at then
   return jsonb_build_object('allowed', false);
  end if;
  update public.houseos_login_limits set
   attempts = case when p_success then greatest(0, attempts - 1) else attempts end,
   locked_until = case when p_success and attempts <= 5 then null else locked_until end,
   reservations = reservations - p_attempt_id::text, updated_at = checked_at
  where bucket = account_bucket;
  return jsonb_build_object('allowed', true);
 end if;

 -- Lock order is always account, then traffic. UPSERT also handles concurrent first use.
 insert into public.houseos_login_limits values(account_bucket, clock_timestamp(), 0, null, '{}', clock_timestamp())
 on conflict (bucket) do update set bucket = excluded.bucket;
 insert into public.houseos_login_limits values(traffic_bucket, clock_timestamp(), 0, null, '{}', clock_timestamp())
 on conflict (bucket) do update set bucket = excluded.bucket;
 select * into account from public.houseos_login_limits where bucket = account_bucket for update;
 select * into traffic from public.houseos_login_limits where bucket = traffic_bucket for update;
 checked_at := clock_timestamp();

 if traffic.window_started_at + interval '1 minute' <= checked_at then
  traffic.window_started_at := checked_at; traffic.attempts := 0;
 end if;
 update public.houseos_login_limits set window_started_at = traffic.window_started_at,
  attempts = least(100, traffic.attempts + 1), updated_at = checked_at where bucket = traffic_bucket;

 -- Bounded retention without waiting on another request's locks.
 delete from public.houseos_login_limits where bucket in (
  select bucket from public.houseos_login_limits where bucket like 't:%'
   and updated_at < checked_at - interval '24 hours' order by updated_at limit 100 for update skip locked
 );
 if traffic.attempts >= 100 or account.locked_until > checked_at then
  return jsonb_build_object('allowed', false);
 end if;
 if account.locked_until <= checked_at or
    (account.locked_until is null and account.window_started_at + interval '15 minutes' <= checked_at) then
  account.attempts := 0; account.reservations := '{}'; account.locked_until := null;
  account.window_started_at := checked_at;
 end if;
 if account.reservations ? p_attempt_id::text then return jsonb_build_object('allowed', true); end if;
 if account.attempts >= 5 then return jsonb_build_object('allowed', false); end if;
 account.attempts := account.attempts + 1;
 update public.houseos_login_limits set attempts = account.attempts,
  window_started_at = account.window_started_at,
  locked_until = case when account.attempts = 5 then checked_at + interval '15 minutes' else null end,
  reservations = account.reservations || jsonb_build_object(p_attempt_id::text, checked_at),
  updated_at = checked_at where bucket = account_bucket;
 return jsonb_build_object('allowed', true);
end;
$function$;
revoke all on function public.houseos_login_attempt(text,text,uuid,boolean) from public, anon, authenticated;
grant execute on function public.houseos_login_attempt(text,text,uuid,boolean) to service_role;
notify pgrst, 'reload schema';
commit;
