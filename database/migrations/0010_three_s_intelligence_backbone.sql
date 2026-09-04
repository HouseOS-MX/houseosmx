create table if not exists public.houseos_standards (
  id uuid primary key default gen_random_uuid(),
  standard_key text not null,
  property_id text,
  domain text not null,
  title text not null,
  statement text not null,
  standard_type text not null default 'QUALITATIVE' check (standard_type in ('PRINCIPLE','QUALITATIVE','QUANTITATIVE','HYBRID')),
  measurement_json jsonb not null default '{}'::jsonb,
  verification_policy text,
  owner_function text,
  status text not null default 'ACTIVE' check (status in ('DRAFT','ACTIVE','RETIRED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists houseos_standards_scope_key_uq
  on public.houseos_standards (coalesce(property_id, '*'), standard_key);
create index if not exists houseos_standards_domain_idx
  on public.houseos_standards (property_id, domain, status);

create table if not exists public.houseos_signals (
  id uuid primary key default gen_random_uuid(),
  signal_key text not null,
  property_id text,
  detected_at timestamptz not null default now(),
  signal_type text not null check (signal_type in ('ANOMALY','PATTERN','TREND','STANDARD_BREACH','STANDARD_STRENGTH')),
  polarity text not null default 'NEUTRAL' check (polarity in ('RISK','STRENGTH','NEUTRAL')),
  domain text not null,
  title text not null,
  summary text not null,
  severity text not null default 'WATCH' check (severity in ('INFO','WATCH','ATTENTION','CRITICAL')),
  confidence numeric(4,3) check (confidence >= 0 and confidence <= 1),
  status text not null default 'WATCHING' check (status in ('WATCHING','ACTIVE','RESOLVED','DISMISSED')),
  standard_id uuid references public.houseos_standards(id) on delete set null,
  subject_type text,
  subject_id text,
  first_observed_at timestamptz,
  last_observed_at timestamptz,
  occurrence_count integer not null default 1 check (occurrence_count >= 1),
  evidence_json jsonb not null default '[]'::jsonb,
  source_json jsonb not null default '[]'::jsonb,
  metrics_json jsonb not null default '{}'::jsonb,
  resolution_json jsonb not null default '{}'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists houseos_signals_scope_key_uq
  on public.houseos_signals (coalesce(property_id, '*'), signal_key);
create index if not exists houseos_signals_attention_idx
  on public.houseos_signals (property_id, status, severity, detected_at desc);
create index if not exists houseos_signals_standard_idx
  on public.houseos_signals (standard_id, status);
create index if not exists houseos_signals_subject_idx
  on public.houseos_signals (subject_type, subject_id, status);

alter table public.houseos_requirements add column if not exists signal_id uuid;
alter table public.houseos_requirements add column if not exists standard_id uuid;
alter table public.houseos_operational_events add column if not exists signal_id uuid;
alter table public.houseos_operational_events add column if not exists standard_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='houseos_requirements_signal_id_fkey') then
    alter table public.houseos_requirements add constraint houseos_requirements_signal_id_fkey foreign key (signal_id) references public.houseos_signals(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname='houseos_requirements_standard_id_fkey') then
    alter table public.houseos_requirements add constraint houseos_requirements_standard_id_fkey foreign key (standard_id) references public.houseos_standards(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname='houseos_operational_events_signal_id_fkey') then
    alter table public.houseos_operational_events add constraint houseos_operational_events_signal_id_fkey foreign key (signal_id) references public.houseos_signals(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname='houseos_operational_events_standard_id_fkey') then
    alter table public.houseos_operational_events add constraint houseos_operational_events_standard_id_fkey foreign key (standard_id) references public.houseos_standards(id) on delete set null;
  end if;
end $$;

alter table public.houseos_standards enable row level security;
alter table public.houseos_signals enable row level security;
revoke all on table public.houseos_standards from anon, authenticated;
revoke all on table public.houseos_signals from anon, authenticated;
grant all on table public.houseos_standards to service_role;
grant all on table public.houseos_signals to service_role;

insert into public.houseos_standards
  (standard_key, property_id, domain, title, statement, standard_type, verification_policy, owner_function, status)
values
  ('guest_human_welcome','8335835769864192','GUEST_EXPERIENCE','Human welcome','Guests experience a genuine, helpful and human welcome; systemization must not reduce meaningful staff interaction.','PRINCIPLE','Guest feedback trends + direct operational observation','Front Desk','ACTIVE'),
  ('sleep_thermal_comfort','8335835769864192','ROOMS','Thermal comfort','Guest sleeping environments support comfortable rest; recurring heat or ventilation discomfort is not an acceptable operating condition.','QUALITATIVE','Guest feedback + environmental readings when available','Maintenance','ACTIVE'),
  ('bathroom_clean_encounter','8335835769864192','HOUSEKEEPING','Clean when encountered','Bathrooms and guest-facing hygiene areas are clean when the guest encounters them, not merely when a cleaning task was completed.','PRINCIPLE','Inspection evidence + guest feedback','Housekeeping','ACTIVE'),
  ('event_outcome_verified','8335835769864192','EVENTS','Outcome over completion','An event is successful only when its intended guest and operating outcome is achieved and verified; occurrence alone is not success.','PRINCIPLE','Attendance + execution evidence + guest response + relevant revenue data','Operations','ACTIVE'),
  ('bar_peak_demand_anticipated','8335835769864192','BAR','Anticipate peak demand','Predictable demand peaks are anticipated with appropriate staffing, preparation and product availability before the peak arrives.','QUALITATIVE','Parrot demand curve + staffing/prep evidence','Bar','ACTIVE'),
  ('bar_demand_revenue_quality','8335835769864192','BAR','Healthy revenue quality','Strong bar demand should translate into healthy revenue quality; material changes in average ticket or product mix require explanation before action is taken.','HYBRID','Parrot orders, average ticket and product mix compared with comparable periods','Bar','ACTIVE'),
  ('rooftop_social_sleep_balance','8335835769864192','GUEST_EXPERIENCE','Social energy without unacceptable sleep disruption','The rooftop should create social connection and atmosphere without producing an unacceptable recurring sleep burden for guests.','HYBRID','Guest feedback + event/bar activity + music/noise observations when available','Operations','ACTIVE')
on conflict (coalesce(property_id, '*'), standard_key) do nothing;
