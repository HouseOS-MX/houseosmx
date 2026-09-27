-- Package A: managed House Physics registry. No seed data is written here.
create table if not exists public.houseos_physics_proposition_versions (
  id uuid primary key,
  proposition_id uuid not null,
  proposition_key text not null,
  property_id text not null,
  version integer not null check (version > 0),
  governance_state text not null check (governance_state in ('DRAFT','PUBLISHED')),
  domain text not null,
  title text not null,
  statement text not null,
  intended_state text,
  open_question text,
  conditions_json jsonb not null default '{}'::jsonb,
  status text not null check (status in ('PROPOSED','TESTING','SUPPORTED','CONTESTED','RETIRED')),
  confidence text not null check (confidence in ('UNESTABLISHED','EMERGING','SUPPORTED','STRONG')),
  replaces_version integer,
  source_type text not null,
  source_ref text,
  created_by text not null,
  created_by_name text not null,
  created_by_role text not null,
  created_at timestamptz not null,
  published_by text,
  published_by_name text,
  published_at timestamptz,
  retired_reason text,
  causal_conclusion boolean not null default false check (causal_conclusion = false),
  unique (proposition_id, version),
  unique (property_id, proposition_key, version),
  foreign key (proposition_id, replaces_version) references public.houseos_physics_proposition_versions(proposition_id, version),
  check ((governance_state = 'DRAFT' and published_at is null) or (governance_state = 'PUBLISHED' and published_at is not null)),
  check ((version = 1 and replaces_version is null) or (version > 1 and replaces_version = version - 1)),
  check ((status = 'RETIRED' and retired_reason is not null) or status <> 'RETIRED')
);

create table if not exists public.houseos_physics_evidence_classifications (
  id uuid primary key,
  property_id text not null,
  proposition_id uuid not null,
  proposition_version integer not null,
  evidence_id text not null,
  relation text not null check (relation in ('SUPPORTS','CONTRADICTS','AMBIGUOUS','NOT_APPLICABLE')),
  source_type text not null,
  source text not null,
  source_ref text,
  source_truth_json jsonb not null check (
    source_truth_json->>'kind' in ('UNKNOWN','MISSING','BOOLEAN','NUMBER','TEXT') and
    case source_truth_json->>'kind'
      when 'UNKNOWN' then not (source_truth_json ? 'value')
      when 'MISSING' then not (source_truth_json ? 'value')
      when 'BOOLEAN' then jsonb_typeof(source_truth_json->'value') = 'boolean'
      when 'NUMBER' then jsonb_typeof(source_truth_json->'value') = 'number'
      when 'TEXT' then jsonb_typeof(source_truth_json->'value') = 'string'
      else false
    end
  ),
  observed_at timestamptz,
  scheduled_at timestamptz,
  actual_observed_at timestamptz,
  freshness text not null,
  value_json jsonb,
  provenance_json jsonb not null default '{}'::jsonb,
  intervention_ref text,
  rationale text not null,
  classified_by text not null,
  classified_by_name text not null,
  classified_by_role text not null,
  classified_at timestamptz not null,
  supersedes_classification_id uuid references public.houseos_physics_evidence_classifications(id),
  causal_conclusion boolean not null default false check (causal_conclusion = false),
  created_at timestamptz not null default now(),
  foreign key (proposition_id, proposition_version) references public.houseos_physics_proposition_versions(proposition_id, version)
);

create index if not exists houseos_physics_versions_property_idx on public.houseos_physics_proposition_versions(property_id, proposition_id, version desc);
create unique index if not exists houseos_physics_one_pending_draft_idx on public.houseos_physics_proposition_versions(proposition_id) where governance_state = 'DRAFT';
create index if not exists houseos_physics_evidence_property_idx on public.houseos_physics_evidence_classifications(property_id, proposition_id, proposition_version, classified_at);
create unique index if not exists houseos_physics_evidence_one_correction_idx on public.houseos_physics_evidence_classifications(supersedes_classification_id) where supersedes_classification_id is not null;

create or replace function public.houseos_physics_protect_version()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'Physics proposition versions are immutable'; end if;
  if old.governance_state <> 'DRAFT' then raise exception 'Published Physics proposition versions are immutable'; end if;
  if new.id <> old.id or new.proposition_id <> old.proposition_id or new.proposition_key <> old.proposition_key or
     new.property_id <> old.property_id or new.version <> old.version or new.domain <> old.domain or new.title <> old.title or
     new.statement <> old.statement or new.intended_state is distinct from old.intended_state or new.open_question is distinct from old.open_question or
     new.conditions_json <> old.conditions_json or new.status <> old.status or new.confidence <> old.confidence or
     new.replaces_version is distinct from old.replaces_version or new.source_type <> old.source_type or new.source_ref is distinct from old.source_ref or
     new.created_by <> old.created_by or new.created_by_name <> old.created_by_name or new.created_by_role <> old.created_by_role or
     new.created_at <> old.created_at or new.retired_reason is distinct from old.retired_reason or new.causal_conclusion <> old.causal_conclusion
  then raise exception 'Physics proposition content is immutable'; end if;
  if new.governance_state <> 'PUBLISHED' or new.published_at is null then raise exception 'Drafts may only transition to PUBLISHED'; end if;
  return new;
end $$;

drop trigger if exists houseos_physics_protect_version_trigger on public.houseos_physics_proposition_versions;
create trigger houseos_physics_protect_version_trigger before update or delete on public.houseos_physics_proposition_versions for each row execute function public.houseos_physics_protect_version();

create or replace function public.houseos_physics_protect_evidence()
returns trigger language plpgsql set search_path = public as $$
begin raise exception 'Physics evidence classifications are append-only'; end $$;

drop trigger if exists houseos_physics_protect_evidence_trigger on public.houseos_physics_evidence_classifications;
create trigger houseos_physics_protect_evidence_trigger before update or delete on public.houseos_physics_evidence_classifications for each row execute function public.houseos_physics_protect_evidence();

create or replace function public.houseos_physics_validate_evidence_insert()
returns trigger language plpgsql set search_path = public as $$
declare prior public.houseos_physics_evidence_classifications%rowtype;
begin
  if not exists (
    select 1 from public.houseos_physics_proposition_versions v
    where v.proposition_id = new.proposition_id and v.version = new.proposition_version
      and v.property_id = new.property_id and v.governance_state = 'PUBLISHED'
  ) then raise exception 'Physics evidence requires a published proposition version'; end if;
  if new.supersedes_classification_id is not null then
    select * into prior from public.houseos_physics_evidence_classifications where id = new.supersedes_classification_id;
    if prior.id is null or prior.property_id <> new.property_id or prior.proposition_id <> new.proposition_id or
       prior.proposition_version <> new.proposition_version or prior.evidence_id <> new.evidence_id
    then raise exception 'Physics evidence supersession must preserve identity'; end if;
  end if;
  return new;
end $$;

drop trigger if exists houseos_physics_validate_evidence_insert_trigger on public.houseos_physics_evidence_classifications;
create trigger houseos_physics_validate_evidence_insert_trigger before insert on public.houseos_physics_evidence_classifications for each row execute function public.houseos_physics_validate_evidence_insert();

alter table public.houseos_physics_proposition_versions enable row level security;
alter table public.houseos_physics_evidence_classifications enable row level security;
revoke all on public.houseos_physics_proposition_versions from anon, authenticated;
revoke all on public.houseos_physics_evidence_classifications from anon, authenticated;
grant select, insert, update on public.houseos_physics_proposition_versions to service_role;
grant select, insert on public.houseos_physics_evidence_classifications to service_role;
