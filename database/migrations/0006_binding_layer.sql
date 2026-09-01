-- House OS binding layer: canonical Requirements + permanent operational history.
-- Policy belongs to published Standards; these tables persist the resulting obligation and immutable events.

create table if not exists public.houseos_requirements (
  id uuid primary key,
  requirement_key text not null unique,
  property_id text not null,
  source text not null,
  source_ref text not null,
  subject_type text not null,
  subject_id text not null,
  observation text not null,
  required_outcome text not null,
  priority text not null,
  status text not null,
  owner_function text not null,
  assigned_person_id text,
  deadline text,
  room_id text,
  guest_case_id text,
  event_id text,
  maintenance_id text,
  policy_json jsonb not null,
  evidence_ids jsonb not null default '[]'::jsonb,
  verification_json jsonb,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  satisfied_at timestamptz
);

create table if not exists public.houseos_operational_events (
  id uuid primary key,
  occurred_at timestamptz not null,
  property_id text not null,
  event_type text not null,
  source text not null,
  source_ref text,
  entity_type text not null,
  entity_id text not null,
  requirement_id uuid,
  person_id text,
  actor text not null,
  correlation_id text,
  payload_json jsonb not null default '{}'::jsonb
);

create index if not exists houseos_requirements_property_status_idx on public.houseos_requirements(property_id,status,updated_at desc);
create index if not exists houseos_requirements_subject_idx on public.houseos_requirements(subject_type,subject_id,updated_at desc);
create index if not exists houseos_requirements_source_idx on public.houseos_requirements(source,source_ref,updated_at desc);
create index if not exists houseos_operational_events_time_idx on public.houseos_operational_events(occurred_at desc);
create index if not exists houseos_operational_events_entity_idx on public.houseos_operational_events(entity_type,entity_id,occurred_at desc);
create index if not exists houseos_operational_events_requirement_idx on public.houseos_operational_events(requirement_id,occurred_at desc);
create index if not exists houseos_operational_events_person_idx on public.houseos_operational_events(person_id,occurred_at desc);

alter table public.houseos_requirements enable row level security;
alter table public.houseos_operational_events enable row level security;
revoke all on public.houseos_requirements from anon, authenticated;
revoke all on public.houseos_operational_events from anon, authenticated;
grant select, insert, update, delete on public.houseos_requirements to service_role;
grant select, insert on public.houseos_operational_events to service_role;
