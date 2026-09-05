-- W3.5: persist canonical Requirement-to-Requirement relationships.
-- Used for condition -> Maintenance linkage and any future cross-Requirement provenance.

alter table public.houseos_requirements
  add column if not exists related_requirement_ids jsonb not null default '[]'::jsonb;

update public.houseos_requirements
   set related_requirement_ids='[]'::jsonb
 where related_requirement_ids is null;

create index if not exists houseos_requirements_related_requirement_ids_gin
  on public.houseos_requirements using gin (related_requirement_ids);
