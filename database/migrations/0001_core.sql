-- House OS v0.1 core schema
-- Intended for PostgreSQL / Supabase. UUID generation requires pgcrypto.
create extension if not exists pgcrypto;

create type room_state as enum ('READY','OCCUPIED','CLEANING','INSPECTION_DUE','AT_RISK','BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD');
create type task_status as enum ('OPEN','IN_PROGRESS','SUBMITTED','VERIFIED','REJECTED');
create type verification_policy as enum ('SELF','PEER','FUNCTIONAL_LEAD','MOD','INDEPENDENT','SYSTEM','OWNER');
create type cash_request_status as enum ('REQUESTED','APPROVED','CASH_RELEASED','SPENT','RECONCILED','CLOSED');

create table properties (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  city text,
  country text,
  timezone text not null default 'America/Mexico_City',
  created_at timestamptz not null default now()
);

create table spaces (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null,
  kind text not null,
  floor integer,
  active boolean not null default true
);

create table rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  code text not null,
  name text not null,
  floor integer not null,
  kind text not null check (kind in ('PRIVATE','DORM')),
  state room_state not null default 'READY',
  unique(property_id, code)
);

create table beds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  code text not null,
  active boolean not null default true,
  unique(room_id, code)
);

create table profiles (
  id uuid primary key,
  display_name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table property_memberships (
  property_id uuid not null references properties(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  role text not null,
  primary key(property_id, profile_id, role)
);

create table task_templates (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references properties(id) on delete cascade,
  key text not null,
  title text not null,
  owner_role text not null,
  desired_outcome text not null,
  acceptance_criteria jsonb not null default '[]'::jsonb,
  evidence_policy text not null default 'NONE',
  verification_policy verification_policy not null default 'FUNCTIONAL_LEAD',
  active boolean not null default true,
  unique(property_id, key)
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  template_id uuid references task_templates(id),
  title text not null,
  desired_outcome text not null,
  acceptance_criteria jsonb not null default '[]'::jsonb,
  owner_id uuid references profiles(id),
  owner_role text,
  verifier_id uuid references profiles(id),
  verification_policy verification_policy not null,
  status task_status not null default 'OPEN',
  due_at timestamptz,
  related_type text,
  related_id uuid,
  submitted_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table task_evidence (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  submitted_by uuid references profiles(id),
  storage_path text not null,
  evidence_type text not null,
  created_at timestamptz not null default now()
);

create table task_verifications (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  verifier_id uuid references profiles(id),
  result text not null check (result in ('VERIFIED','REJECTED')),
  reason text,
  created_at timestamptz not null default now()
);

create table exceptions (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  category text not null,
  severity text not null,
  status text not null default 'OPEN',
  title text not null,
  description text,
  owner_id uuid references profiles(id),
  related_type text,
  related_id uuid,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table events (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  template_key text,
  name text not null,
  objective text,
  phase text not null default 'PREFLIGHT',
  starts_at timestamptz,
  ends_at timestamptz,
  lead_id uuid references profiles(id),
  created_at timestamptz not null default now()
);

create table event_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  title text not null,
  owner_role text,
  readiness text not null check (readiness in ('READY','AT_RISK','BLOCKER')),
  mitigation text,
  resolved_at timestamptz
);

create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  level1 text not null,
  level2 text not null,
  level3 text not null,
  accounting_treatment text,
  active boolean not null default true,
  unique(level1, level2, level3)
);

create table cash_sources (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('RECEPTION_DRAWER','BAR_DRAWER','PETTY_CASH','SAFE')),
  authorized_float numeric(12,2) not null default 0,
  active boolean not null default true
);

create table cash_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  requestor_id uuid references profiles(id),
  purpose text not null,
  amount_requested numeric(12,2) not null check (amount_requested > 0),
  amount_released numeric(12,2) not null default 0,
  receipt_total numeric(12,2) not null default 0,
  cash_returned numeric(12,2) not null default 0,
  expense_category_id uuid references expense_categories(id),
  source_id uuid references cash_sources(id),
  status cash_request_status not null default 'REQUESTED',
  due_at timestamptz,
  created_at timestamptz not null default now()
);

create table cash_movements (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  source_id uuid references cash_sources(id),
  cash_request_id uuid references cash_requests(id),
  movement_type text not null,
  amount numeric(12,2) not null check (amount > 0),
  custodian_id uuid references profiles(id),
  note text,
  created_at timestamptz not null default now()
);

create table cash_counts (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references cash_sources(id),
  counted_by uuid references profiles(id),
  expected_amount numeric(12,2) not null,
  physical_amount numeric(12,2) not null,
  variance numeric(12,2) generated always as (expected_amount - physical_amount) stored,
  explanation text,
  created_at timestamptz not null default now()
);

create table deposits (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  bag_code text not null,
  amount numeric(12,2) not null,
  status text not null default 'SEALED',
  prepared_by uuid references profiles(id),
  verified_by uuid references profiles(id),
  current_custodian uuid references profiles(id),
  bank_reference text,
  created_at timestamptz not null default now(),
  unique(property_id, bag_code)
);

create table audit_log (
  id bigint generated always as identity primary key,
  property_id uuid references properties(id),
  actor_id uuid references profiles(id),
  object_type text not null,
  object_id text not null,
  action text not null,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now()
);

create index tasks_property_status_idx on tasks(property_id, status);
create index exceptions_property_status_idx on exceptions(property_id, status);
create index cash_requests_property_status_idx on cash_requests(property_id, status);
create index audit_log_object_idx on audit_log(object_type, object_id, created_at desc);
