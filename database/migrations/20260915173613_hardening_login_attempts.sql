-- Server-only atomic request budgets, shared by all runtime instances of this database.
-- No account-wide lockout: a remote origin cannot deny login from another origin.
create table public.houseos_login_attempt_buckets (
 bucket_key text primary key check(bucket_key ~ '^[0-9a-f]{64}$'),
 attempts integer not null check(attempts>=0 and attempts<=30),
 expires_at timestamptz not null
);
create index houseos_login_attempt_expiry_idx on public.houseos_login_attempt_buckets(expires_at);
alter table public.houseos_login_attempt_buckets enable row level security;
revoke all on public.houseos_login_attempt_buckets from public,anon,authenticated;

create function public.houseos_consume_login_attempt_v1(p_source_key text,p_pair_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare source_row public.houseos_login_attempt_buckets%rowtype;
 pair_row public.houseos_login_attempt_buckets%rowtype; stamp timestamptz; wait_seconds integer:=0;
begin
 if p_source_key is null or p_pair_key is null or p_source_key !~ '^[0-9a-f]{64}$' or p_pair_key !~ '^[0-9a-f]{64}$' or p_source_key=p_pair_key then raise exception 'Invalid login budget'; end if;
 -- Bounded housekeeping; skip other requests' locked counters.
 delete from public.houseos_login_attempt_buckets where bucket_key in
  (select bucket_key from public.houseos_login_attempt_buckets where expires_at<=clock_timestamp() order by expires_at limit 100 for update skip locked);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('login:'||p_source_key,0));
 stamp:=clock_timestamp();
 select * into source_row from public.houseos_login_attempt_buckets where bucket_key=p_source_key for update;
 if not found or source_row.expires_at<=stamp then source_row.attempts:=0;source_row.expires_at:=stamp+interval '15 minutes';end if;
 if source_row.attempts>=30 then
  return jsonb_build_object('allowed',false,'retryAfterSeconds',ceil(extract(epoch from source_row.expires_at-stamp))::integer);
 end if;
 select * into pair_row from public.houseos_login_attempt_buckets where bucket_key=p_pair_key for update;
 if not found or pair_row.expires_at<=stamp then pair_row.attempts:=0;pair_row.expires_at:=stamp+interval '15 minutes';end if;
 if pair_row.attempts>=5 then
  return jsonb_build_object('allowed',false,'retryAfterSeconds',ceil(extract(epoch from pair_row.expires_at-stamp))::integer);
 end if;
 insert into public.houseos_login_attempt_buckets values(p_source_key,source_row.attempts+1,source_row.expires_at)
 on conflict(bucket_key) do update set attempts=excluded.attempts,expires_at=excluded.expires_at;
 insert into public.houseos_login_attempt_buckets values(p_pair_key,pair_row.attempts+1,pair_row.expires_at)
 on conflict(bucket_key) do update set attempts=excluded.attempts,expires_at=excluded.expires_at;
 return jsonb_build_object('allowed',true,'retryAfterSeconds',0);
end;$$;
revoke all on function public.houseos_consume_login_attempt_v1(text,text) from public,anon,authenticated;
grant execute on function public.houseos_consume_login_attempt_v1(text,text) to service_role;
