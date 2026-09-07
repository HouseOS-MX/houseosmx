-- Architecture audit AV-006/AV-007. Additive, no historical row rewrite.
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
  if p_scope is null or btrim(p_scope) = '' or p_expected_revision is null or p_expected_revision < 0 or p_state is null then
    raise exception 'Valid scope, state and nonnegative expected revision required';
  end if;
  -- Row locks cannot serialize a row that does not exist yet. All callers take
  -- the same transaction-scoped lock before testing the optimistic revision.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_scope, 0));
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

-- The SQLite upsert already preserves canonical Requirement identity on conflict.
-- Align managed storage so concurrent projections cannot replace an existing id.
create or replace function public.houseos_preserve_requirement_identity()
returns trigger language plpgsql set search_path = public as $$
begin
 if new.requirement_key <> old.requirement_key or new.property_id <> old.property_id or
    new.source <> old.source or new.source_ref <> old.source_ref or
    new.subject_type <> old.subject_type or new.subject_id <> old.subject_id then
   raise exception 'Requirement provenance is immutable; create a governed successor';
 end if;
 new.id := old.id;
 new.created_at := old.created_at;
 return new;
end;
$$;
drop trigger if exists houseos_requirement_identity on public.houseos_requirements;
create trigger houseos_requirement_identity before update on public.houseos_requirements
for each row execute function public.houseos_preserve_requirement_identity();
revoke all on function public.houseos_preserve_requirement_identity() from public, anon, authenticated;
