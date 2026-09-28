create table if not exists public.houseos_physics_learning_candidates (
  id uuid primary key,
  property_id text not null,
  proposed_action text not null check (proposed_action in ('NEW','REVISE','CHALLENGE','RETIRE','NO_CHANGE')),
  target_proposition_id uuid,
  target_version_id uuid references public.houseos_physics_proposition_versions(id),
  proposed_statement text,
  proposed_conditions jsonb not null default '{}'::jsonb,
  proposed_confidence text check (proposed_confidence is null or proposed_confidence in ('UNESTABLISHED','EMERGING','SUPPORTED','STRONG')),
  proposed_status text check (proposed_status is null or proposed_status in ('PROPOSED','TESTING','SUPPORTED','CONTESTED','RETIRED')),
  source_cutoff timestamptz not null,
  source_fingerprint text not null,
  candidate_fingerprint text not null,
  observation_window jsonb not null,
  pattern_classification text not null check (pattern_classification in ('ONE_EVENT','REPEATED_PATTERN','ROBUST_OPERATIONAL_RELATIONSHIP')),
  supporting_evidence_refs jsonb not null default '[]'::jsonb,
  contradicting_evidence_refs jsonb not null default '[]'::jsonb,
  ambiguous_evidence_refs jsonb not null default '[]'::jsonb,
  missing_evidence jsonb not null default '[]'::jsonb,
  alternative_explanations jsonb not null default '[]'::jsonb,
  counterexample_review text not null,
  confounders jsonb not null default '[]'::jsonb,
  missing_variables jsonb not null default '[]'::jsonb,
  selection_bias_review text not null,
  survivorship_bias_review text not null,
  temporal_stability_review text not null,
  source_completeness_review text not null,
  causal_state text not null check (causal_state in ('NON_CAUSAL','NOT_ESTABLISHED')),
  proposal_reason text not null,
  proposer_type text not null check (proposer_type in ('HUMAN','ATLAS_ANALYSIS')),
  proposer_actor_id text,
  atlas_analysis text,
  atlas_critique text,
  review_state text not null check (review_state in ('DETECTED','PROPOSED','UNDER_REVIEW','APPROVED_FOR_DRAFT','REJECTED','WITHDRAWN')),
  reviewer_actor_id text,
  reviewer_actor_name text,
  reviewer_actor_role text,
  review_decision_reason text,
  reviewed_at timestamptz,
  resulting_draft_version_id uuid references public.houseos_physics_proposition_versions(id),
  created_by text not null,
  created_by_name text not null,
  created_by_role text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (jsonb_typeof(proposed_conditions) = 'object'),
  check (jsonb_typeof(observation_window) = 'object'),
  check (jsonb_typeof(supporting_evidence_refs) = 'array'),
  check (jsonb_typeof(contradicting_evidence_refs) = 'array'),
  check (jsonb_typeof(ambiguous_evidence_refs) = 'array'),
  check (jsonb_typeof(missing_evidence) = 'array'),
  check (jsonb_typeof(alternative_explanations) = 'array'),
  check (jsonb_typeof(confounders) = 'array'),
  check (jsonb_typeof(missing_variables) = 'array'),
  check (
    (proposed_action = 'NEW' and target_proposition_id is null and target_version_id is null)
    or
    (proposed_action <> 'NEW' and target_proposition_id is not null and target_version_id is not null)
  ),
  check (proposed_action not in ('NEW','REVISE','CHALLENGE') or nullif(btrim(proposed_statement),'') is not null),
  check ((reviewer_actor_id is null and reviewer_actor_name is null and reviewer_actor_role is null and review_decision_reason is null and reviewed_at is null) or
         (reviewer_actor_id is not null and reviewer_actor_name is not null and reviewer_actor_role is not null and nullif(btrim(review_decision_reason),'') is not null and reviewed_at is not null))
);

create table if not exists public.houseos_physics_learning_candidate_events (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.houseos_physics_learning_candidates(id),
  property_id text not null,
  event_type text not null check (event_type in ('CREATED','REVIEW_STARTED','APPROVED_FOR_DRAFT','REJECTED','WITHDRAWN','DRAFT_CREATED')),
  prior_state text check (prior_state is null or prior_state in ('DETECTED','PROPOSED','UNDER_REVIEW','APPROVED_FOR_DRAFT','REJECTED','WITHDRAWN')),
  resulting_state text not null check (resulting_state in ('DETECTED','PROPOSED','UNDER_REVIEW','APPROVED_FOR_DRAFT','REJECTED','WITHDRAWN')),
  actor_id text not null,
  actor_name text not null,
  actor_role text not null,
  occurred_at timestamptz not null,
  rationale text not null,
  metadata_json jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata_json) = 'object')
);

create unique index if not exists houseos_physics_learning_open_candidate_idx
  on public.houseos_physics_learning_candidates(property_id,candidate_fingerprint)
  where review_state in ('DETECTED','PROPOSED','UNDER_REVIEW');
create index if not exists houseos_physics_learning_candidate_property_idx
  on public.houseos_physics_learning_candidates(property_id,created_at desc);
create index if not exists houseos_physics_learning_event_candidate_idx
  on public.houseos_physics_learning_candidate_events(candidate_id,occurred_at asc);

create or replace function public.houseos_validate_physics_learning_candidate()
returns trigger language plpgsql as $$
declare
  target record;
  ref jsonb;
  evidence_id uuid;
begin
  if new.proposed_action <> 'NEW' then
    select id,proposition_id,property_id into target
    from public.houseos_physics_proposition_versions where id = new.target_version_id;
    if target.id is null or target.proposition_id <> new.target_proposition_id or target.property_id <> new.property_id then
      raise exception 'Learning candidate target must resolve within the candidate property';
    end if;
  end if;

  if jsonb_array_length(new.supporting_evidence_refs) + jsonb_array_length(new.contradicting_evidence_refs) + jsonb_array_length(new.ambiguous_evidence_refs) = 0 then
    raise exception 'Learning candidate requires canonical evidence references';
  end if;

  for ref in
    select value from jsonb_array_elements(new.supporting_evidence_refs || new.contradicting_evidence_refs || new.ambiguous_evidence_refs)
  loop
    if ref->>'canonicalType' <> 'PHYSICS_EVIDENCE_CLASSIFICATION' or ref->>'propertyId' <> new.property_id then
      raise exception 'Learning candidate evidence must be canonical and property-scoped';
    end if;
    begin evidence_id := (ref->>'classificationId')::uuid;
    exception when others then raise exception 'Learning candidate evidence reference is invalid'; end;
    if not exists (
      select 1 from public.houseos_physics_evidence_classifications e
      where e.id = evidence_id and e.property_id = new.property_id
    ) then
      raise exception 'Learning candidate evidence does not resolve in the candidate property';
    end if;
  end loop;
  return new;
end $$;

create or replace function public.houseos_guard_physics_learning_candidate_update()
returns trigger language plpgsql as $$
begin
  if new.id <> old.id or new.property_id <> old.property_id or new.proposed_action <> old.proposed_action or
     new.target_proposition_id is distinct from old.target_proposition_id or new.target_version_id is distinct from old.target_version_id or
     new.proposed_statement is distinct from old.proposed_statement or new.proposed_conditions <> old.proposed_conditions or
     new.proposed_confidence is distinct from old.proposed_confidence or new.proposed_status is distinct from old.proposed_status or
     new.source_cutoff <> old.source_cutoff or new.source_fingerprint <> old.source_fingerprint or new.candidate_fingerprint <> old.candidate_fingerprint or
     new.observation_window <> old.observation_window or new.pattern_classification <> old.pattern_classification or
     new.supporting_evidence_refs <> old.supporting_evidence_refs or new.contradicting_evidence_refs <> old.contradicting_evidence_refs or
     new.ambiguous_evidence_refs <> old.ambiguous_evidence_refs or new.missing_evidence <> old.missing_evidence or
     new.alternative_explanations <> old.alternative_explanations or new.counterexample_review <> old.counterexample_review or
     new.confounders <> old.confounders or new.missing_variables <> old.missing_variables or
     new.selection_bias_review <> old.selection_bias_review or new.survivorship_bias_review <> old.survivorship_bias_review or
     new.temporal_stability_review <> old.temporal_stability_review or new.source_completeness_review <> old.source_completeness_review or
     new.causal_state <> old.causal_state or new.proposal_reason <> old.proposal_reason or new.proposer_type <> old.proposer_type or
     new.proposer_actor_id is distinct from old.proposer_actor_id or new.atlas_analysis is distinct from old.atlas_analysis or
     new.atlas_critique is distinct from old.atlas_critique or new.created_by <> old.created_by or
     new.created_by_name <> old.created_by_name or new.created_by_role <> old.created_by_role or new.created_at <> old.created_at or
     new.resulting_draft_version_id is distinct from old.resulting_draft_version_id then
    raise exception 'Learning candidate content and history are immutable';
  end if;
  if new.review_state = old.review_state then raise exception 'Learning candidate update requires a state transition'; end if;
  if not (
    (old.review_state = 'DETECTED' and new.review_state in ('PROPOSED','WITHDRAWN')) or
    (old.review_state = 'PROPOSED' and new.review_state in ('UNDER_REVIEW','WITHDRAWN')) or
    (old.review_state = 'UNDER_REVIEW' and new.review_state in ('APPROVED_FOR_DRAFT','REJECTED','WITHDRAWN'))
  ) then raise exception 'Learning candidate lifecycle transition is invalid'; end if;
  if new.reviewer_actor_id is null or new.reviewer_actor_name is null or new.reviewer_actor_role is null or
     nullif(btrim(new.review_decision_reason),'') is null or new.reviewed_at is null then
    raise exception 'Learning candidate transition requires reviewer evidence';
  end if;
  return new;
end $$;

create or replace function public.houseos_append_physics_learning_candidate_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  event_name text;
  prior text;
  actor_id_value text;
  actor_name_value text;
  actor_role_value text;
  event_time timestamptz;
  reason text;
begin
  if tg_op = 'INSERT' then
    event_name := 'CREATED'; prior := null; actor_id_value := new.created_by; actor_name_value := new.created_by_name;
    actor_role_value := new.created_by_role; event_time := new.created_at; reason := new.proposal_reason;
  else
    prior := old.review_state; actor_id_value := new.reviewer_actor_id; actor_name_value := new.reviewer_actor_name;
    actor_role_value := new.reviewer_actor_role; event_time := new.reviewed_at; reason := new.review_decision_reason;
    event_name := case new.review_state when 'UNDER_REVIEW' then 'REVIEW_STARTED' when 'APPROVED_FOR_DRAFT' then 'APPROVED_FOR_DRAFT'
      when 'REJECTED' then 'REJECTED' when 'WITHDRAWN' then 'WITHDRAWN' else null end;
  end if;
  if event_name is null then raise exception 'Learning candidate transition has no auditable event'; end if;
  insert into public.houseos_physics_learning_candidate_events(candidate_id,property_id,event_type,prior_state,resulting_state,actor_id,actor_name,actor_role,occurred_at,rationale,metadata_json)
  values(new.id,new.property_id,event_name,prior,new.review_state,actor_id_value,actor_name_value,actor_role_value,event_time,reason,
    jsonb_build_object('sourceCutoff',new.source_cutoff,'sourceFingerprint',new.source_fingerprint,'targetPropositionId',new.target_proposition_id,'targetVersionId',new.target_version_id));
  return new;
end $$;

create or replace function public.houseos_physics_learning_no_delete()
returns trigger language plpgsql as $$ begin raise exception 'Learning candidates and events are append-only governance history'; end $$;

drop trigger if exists houseos_physics_learning_candidate_validate on public.houseos_physics_learning_candidates;
create trigger houseos_physics_learning_candidate_validate before insert on public.houseos_physics_learning_candidates
for each row execute function public.houseos_validate_physics_learning_candidate();
drop trigger if exists houseos_physics_learning_candidate_guard on public.houseos_physics_learning_candidates;
create trigger houseos_physics_learning_candidate_guard before update on public.houseos_physics_learning_candidates
for each row execute function public.houseos_guard_physics_learning_candidate_update();
drop trigger if exists houseos_physics_learning_candidate_event on public.houseos_physics_learning_candidates;
create trigger houseos_physics_learning_candidate_event after insert or update on public.houseos_physics_learning_candidates
for each row execute function public.houseos_append_physics_learning_candidate_event();
drop trigger if exists houseos_physics_learning_candidate_no_delete on public.houseos_physics_learning_candidates;
create trigger houseos_physics_learning_candidate_no_delete before delete on public.houseos_physics_learning_candidates
for each row execute function public.houseos_physics_learning_no_delete();
drop trigger if exists houseos_physics_learning_event_no_change on public.houseos_physics_learning_candidate_events;
create trigger houseos_physics_learning_event_no_change before update or delete on public.houseos_physics_learning_candidate_events
for each row execute function public.houseos_physics_learning_no_delete();

alter table public.houseos_physics_learning_candidates enable row level security;
alter table public.houseos_physics_learning_candidate_events enable row level security;
revoke all on public.houseos_physics_learning_candidates from anon,authenticated;
revoke all on public.houseos_physics_learning_candidate_events from anon,authenticated;
grant select,insert,update on public.houseos_physics_learning_candidates to service_role;
grant select on public.houseos_physics_learning_candidate_events to service_role;
