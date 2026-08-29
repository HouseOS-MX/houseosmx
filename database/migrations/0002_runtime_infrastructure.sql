-- House OS Batch 4: managed runtime infrastructure
-- Apply this migration in the Supabase SQL editor before enabling managed storage.

create extension if not exists citext;

create table if not exists public.houseos_users (
  id uuid primary key,
  display_name citext not null unique,
  role text not null,
  pin_salt text not null,
  pin_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.houseos_sessions (
  id uuid primary key,
  token_hash text not null unique,
  user_id uuid not null references public.houseos_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.houseos_shared_documents (
  scope text primary key,
  revision bigint not null,
  state_json jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text not null
);

create index if not exists houseos_sessions_expiry_idx on public.houseos_sessions(expires_at);

alter table public.houseos_users enable row level security;
alter table public.houseos_sessions enable row level security;
alter table public.houseos_shared_documents enable row level security;

-- These tables are server-only. There are intentionally no anon/authenticated RLS policies.
revoke all on public.houseos_users from anon, authenticated;
revoke all on public.houseos_sessions from anon, authenticated;
revoke all on public.houseos_shared_documents from anon, authenticated;
grant select, insert, update, delete on public.houseos_users to service_role;
grant select, insert, update, delete on public.houseos_sessions to service_role;
grant select, insert, update, delete on public.houseos_shared_documents to service_role;

create or replace function public.houseos_save_shared_document(
  p_scope text,
  p_state jsonb,
  p_expected_revision bigint,
  p_updated_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_row public.houseos_shared_documents%rowtype;
  current_revision bigint := 0;
  next_revision bigint;
  stamp timestamptz := now();
  has_existing boolean := false;
begin
  select * into current_row
  from public.houseos_shared_documents
  where scope = p_scope
  for update;

  if found then
    has_existing := true;
    current_revision := current_row.revision;
  end if;

  if current_revision <> p_expected_revision then
    return jsonb_build_object(
      'ok', false,
      'current', case when has_existing then jsonb_build_object(
        'scope', current_row.scope,
        'revision', current_row.revision,
        'state', current_row.state_json,
        'updatedAt', current_row.updated_at,
        'updatedBy', current_row.updated_by
      ) else null end
    );
  end if;

  next_revision := current_revision + 1;

  insert into public.houseos_shared_documents(scope, revision, state_json, updated_at, updated_by)
  values (p_scope, next_revision, p_state, stamp, p_updated_by)
  on conflict (scope) do update set
    revision = excluded.revision,
    state_json = excluded.state_json,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  return jsonb_build_object(
    'ok', true,
    'document', jsonb_build_object(
      'scope', p_scope,
      'revision', next_revision,
      'state', p_state,
      'updatedAt', stamp,
      'updatedBy', p_updated_by
    )
  );
end;
$$;

revoke all on function public.houseos_save_shared_document(text,jsonb,bigint,text) from public, anon, authenticated;
grant execute on function public.houseos_save_shared_document(text,jsonb,bigint,text) to service_role;
