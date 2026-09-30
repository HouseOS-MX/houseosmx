-- D3: approval remains separate. This transaction is the only link-write path.
begin;

do $role_setup$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname='houseos_physics_materializer') then
    create role houseos_physics_materializer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname='houseos_physics_materializer'
    and (rolcanlogin or rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)) then
    raise exception 'D3 internal principal attributes are unsafe';
  end if;
  if exists (select 1 from pg_catalog.pg_auth_members membership_row
    join pg_catalog.pg_roles member_role on member_role.oid=membership_row.member
    join pg_catalog.pg_roles granted_role on granted_role.oid=membership_row.roleid
    where (granted_role.rolname='houseos_physics_materializer' and member_role.rolname<>'postgres')
       or member_role.rolname='houseos_physics_materializer') then
    raise exception 'D3 internal principal must not inherit or grant caller membership';
  end if;
end $role_setup$;

-- Trusted migration administrator only; no application caller may SET ROLE.
grant houseos_physics_materializer to postgres;
grant usage on schema public to houseos_physics_materializer;
grant select on public.houseos_physics_proposition_versions,public.houseos_physics_evidence_classifications,
  public.houseos_physics_learning_candidates,public.houseos_physics_learning_candidate_events to houseos_physics_materializer;
grant select(id,display_name,role,active) on public.houseos_users to houseos_physics_materializer;
grant select(token_hash,user_id,expires_at) on public.houseos_sessions to houseos_physics_materializer;
grant select(scope,state_json) on public.houseos_shared_documents to houseos_physics_materializer;
grant insert on public.houseos_physics_proposition_versions to houseos_physics_materializer;
grant update(resulting_draft_version_id,updated_at) on public.houseos_physics_learning_candidates to houseos_physics_materializer;

create policy houseos_d3_versions_read on public.houseos_physics_proposition_versions for select to houseos_physics_materializer using(true);
create policy houseos_d3_versions_draft_insert on public.houseos_physics_proposition_versions for insert to houseos_physics_materializer
  with check(governance_state='DRAFT' and published_at is null and published_by is null and published_by_name is null
    and source_type='LEARNING_CANDIDATE' and causal_conclusion=false);
create policy houseos_d3_evidence_read on public.houseos_physics_evidence_classifications for select to houseos_physics_materializer using(true);
create policy houseos_d3_candidates_read on public.houseos_physics_learning_candidates for select to houseos_physics_materializer using(true);
create policy houseos_d3_candidates_link on public.houseos_physics_learning_candidates for update to houseos_physics_materializer
  -- FOR UPDATE must still see previously linked rows to reject duplicates.
  -- The invoker guard enforces the sole permitted null-to-draft update.
  using(review_state='APPROVED_FOR_DRAFT')
  with check(review_state='APPROVED_FOR_DRAFT' and resulting_draft_version_id is not null);
create policy houseos_d3_events_read on public.houseos_physics_learning_candidate_events for select to houseos_physics_materializer using(true);
create policy houseos_d3_users_read on public.houseos_users for select to houseos_physics_materializer using(true);
create policy houseos_d3_sessions_read on public.houseos_sessions for select to houseos_physics_materializer using(true);
create policy houseos_d3_access_read on public.houseos_shared_documents for select to houseos_physics_materializer using(scope='access');

-- SELECT-only owners cannot take these stronger locks. This private, fixed
-- primitive has no caller inputs, writes, or independently exposed capability.
create function public.houseos_lock_physics_learning_materialization()
returns void language plpgsql security definer volatile parallel unsafe set search_path='' as $lock_body$
begin
  lock table public.houseos_users in share mode;
  lock table public.houseos_sessions in share mode;
  lock table public.houseos_shared_documents in share mode;
  lock table public.houseos_physics_proposition_versions in share row exclusive mode;
  lock table public.houseos_physics_evidence_classifications in share row exclusive mode;
end $lock_body$;
alter function public.houseos_lock_physics_learning_materialization() owner to postgres;
revoke all on function public.houseos_lock_physics_learning_materialization() from public,anon,authenticated,service_role;
grant execute on function public.houseos_lock_physics_learning_materialization() to houseos_physics_materializer;

create or replace function public.houseos_guard_physics_learning_candidate_update()
returns trigger language plpgsql set search_path='' as $guard_body$
begin
  if current_user='houseos_physics_materializer' and old.review_state='APPROVED_FOR_DRAFT'
     and new.review_state=old.review_state and old.resulting_draft_version_id is null and new.resulting_draft_version_id is not null
     and (pg_catalog.to_jsonb(new)-'resulting_draft_version_id'-'updated_at')=(pg_catalog.to_jsonb(old)-'resulting_draft_version_id'-'updated_at')
     and new.proposed_action in ('NEW','REVISE','RETIRE') and exists (
       select 1 from public.houseos_physics_proposition_versions draft_row
       where draft_row.id=new.resulting_draft_version_id and draft_row.property_id=new.property_id
         and draft_row.governance_state='DRAFT' and draft_row.source_type='LEARNING_CANDIDATE'
         and draft_row.source_ref=new.id::text and draft_row.created_at=new.updated_at
         and ((new.proposed_action='NEW' and draft_row.version=1 and draft_row.replaces_version is null)
           or (new.proposed_action<>'NEW' and draft_row.proposition_id=new.target_proposition_id))) then
    return new;
  end if;
  if (pg_catalog.to_jsonb(new)-'review_state'-'reviewer_actor_id'-'reviewer_actor_name'-'reviewer_actor_role'-'review_decision_reason'-'reviewed_at'-'updated_at')
     is distinct from (pg_catalog.to_jsonb(old)-'review_state'-'reviewer_actor_id'-'reviewer_actor_name'-'reviewer_actor_role'-'review_decision_reason'-'reviewed_at'-'updated_at') then
    raise exception 'Learning candidate content and history are immutable';
  end if;
  if new.review_state=old.review_state then raise exception 'Learning candidate update requires a state transition'; end if;
  if not ((old.review_state='DETECTED' and new.review_state in ('PROPOSED','WITHDRAWN'))
    or (old.review_state='PROPOSED' and new.review_state in ('UNDER_REVIEW','WITHDRAWN'))
    or (old.review_state='UNDER_REVIEW' and new.review_state in ('APPROVED_FOR_DRAFT','REJECTED','WITHDRAWN'))) then
    raise exception 'Learning candidate lifecycle transition is invalid';
  end if;
  if new.reviewer_actor_id is null or new.reviewer_actor_name is null or new.reviewer_actor_role is null
     or nullif(btrim(new.review_decision_reason),'') is null or new.reviewed_at is null then
    raise exception 'Learning candidate transition requires reviewer evidence';
  end if;
  return new;
end $guard_body$;
revoke all on function public.houseos_guard_physics_learning_candidate_update() from public,anon,authenticated,service_role;

create unique index houseos_physics_learning_one_draft_event_idx
  on public.houseos_physics_learning_candidate_events(candidate_id) where event_type='DRAFT_CREATED';

create or replace function public.houseos_append_physics_learning_candidate_event()
returns trigger language plpgsql security definer set search_path='' as $event_body$
declare
  v_event_name text; v_prior text; v_actor_id text; v_actor_name text; v_actor_role text;
  v_event_time timestamptz; v_reason text; v_metadata jsonb;
  v_draft public.houseos_physics_proposition_versions%rowtype;
begin
  v_metadata:=pg_catalog.jsonb_build_object('sourceCutoff',new.source_cutoff,'sourceFingerprint',new.source_fingerprint,
    'targetPropositionId',new.target_proposition_id,'targetVersionId',new.target_version_id);
  if tg_op='INSERT' then
    v_event_name:='CREATED'; v_prior:=null; v_actor_id:=new.created_by; v_actor_name:=new.created_by_name;
    v_actor_role:=new.created_by_role; v_event_time:=new.created_at; v_reason:=new.proposal_reason;
  elsif old.resulting_draft_version_id is null and new.resulting_draft_version_id is not null then
    select draft_row.* into v_draft from public.houseos_physics_proposition_versions draft_row where draft_row.id=new.resulting_draft_version_id;
    if old.review_state<>'APPROVED_FOR_DRAFT' or new.review_state<>old.review_state or v_draft.id is null
      or v_draft.property_id<>new.property_id or v_draft.governance_state<>'DRAFT' or v_draft.source_type<>'LEARNING_CANDIDATE'
      or v_draft.source_ref is distinct from new.id::text then raise exception 'Invalid materialization audit binding'; end if;
    v_event_name:='DRAFT_CREATED'; v_prior:=old.review_state; v_actor_id:=v_draft.created_by; v_actor_name:=v_draft.created_by_name;
    v_actor_role:=v_draft.created_by_role; v_event_time:=v_draft.created_at; v_reason:=new.review_decision_reason;
    v_metadata:=v_metadata||pg_catalog.jsonb_build_object('candidateId',new.id,'proposedAction',new.proposed_action,
      'candidateFingerprint',new.candidate_fingerprint,'draftVersionId',v_draft.id,'propositionId',v_draft.proposition_id,
      'version',v_draft.version,'predecessorVersion',v_draft.replaces_version,
      'approvalActorId',new.reviewer_actor_id,'approvalActorName',new.reviewer_actor_name,'approvalActorRole',new.reviewer_actor_role,
      'approvalTimestamp',new.reviewed_at,'approvalRationale',new.review_decision_reason,
      'supportingEvidenceReferences',new.supporting_evidence_refs,'contradictingEvidenceReferences',new.contradicting_evidence_refs,
      'ambiguousEvidenceReferences',new.ambiguous_evidence_refs,'causalState',new.causal_state,
      'descriptors',pg_catalog.jsonb_build_object('key',v_draft.proposition_key,'domain',v_draft.domain,'title',v_draft.title));
  else
    v_prior:=old.review_state; v_actor_id:=new.reviewer_actor_id; v_actor_name:=new.reviewer_actor_name;
    v_actor_role:=new.reviewer_actor_role; v_event_time:=new.reviewed_at; v_reason:=new.review_decision_reason;
    v_event_name:=case new.review_state when 'UNDER_REVIEW' then 'REVIEW_STARTED' when 'APPROVED_FOR_DRAFT' then 'APPROVED_FOR_DRAFT'
      when 'REJECTED' then 'REJECTED' when 'WITHDRAWN' then 'WITHDRAWN' else null end;
  end if;
  if v_event_name is null then raise exception 'Learning candidate transition has no auditable event'; end if;
  insert into public.houseos_physics_learning_candidate_events(candidate_id,property_id,event_type,prior_state,resulting_state,actor_id,actor_name,actor_role,occurred_at,rationale,metadata_json)
  values(new.id,new.property_id,v_event_name,v_prior,new.review_state,v_actor_id,v_actor_name,v_actor_role,v_event_time,v_reason,v_metadata);
  return new;
end $event_body$;
alter function public.houseos_append_physics_learning_candidate_event() owner to postgres;
revoke all on function public.houseos_append_physics_learning_candidate_event() from public,anon,authenticated,service_role,houseos_physics_materializer;

create function public.houseos_materialize_physics_learning_candidate_draft(
  p_candidate_id uuid,p_property_id text,p_session_token text,p_expected_candidate_fingerprint text,
  p_expected_source_fingerprint text,p_expected_candidate_basis jsonb,p_expected_source_basis jsonb,p_new_descriptors jsonb default null
)
returns jsonb language plpgsql security definer volatile parallel unsafe set search_path='' set timezone='UTC' set lock_timeout='3s' as $materialize_body$
declare
  v_candidate public.houseos_physics_learning_candidates%rowtype;
  v_target public.houseos_physics_proposition_versions%rowtype;
  v_draft public.houseos_physics_proposition_versions%rowtype;
  v_actor record; v_assignment jsonb; v_permissions jsonb; v_properties jsonb;
  v_basis jsonb; v_candidate_basis jsonb; v_ref jsonb; v_count integer; v_event_id uuid;
  v_at timestamptz; v_latest_id uuid; v_key text; v_domain text; v_title text;
begin
  if pg_catalog.current_setting('transaction_isolation')<>'read committed' then raise exception 'D3 requires READ COMMITTED'; end if;
  if p_session_token is null or p_session_token='' then raise exception 'Authenticated human session required'; end if;
  perform public.houseos_lock_physics_learning_materialization();
  select candidate_row.* into v_candidate from public.houseos_physics_learning_candidates candidate_row
    where candidate_row.id=p_candidate_id and candidate_row.property_id=p_property_id for update;
  if v_candidate.id is null then raise exception 'Learning candidate not found in property'; end if;
  if v_candidate.proposed_action not in ('NEW','REVISE','RETIRE') then raise exception 'Review resolutions cannot be materialized'; end if;
  if v_candidate.review_state<>'APPROVED_FOR_DRAFT' then raise exception 'Materialization requires an approved candidate'; end if;
  if v_candidate.resulting_draft_version_id is not null or exists (select 1 from public.houseos_physics_learning_candidate_events event_row
    where event_row.candidate_id=v_candidate.id and event_row.event_type='DRAFT_CREATED') then raise exception 'Learning candidate is already materialized'; end if;
  select user_row.id,user_row.display_name::text as display_name,user_row.role into v_actor
    from public.houseos_sessions session_row join public.houseos_users user_row on user_row.id=session_row.user_id
    where session_row.token_hash=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_session_token,'UTF8')),'hex')
      and session_row.expires_at>pg_catalog.clock_timestamp() and user_row.active;
  if v_actor.id is null or v_actor.role not in ('Owner','General Manager','Operations Manager','Front Desk Lead','Reception','Cleaning Lead','Cleaning','Bar Manager','Bar','Night Staff','Maintenance','Volunteer') then
    raise exception 'Authenticated active human session required';
  end if;
  select access_row.state_json->'assignments'->v_actor.id::text into v_assignment from public.houseos_shared_documents access_row where access_row.scope='access';
  -- Physics compatibility adds no permissions. These are the existing role-default
  -- subset, verified against src/config/access/permissions.ts by local tests.
  v_permissions:=case v_actor.role when 'Owner' then '["PHYSICS_GOVERN","PHYSICS_PROPOSE","PHYSICS_RETIRE"]'::jsonb
    when 'General Manager' then '["PHYSICS_PROPOSE"]'::jsonb when 'Operations Manager' then '["PHYSICS_PROPOSE"]'::jsonb else '[]'::jsonb end;
  v_properties:=case when v_actor.role='Owner' then '"ALL"'::jsonb else pg_catalog.jsonb_build_array(p_property_id) end;
  if v_assignment is not null then
    if pg_catalog.jsonb_typeof(v_assignment)<>'object' or v_assignment->>'userId' is distinct from v_actor.id::text
      or not (v_assignment ? 'permissions') or not (v_assignment ? 'properties') then raise exception 'Invalid access assignment'; end if;
    if v_assignment->'permissions'<>'"ROLE_DEFAULT"'::jsonb then v_permissions:=v_assignment->'permissions'; end if;
    v_properties:=v_assignment->'properties';
  end if;
  if not (v_properties='"ALL"'::jsonb or (pg_catalog.jsonb_typeof(v_properties)='array' and v_properties ? p_property_id)) then raise exception 'Property access required'; end if;
  if not (v_permissions='"ALL"'::jsonb or (pg_catalog.jsonb_typeof(v_permissions)='array' and v_permissions ? 'PHYSICS_GOVERN' and v_permissions ? 'PHYSICS_PROPOSE')) then
    raise exception 'PHYSICS_GOVERN and PHYSICS_PROPOSE required';
  end if;
  if v_candidate.candidate_fingerprint is distinct from p_expected_candidate_fingerprint or v_candidate.source_fingerprint is distinct from p_expected_source_fingerprint then raise exception 'Candidate fingerprint precondition changed'; end if;
  v_candidate_basis:=pg_catalog.to_jsonb(v_candidate)-'source_cutoff'-'reviewed_at'-'created_at'-'updated_at'||pg_catalog.jsonb_build_object(
    'source_cutoff',pg_catalog.to_char(v_candidate.source_cutoff at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'reviewed_at',pg_catalog.to_char(v_candidate.reviewed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'created_at',pg_catalog.to_char(v_candidate.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'updated_at',pg_catalog.to_char(v_candidate.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
  if v_candidate_basis is distinct from p_expected_candidate_basis then raise exception 'Candidate content precondition changed'; end if;
  select pg_catalog.jsonb_build_object(
    'versions',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(version_row)-'created_at'-'published_at'||pg_catalog.jsonb_build_object(
      'created_at',pg_catalog.to_char(version_row.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'published_at',pg_catalog.to_char(version_row.published_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by version_row.id)
      from public.houseos_physics_proposition_versions version_row where version_row.property_id=p_property_id),'[]'::jsonb),
    'evidence',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(evidence_row)-'observed_at'-'scheduled_at'-'actual_observed_at'-'classified_at'||pg_catalog.jsonb_build_object(
      'observed_at',pg_catalog.to_char(evidence_row.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'scheduled_at',pg_catalog.to_char(evidence_row.scheduled_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'actual_observed_at',pg_catalog.to_char(evidence_row.actual_observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'classified_at',pg_catalog.to_char(evidence_row.classified_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by evidence_row.id)
      from public.houseos_physics_evidence_classifications evidence_row where evidence_row.property_id=p_property_id),'[]'::jsonb)) into v_basis;
  if v_basis is distinct from p_expected_source_basis then raise exception 'Canonical Physics source changed before materialization'; end if;
  if v_candidate.reviewed_at is null or nullif(btrim(v_candidate.review_decision_reason),'') is null or not exists (
    select 1 from public.houseos_physics_learning_candidate_events approval_row where approval_row.candidate_id=v_candidate.id
      and approval_row.property_id=p_property_id and approval_row.event_type='APPROVED_FOR_DRAFT'
      and approval_row.actor_id=v_candidate.reviewer_actor_id and approval_row.actor_name=v_candidate.reviewer_actor_name
      and approval_row.actor_role=v_candidate.reviewer_actor_role and approval_row.occurred_at=v_candidate.reviewed_at
      and approval_row.rationale=v_candidate.review_decision_reason) then raise exception 'Candidate approval audit mismatch'; end if;
  if pg_catalog.jsonb_array_length(v_candidate.supporting_evidence_refs||v_candidate.contradicting_evidence_refs||v_candidate.ambiguous_evidence_refs)=0 then raise exception 'Canonical evidence required'; end if;
  for v_ref in select reference_row.value from pg_catalog.jsonb_array_elements(v_candidate.supporting_evidence_refs||v_candidate.contradicting_evidence_refs||v_candidate.ambiguous_evidence_refs) reference_row(value) loop
    if v_ref->>'canonicalType' is distinct from 'PHYSICS_EVIDENCE_CLASSIFICATION' or v_ref->>'propertyId' is distinct from p_property_id or not exists (
      select 1 from public.houseos_physics_evidence_classifications evidence_row where evidence_row.id::text=v_ref->>'classificationId' and evidence_row.property_id=p_property_id) then raise exception 'Canonical evidence scope mismatch'; end if;
  end loop;
  if v_candidate.proposed_action<>'RETIRE' and v_candidate.proposed_status='RETIRED' then raise exception 'RETIRED output is reserved for RETIRE'; end if;
  if v_candidate.proposed_action='NEW' then
    if v_candidate.target_proposition_id is not null or v_candidate.target_version_id is not null then raise exception 'NEW cannot target existing Physics'; end if;
    if p_new_descriptors is null or pg_catalog.jsonb_typeof(p_new_descriptors)<>'object'
      or (p_new_descriptors-'key'-'domain'-'title')<>'{}'::jsonb
      or pg_catalog.jsonb_typeof(p_new_descriptors->'key') is distinct from 'string'
      or pg_catalog.jsonb_typeof(p_new_descriptors->'domain') is distinct from 'string'
      or pg_catalog.jsonb_typeof(p_new_descriptors->'title') is distinct from 'string' then raise exception 'NEW requires human-reviewed key domain title'; end if;
    v_key:=nullif(btrim(p_new_descriptors->>'key'),''); v_domain:=nullif(btrim(p_new_descriptors->>'domain'),''); v_title:=nullif(btrim(p_new_descriptors->>'title'),'');
    if v_key is null or v_domain is null or v_title is null then raise exception 'NEW descriptors must be nonempty'; end if;
    if exists (select 1 from public.houseos_physics_proposition_versions version_row where version_row.property_id=p_property_id and version_row.proposition_key=v_key) then raise exception 'Physics proposition key already exists in this property'; end if;
    v_draft.proposition_id:=pg_catalog.gen_random_uuid(); v_draft.proposition_key:=v_key; v_draft.version:=1; v_draft.domain:=v_domain; v_draft.title:=v_title;
  else
    if p_new_descriptors is not null then raise exception 'Descriptors permitted only for NEW'; end if;
    select target_row.* into v_target from public.houseos_physics_proposition_versions target_row where target_row.id=v_candidate.target_version_id;
    select published_row.id into v_latest_id from public.houseos_physics_proposition_versions published_row where published_row.property_id=p_property_id
      and published_row.proposition_id=v_candidate.target_proposition_id and published_row.governance_state='PUBLISHED' order by published_row.version desc limit 1;
    if v_target.id is null or v_target.property_id<>p_property_id or v_target.proposition_id is distinct from v_candidate.target_proposition_id
      or v_target.governance_state<>'PUBLISHED' or v_latest_id is distinct from v_target.id then raise exception 'Learning candidate target is stale or mismatched'; end if;
    if v_target.status='RETIRED' then raise exception 'D3 cannot reactivate or retire an already retired proposition'; end if;
    if exists (select 1 from public.houseos_physics_proposition_versions draft_row where draft_row.proposition_id=v_target.proposition_id and draft_row.governance_state='DRAFT') then raise exception 'This proposition already has a pending draft version'; end if;
    v_draft.proposition_id:=v_target.proposition_id; v_draft.proposition_key:=v_target.proposition_key; v_draft.version:=v_target.version+1;
    v_draft.replaces_version:=v_target.version; v_draft.domain:=v_target.domain; v_draft.title:=v_target.title;
    v_draft.intended_state:=v_target.intended_state; v_draft.open_question:=v_target.open_question;
  end if;
  v_draft.statement:=v_candidate.proposed_statement; v_draft.conditions_json:=v_candidate.proposed_conditions;
  v_draft.status:=coalesce(v_candidate.proposed_status,'PROPOSED'); v_draft.confidence:=coalesce(v_candidate.proposed_confidence,'UNESTABLISHED');
  if v_candidate.proposed_action='RETIRE' then
    v_draft.statement:=v_target.statement; v_draft.conditions_json:=v_target.conditions_json;
    v_draft.status:='RETIRED'; v_draft.confidence:=v_target.confidence; v_draft.retired_reason:=v_candidate.review_decision_reason;
  end if;
  if nullif(btrim(v_draft.statement),'') is null then raise exception 'Draft statement required'; end if;
  v_at:=pg_catalog.clock_timestamp(); v_draft.id:=pg_catalog.gen_random_uuid(); v_draft.property_id:=p_property_id;
  v_draft.governance_state:='DRAFT'; v_draft.source_type:='LEARNING_CANDIDATE'; v_draft.source_ref:=v_candidate.id::text;
  v_draft.created_by:=v_actor.id::text; v_draft.created_by_name:=v_actor.display_name; v_draft.created_by_role:=v_actor.role;
  v_draft.created_at:=v_at; v_draft.causal_conclusion:=false;
  insert into public.houseos_physics_proposition_versions select (v_draft).*;
  update public.houseos_physics_learning_candidates candidate_row set resulting_draft_version_id=v_draft.id,updated_at=v_at
    where candidate_row.id=v_candidate.id and candidate_row.resulting_draft_version_id is null;
  get diagnostics v_count=row_count;
  if v_count<>1 then raise exception 'Candidate link count mismatch'; end if;
  select count(*),min(event_row.id::text)::uuid into v_count,v_event_id from public.houseos_physics_learning_candidate_events event_row
    where event_row.candidate_id=v_candidate.id and event_row.event_type='DRAFT_CREATED'
      and event_row.metadata_json->>'draftVersionId'=v_draft.id::text and event_row.actor_id=v_actor.id::text
      and event_row.occurred_at=v_at and event_row.property_id=p_property_id;
  if v_count<>1 then raise exception 'Materialization event count mismatch'; end if;
  return pg_catalog.jsonb_build_object('ok',true,'candidateId',v_candidate.id,'draftVersionId',v_draft.id,
    'draftCreatedEventId',v_event_id,'proposedAction',v_candidate.proposed_action,'reviewState','APPROVED_FOR_DRAFT');
end $materialize_body$;

grant create on schema public to houseos_physics_materializer;
alter function public.houseos_materialize_physics_learning_candidate_draft(uuid,text,text,text,text,jsonb,jsonb,jsonb) owner to houseos_physics_materializer;
revoke create on schema public from houseos_physics_materializer;
revoke all on function public.houseos_materialize_physics_learning_candidate_draft(uuid,text,text,text,text,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.houseos_materialize_physics_learning_candidate_draft(uuid,text,text,text,text,jsonb,jsonb,jsonb) to service_role;

commit;
