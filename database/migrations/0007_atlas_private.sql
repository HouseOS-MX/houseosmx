-- Private Atlas owner intelligence layer.
-- Browser clients receive no direct table or Vault access; all access is mediated
-- by House OS server routes after validating the current House OS session.

create table if not exists public.houseos_atlas_access (
  user_id text primary key references public.houseos_users(id) on delete cascade,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.houseos_atlas_threads (
  id uuid primary key,
  owner_user_id text not null references public.houseos_users(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists houseos_atlas_threads_owner_updated_idx
  on public.houseos_atlas_threads(owner_user_id, updated_at desc);

create table if not exists public.houseos_atlas_messages (
  id uuid primary key,
  thread_id uuid not null references public.houseos_atlas_threads(id) on delete cascade,
  owner_user_id text not null references public.houseos_users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  context_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists houseos_atlas_messages_thread_time_idx
  on public.houseos_atlas_messages(thread_id, created_at asc);
create index if not exists houseos_atlas_messages_owner_time_idx
  on public.houseos_atlas_messages(owner_user_id, created_at desc);

create table if not exists public.houseos_atlas_memories (
  id uuid primary key,
  owner_user_id text not null references public.houseos_users(id) on delete cascade,
  kind text not null check (kind in ('NOTE','PRINCIPLE','DECISION','WATCH')),
  content text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists houseos_atlas_memories_owner_active_idx
  on public.houseos_atlas_memories(owner_user_id, active, updated_at desc);

create table if not exists public.houseos_atlas_action_log (
  id uuid primary key,
  owner_user_id text not null references public.houseos_users(id) on delete cascade,
  thread_id uuid references public.houseos_atlas_threads(id) on delete set null,
  tool_name text not null,
  arguments_json jsonb not null default '{}'::jsonb,
  outcome text not null,
  created_at timestamptz not null default now()
);

create index if not exists houseos_atlas_action_log_owner_time_idx
  on public.houseos_atlas_action_log(owner_user_id, created_at desc);

alter table public.houseos_atlas_access enable row level security;
alter table public.houseos_atlas_threads enable row level security;
alter table public.houseos_atlas_messages enable row level security;
alter table public.houseos_atlas_memories enable row level security;
alter table public.houseos_atlas_action_log enable row level security;

revoke all on public.houseos_atlas_access from public, anon, authenticated;
revoke all on public.houseos_atlas_threads from public, anon, authenticated;
revoke all on public.houseos_atlas_messages from public, anon, authenticated;
revoke all on public.houseos_atlas_memories from public, anon, authenticated;
revoke all on public.houseos_atlas_action_log from public, anon, authenticated;

grant select, insert, update, delete on public.houseos_atlas_access to service_role;
grant select, insert, update, delete on public.houseos_atlas_threads to service_role;
grant select, insert, update, delete on public.houseos_atlas_messages to service_role;
grant select, insert, update, delete on public.houseos_atlas_memories to service_role;
grant select, insert, update, delete on public.houseos_atlas_action_log to service_role;

-- Owner-only server route calls this RPC to place the OpenAI key in Supabase Vault.
-- The key is never returned by this function and never reaches browser storage.
create or replace function public.houseos_set_atlas_openai_key(p_secret text)
returns void
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_id uuid;
begin
  if p_secret is null or length(trim(p_secret)) < 20 then
    raise exception 'Atlas OpenAI API key is invalid.';
  end if;

  select id into v_id
  from vault.secrets
  where name = 'houseos_openai_api_key'
  limit 1;

  if v_id is null then
    perform vault.create_secret(
      trim(p_secret),
      'houseos_openai_api_key',
      'House OS private Atlas OpenAI API key'
    );
  else
    perform vault.update_secret(
      v_id,
      trim(p_secret),
      'houseos_openai_api_key',
      'House OS private Atlas OpenAI API key'
    );
  end if;
end;
$$;

revoke all on function public.houseos_set_atlas_openai_key(text) from public;
revoke all on function public.houseos_set_atlas_openai_key(text) from anon;
revoke all on function public.houseos_set_atlas_openai_key(text) from authenticated;
grant execute on function public.houseos_set_atlas_openai_key(text) to service_role;
