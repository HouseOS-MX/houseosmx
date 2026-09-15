-- Guarded compatibility repair for the exact tracked legacy CAS function.
-- Preserve the newer multi-document implementation on shared Preview; unknown contracts fail closed.
do $guard$
declare current_body text; expected_body text := $expected$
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
$expected$;
begin
 select prosrc into current_body from pg_proc where oid='public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure;
 if position('houseos_commit_shared_documents' in current_body)>0 then
  raise notice 'Newer canonical document contract retained; no replacement performed';return;
 end if;
 if position('pg_advisory_xact_lock' in current_body)>0 then return;end if;
 if regexp_replace(current_body,'\s+','','g') is distinct from regexp_replace(expected_body,'\s+','','g') then
  raise exception 'Unknown canonical document contract; inspect before migration';
 end if;
 execute $definition$create or replace function public.houseos_save_shared_document(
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
  -- The absent row cannot be row-locked; serialize first creation on its canonical scope.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_scope,0));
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
$definition$;
end;$guard$;
