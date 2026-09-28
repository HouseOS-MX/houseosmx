-- Managed-PostgreSQL regression for D1 migration 0021.
-- The runner must execute 0021 and this file in one transaction, then ROLLBACK.
-- UUIDs and property keys below are reserved synthetic test identities.

insert into public.houseos_physics_proposition_versions (
  id, proposition_id, proposition_key, property_id, version,
  governance_state, domain, title, statement, conditions_json,
  status, confidence, source_type, source_ref,
  created_by, created_by_name, created_by_role, created_at,
  published_by, published_by_name, published_at, causal_conclusion
) values
  (
    '21000000-0000-0000-0000-000000000001',
    '21000000-0000-0000-0000-000000000002',
    'D1-MANAGED-REFERENCE-FIX',
    'D1-MANAGED-PROPERTY-A',
    1, 'PUBLISHED', 'TEST', 'D1 managed regression',
    'A synthetic governed proposition used only inside a rolled-back regression.',
    '{}'::jsonb, 'PROPOSED', 'UNESTABLISHED', 'TEST', 'D1-0021',
    'd1-test-owner', 'D1 Test Owner', 'Owner', '2026-09-28T12:00:00Z',
    'd1-test-owner', 'D1 Test Owner', '2026-09-28T12:01:00Z', false
  ),
  (
    '21000000-0000-0000-0000-000000000003',
    '21000000-0000-0000-0000-000000000004',
    'D1-MANAGED-REFERENCE-FIX-OTHER',
    'D1-MANAGED-PROPERTY-B',
    1, 'PUBLISHED', 'TEST', 'D1 managed cross-property regression',
    'A synthetic cross-property proposition used only inside a rolled-back regression.',
    '{}'::jsonb, 'PROPOSED', 'UNESTABLISHED', 'TEST', 'D1-0021',
    'd1-test-owner', 'D1 Test Owner', 'Owner', '2026-09-28T12:00:00Z',
    'd1-test-owner', 'D1 Test Owner', '2026-09-28T12:01:00Z', false
  );

insert into public.houseos_physics_evidence_classifications (
  id, property_id, proposition_id, proposition_version, evidence_id,
  relation, source_type, source, source_ref, source_truth_json,
  observed_at, freshness, value_json, provenance_json, rationale,
  classified_by, classified_by_name, classified_by_role, classified_at,
  causal_conclusion
) values
  (
    '21000000-0000-0000-0000-000000000011',
    'D1-MANAGED-PROPERTY-A',
    '21000000-0000-0000-0000-000000000002',
    1, 'D1-MANAGED-EVIDENCE-A', 'SUPPORTS', 'TEST', 'D1_MANAGED_REGRESSION',
    'D1-0021-A', '{"kind":"BOOLEAN","value":true}'::jsonb,
    '2026-09-28T12:02:00Z', 'ESTABLISHED', '{"verified":true}'::jsonb,
    '{"test":"D1-0021"}'::jsonb, 'Synthetic canonical evidence.',
    'd1-test-gm', 'D1 Test GM', 'General Manager', '2026-09-28T12:03:00Z', false
  ),
  (
    '21000000-0000-0000-0000-000000000012',
    'D1-MANAGED-PROPERTY-B',
    '21000000-0000-0000-0000-000000000004',
    1, 'D1-MANAGED-EVIDENCE-B', 'SUPPORTS', 'TEST', 'D1_MANAGED_REGRESSION',
    'D1-0021-B', '{"kind":"BOOLEAN","value":true}'::jsonb,
    '2026-09-28T12:02:00Z', 'ESTABLISHED', '{"verified":true}'::jsonb,
    '{"test":"D1-0021"}'::jsonb, 'Synthetic cross-property evidence.',
    'd1-test-gm', 'D1 Test GM', 'General Manager', '2026-09-28T12:03:00Z', false
  );

set local role service_role;

insert into public.houseos_physics_learning_candidates (
  id, property_id, proposed_action, proposed_statement,
  proposed_conditions, proposed_confidence, proposed_status,
  source_cutoff, source_fingerprint, candidate_fingerprint,
  observation_window, pattern_classification,
  supporting_evidence_refs, contradicting_evidence_refs, ambiguous_evidence_refs,
  missing_evidence, alternative_explanations, counterexample_review,
  confounders, missing_variables, selection_bias_review,
  survivorship_bias_review, temporal_stability_review, source_completeness_review,
  causal_state, proposal_reason, proposer_type, proposer_actor_id,
  review_state, created_by, created_by_name, created_by_role, created_at, updated_at
) values (
  '21000000-0000-0000-0000-000000000021',
  'D1-MANAGED-PROPERTY-A', 'NEW', 'Synthetic candidate statement.',
  '{}'::jsonb, 'UNESTABLISHED', 'PROPOSED',
  '2026-09-28T12:04:00Z', 'D1-SOURCE-VALID', 'D1-CANDIDATE-VALID',
  '{"from":"2026-09-27T00:00:00Z","to":"2026-09-28T12:04:00Z"}'::jsonb,
  'ONE_EVENT',
  '[{"canonicalType":"PHYSICS_EVIDENCE_CLASSIFICATION","classificationId":"21000000-0000-0000-0000-000000000011","propertyId":"D1-MANAGED-PROPERTY-A"}]'::jsonb,
  '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
  'No counterexample changes the bounded test conclusion.',
  '[]'::jsonb, '[]'::jsonb,
  'Synthetic selection reviewed.', 'Synthetic survivorship reviewed.',
  'Synthetic temporal stability reviewed.', 'Synthetic source completeness reviewed.',
  'NOT_ESTABLISHED', 'Exercise the canonical D1 trigger path.',
  'HUMAN', 'd1-test-gm', 'PROPOSED',
  'd1-test-gm', 'D1 Test GM', 'General Manager',
  '2026-09-28T12:05:00Z', '2026-09-28T12:05:00Z'
);

do $$
declare
  v_event_count integer;
  v_candidate_property text;
  v_event_property text;
  v_event_type text;
  v_candidate_version_count integer;
  v_candidate_classification_count integer;
begin
  select count(*), min(property_id)
  into v_event_count, v_event_property
  from public.houseos_physics_learning_candidate_events
  where candidate_id = '21000000-0000-0000-0000-000000000021';

  select property_id
  into v_candidate_property
  from public.houseos_physics_learning_candidates
  where id = '21000000-0000-0000-0000-000000000021';

  select event_type
  into v_event_type
  from public.houseos_physics_learning_candidate_events
  where candidate_id = '21000000-0000-0000-0000-000000000021';

  if v_event_count <> 1 or v_event_type <> 'CREATED' then
    raise exception 'Expected exactly one trigger-generated CREATED event';
  end if;
  if v_candidate_property <> 'D1-MANAGED-PROPERTY-A'
    or v_event_property <> v_candidate_property
  then
    raise exception 'Candidate event provenance did not preserve the property';
  end if;

  select count(*) into v_candidate_version_count
  from public.houseos_physics_proposition_versions
  where proposition_id = '21000000-0000-0000-0000-000000000002';
  select count(*) into v_candidate_classification_count
  from public.houseos_physics_evidence_classifications
  where proposition_id = '21000000-0000-0000-0000-000000000002';

  if v_candidate_version_count <> 1 or v_candidate_classification_count <> 1 then
    raise exception 'Learning candidate changed governed Physics or evidence';
  end if;
end
$$;

do $$
begin
  begin
    insert into public.houseos_physics_learning_candidates (
      id, property_id, proposed_action, proposed_statement, source_cutoff,
      source_fingerprint, candidate_fingerprint, observation_window,
      pattern_classification, supporting_evidence_refs, counterexample_review,
      selection_bias_review, survivorship_bias_review, temporal_stability_review,
      source_completeness_review, causal_state, proposal_reason, proposer_type,
      review_state, created_by, created_by_name, created_by_role, created_at, updated_at
    ) values (
      '21000000-0000-0000-0000-000000000022', 'D1-MANAGED-PROPERTY-A',
      'NEW', 'Missing evidence candidate.', '2026-09-28T12:04:00Z',
      'D1-SOURCE-MISSING', 'D1-CANDIDATE-MISSING', '{}'::jsonb, 'ONE_EVENT',
      '[{"canonicalType":"PHYSICS_EVIDENCE_CLASSIFICATION","classificationId":"21000000-0000-0000-0000-000000000099","propertyId":"D1-MANAGED-PROPERTY-A"}]'::jsonb,
      'Reviewed.', 'Reviewed.', 'Reviewed.', 'Reviewed.', 'Reviewed.',
      'NOT_ESTABLISHED', 'Expected rejection.', 'HUMAN', 'PROPOSED',
      'd1-test-gm', 'D1 Test GM', 'General Manager', now(), now()
    );
    raise exception 'Nonexistent evidence was accepted';
  exception when others then
    if sqlerrm = 'Nonexistent evidence was accepted'
      or sqlerrm not like '%does not resolve in the candidate property%'
    then raise; end if;
  end;

  begin
    insert into public.houseos_physics_learning_candidates (
      id, property_id, proposed_action, proposed_statement, source_cutoff,
      source_fingerprint, candidate_fingerprint, observation_window,
      pattern_classification, supporting_evidence_refs, counterexample_review,
      selection_bias_review, survivorship_bias_review, temporal_stability_review,
      source_completeness_review, causal_state, proposal_reason, proposer_type,
      review_state, created_by, created_by_name, created_by_role, created_at, updated_at
    ) values (
      '21000000-0000-0000-0000-000000000023', 'D1-MANAGED-PROPERTY-A',
      'NEW', 'Cross-property evidence candidate.', '2026-09-28T12:04:00Z',
      'D1-SOURCE-CROSS', 'D1-CANDIDATE-CROSS', '{}'::jsonb, 'ONE_EVENT',
      '[{"canonicalType":"PHYSICS_EVIDENCE_CLASSIFICATION","classificationId":"21000000-0000-0000-0000-000000000012","propertyId":"D1-MANAGED-PROPERTY-A"}]'::jsonb,
      'Reviewed.', 'Reviewed.', 'Reviewed.', 'Reviewed.', 'Reviewed.',
      'NOT_ESTABLISHED', 'Expected rejection.', 'HUMAN', 'PROPOSED',
      'd1-test-gm', 'D1 Test GM', 'General Manager', now(), now()
    );
    raise exception 'Cross-property evidence was accepted';
  exception when others then
    if sqlerrm = 'Cross-property evidence was accepted'
      or sqlerrm not like '%does not resolve in the candidate property%'
    then raise; end if;
  end;

  begin
    insert into public.houseos_physics_learning_candidates (
      id, property_id, proposed_action, proposed_statement, source_cutoff,
      source_fingerprint, candidate_fingerprint, observation_window,
      pattern_classification, supporting_evidence_refs, counterexample_review,
      selection_bias_review, survivorship_bias_review, temporal_stability_review,
      source_completeness_review, causal_state, proposal_reason, proposer_type,
      review_state, created_by, created_by_name, created_by_role, created_at, updated_at
    ) values (
      '21000000-0000-0000-0000-000000000024', 'D1-MANAGED-PROPERTY-A',
      'NEW', 'Malformed evidence candidate.', '2026-09-28T12:04:00Z',
      'D1-SOURCE-MALFORMED', 'D1-CANDIDATE-MALFORMED', '{}'::jsonb, 'ONE_EVENT',
      '[{"canonicalType":"PHYSICS_EVIDENCE_CLASSIFICATION","classificationId":"not-a-uuid","propertyId":"D1-MANAGED-PROPERTY-A"}]'::jsonb,
      'Reviewed.', 'Reviewed.', 'Reviewed.', 'Reviewed.', 'Reviewed.',
      'NOT_ESTABLISHED', 'Expected rejection.', 'HUMAN', 'PROPOSED',
      'd1-test-gm', 'D1 Test GM', 'General Manager', now(), now()
    );
    raise exception 'Malformed evidence was accepted';
  exception when others then
    if sqlerrm = 'Malformed evidence was accepted'
      or sqlerrm not like '%evidence reference is invalid%'
    then raise; end if;
  end;
end
$$;

do $$
declare
  v_insert_denied boolean := false;
begin
  begin
    insert into public.houseos_physics_learning_candidate_events (
      candidate_id, property_id, event_type, prior_state, resulting_state,
      actor_id, actor_name, actor_role, occurred_at, rationale, metadata_json
    ) values (
      '21000000-0000-0000-0000-000000000021',
      'D1-MANAGED-PROPERTY-A', 'CREATED', null, 'PROPOSED',
      'd1-test-gm', 'D1 Test GM', 'General Manager', now(),
      'Direct event insertion must be denied.', '{}'::jsonb
    );
  exception when insufficient_privilege then
    v_insert_denied := true;
  end;

  if not v_insert_denied then
    raise exception 'service_role direct event INSERT unexpectedly succeeded';
  end if;
end
$$;

reset role;

do $$
declare
  v_trigger_count integer;
  v_helper text;
begin
  if has_table_privilege('service_role', 'public.houseos_physics_learning_candidate_events', 'INSERT') then
    raise exception 'service_role unexpectedly has direct event INSERT';
  end if;
  if has_table_privilege('service_role', 'public.houseos_physics_learning_candidate_events', 'UPDATE')
    or has_table_privilege('service_role', 'public.houseos_physics_learning_candidate_events', 'DELETE')
    or has_table_privilege('service_role', 'public.houseos_physics_learning_candidate_events', 'TRUNCATE')
  then
    raise exception 'service_role event-table hardening was weakened';
  end if;
  if not has_table_privilege('service_role', 'public.houseos_physics_learning_candidate_events', 'SELECT') then
    raise exception 'service_role lost event SELECT';
  end if;
  if not has_table_privilege('service_role', 'public.houseos_physics_learning_candidates', 'SELECT,INSERT,UPDATE')
    or has_table_privilege('service_role', 'public.houseos_physics_learning_candidates', 'DELETE')
    or has_table_privilege('service_role', 'public.houseos_physics_learning_candidates', 'TRUNCATE')
  then
    raise exception 'service_role candidate-table hardening changed';
  end if;

  foreach v_helper in array array[
    'houseos_validate_physics_learning_candidate',
    'houseos_guard_physics_learning_candidate_update',
    'houseos_physics_learning_no_delete',
    'houseos_append_physics_learning_candidate_event'
  ] loop
    if has_function_privilege('public', format('public.%I()', v_helper), 'EXECUTE')
      or has_function_privilege('anon', format('public.%I()', v_helper), 'EXECUTE')
      or has_function_privilege('authenticated', format('public.%I()', v_helper), 'EXECUTE')
      or has_function_privilege('service_role', format('public.%I()', v_helper), 'EXECUTE')
    then
      raise exception 'Direct trigger-function EXECUTE reopened for %', v_helper;
    end if;
  end loop;

  select count(*) into v_trigger_count
  from pg_trigger as trigger_row
  join pg_class as table_row on table_row.oid = trigger_row.tgrelid
  join pg_namespace as schema_row on schema_row.oid = table_row.relnamespace
  where schema_row.nspname = 'public'
    and table_row.relname in (
      'houseos_physics_learning_candidates',
      'houseos_physics_learning_candidate_events'
    )
    and trigger_row.tgname like 'houseos_physics_learning_%'
    and trigger_row.tgenabled = 'O'
    and not trigger_row.tgisinternal;

  if v_trigger_count <> 5 then
    raise exception 'Expected all five D1 triggers to remain enabled';
  end if;
end
$$;
