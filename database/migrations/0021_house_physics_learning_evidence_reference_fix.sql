-- Package D1: make canonical evidence validation unambiguous under
-- plpgsql.variable_conflict = error without changing validation semantics.
create or replace function public.houseos_validate_physics_learning_candidate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  target record;
  ref jsonb;
  v_evidence_classification_id uuid;
begin
  if new.proposed_action <> 'NEW' then
    select
      version_row.id,
      version_row.proposition_id,
      version_row.property_id
    into target
    from public.houseos_physics_proposition_versions as version_row
    where version_row.id = new.target_version_id;

    if target.id is null
      or target.proposition_id <> new.target_proposition_id
      or target.property_id <> new.property_id
    then
      raise exception 'Learning candidate target must resolve within the candidate property';
    end if;
  end if;

  if jsonb_array_length(new.supporting_evidence_refs)
    + jsonb_array_length(new.contradicting_evidence_refs)
    + jsonb_array_length(new.ambiguous_evidence_refs) = 0
  then
    raise exception 'Learning candidate requires canonical evidence references';
  end if;

  for ref in
    select evidence_ref.value
    from jsonb_array_elements(
      new.supporting_evidence_refs
      || new.contradicting_evidence_refs
      || new.ambiguous_evidence_refs
    ) as evidence_ref(value)
  loop
    if ref->>'canonicalType' <> 'PHYSICS_EVIDENCE_CLASSIFICATION'
      or ref->>'propertyId' <> new.property_id
    then
      raise exception 'Learning candidate evidence must be canonical and property-scoped';
    end if;

    begin
      v_evidence_classification_id := (ref->>'classificationId')::uuid;
    exception when others then
      raise exception 'Learning candidate evidence reference is invalid';
    end;

    if not exists (
      select 1
      from public.houseos_physics_evidence_classifications as evidence_row
      where evidence_row.id = v_evidence_classification_id
        and evidence_row.property_id = new.property_id
    ) then
      raise exception 'Learning candidate evidence does not resolve in the candidate property';
    end if;
  end loop;

  return new;
end
$$;

-- CREATE OR REPLACE preserves the existing ACL, but restate the trigger-only
-- contract so this additive migration cannot reopen an RPC surface.
revoke all privileges on function public.houseos_validate_physics_learning_candidate()
  from public, anon, authenticated, service_role;
