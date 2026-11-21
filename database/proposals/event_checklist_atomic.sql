-- DRAFT ONLY. No Production installation is authorized.
-- Additive Event execution projection/action commit. Existing RPCs/ACL stay intact.
begin;
do $guard$ begin
 if to_regprocedure('public.houseos_get_event_execution(text,text)') is not null
 or to_regprocedure('public.houseos_commit_event_action(text,text,jsonb,jsonb,jsonb,jsonb,jsonb)') is not null then
  raise exception 'Event execution routines already exist; inspect rather than replace';
 end if;
 if to_regclass('public.houseos_shared_documents') is null or to_regclass('public.houseos_users') is null then
  raise exception 'Existing canonical runtime is required';
 end if;
 if md5(pg_get_functiondef('public.houseos_commit_shared_documents(jsonb,jsonb,text)'::regprocedure))<>'7d3fd667037ea6cfd5cfdf274834d09b'
 or md5(pg_get_functiondef('public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure))<>'1c64d334ec02d451baa59bfb3f93771f'
 or not has_table_privilege('service_role','public.houseos_shared_documents','SELECT')
 or not has_table_privilege('service_role','public.houseos_shared_documents','UPDATE')
 or not has_table_privilege('service_role','public.houseos_users','SELECT')
 or not coalesce((select rolbypassrls from pg_roles where rolname='service_role'),false) then
  raise exception 'Reviewed runtime function or service-role contract drifted';
 end if;
 if (select count(*) from pg_trigger where tgrelid='public.houseos_shared_documents'::regclass and not tgisinternal)<>4
 or exists(select 1 from (values
  ('houseos_capacity_commissioning_history_guard','3f1682dbc34e3411de581a55c0cf2634d58c44dc1f6bed36f72d79b99ac8f65d'),
  ('houseos_case_commissioning_history_guard','17a76cf0f2baed73fe96b90f440b53c8c0de68949089d553212cbf1025dcf23b'),
  ('houseos_commissioning_baseline_preservation','81b4fd38ca30bfefbde4c65c838848ad05bbbbbc0a1765358d606d83a9c025f6'),
  ('houseos_shared_revision_journal','230d4e8872d74e42688c77430e04c455adce76545af699b1ebe6941782213878')
 ) expected(name,fingerprint) left join pg_trigger t on t.tgrelid='public.houseos_shared_documents'::regclass and t.tgname=expected.name
 where t.oid is null or t.tgenabled='D' or encode(sha256(convert_to(pg_get_triggerdef(t.oid)||E'\n'||pg_get_functiondef(t.tgfoid),'UTF8')),'hex')<>expected.fingerprint) then
  raise exception 'Reviewed preservation or durable revision-journal trigger drifted';
 end if;
end $guard$;

create function public.houseos_get_event_execution(p_event_id text,p_user_id text)
returns jsonb language plpgsql stable security invoker
set search_path=pg_catalog,public as $read$
declare
 doc public.houseos_shared_documents%rowtype; events jsonb; plans jsonb; people jsonb;
 chosen_event jsonb; chosen_plan jsonb; actor jsonb; actor_version text;
 access_revision bigint:=0; assignment jsonb;
begin
 if nullif(p_event_id,'') is null or nullif(p_user_id,'') is null then raise exception 'Event and authenticated user required'; end if;
 select * into doc from public.houseos_shared_documents where scope='tools';
 if not found then return null; end if;
 -- One detoast into a typed record; never transport unrelated Tools collections.
 select x."calendarEvents",x."eventPlans",x."people" into events,plans,people
 from jsonb_to_record(doc.state_json) as x("calendarEvents" jsonb,"eventPlans" jsonb,"people" jsonb);
 if jsonb_typeof(events) is distinct from 'array' or jsonb_typeof(plans) is distinct from 'array'
 or jsonb_typeof(people) is distinct from 'array' then return null; end if;
 if (select count(*) from jsonb_array_elements(events) e where e->>'id'=p_event_id)<>1
 or (select count(*) from jsonb_array_elements(plans) p where p->>'eventId'=p_event_id)<>1 then return null; end if;
 select e into chosen_event from jsonb_array_elements(events) e where e->>'id'=p_event_id;
 select p into chosen_plan from jsonb_array_elements(plans) p where p->>'eventId'=p_event_id;
 if (select count(*) from jsonb_array_elements(plans) p where p->>'id'=chosen_plan->>'id')<>1 then return null; end if;
 select jsonb_build_object('id',id::text,'userCode',user_code,'displayName',display_name::text,
  'role',role,'active',active,'createdAt',created_at),xmin::text into actor,actor_version
 from public.houseos_users where id::text=p_user_id;
 select revision,state_json->'assignments'->p_user_id into access_revision,assignment
 from public.houseos_shared_documents where scope='access';
 return jsonb_build_object('scope','tools','revision',doc.revision,'event',chosen_event,'plan',chosen_plan,
  'people',coalesce((select jsonb_agg(p order by n) from jsonb_array_elements(people) with ordinality t(p,n) where p->>'authUserId'=p_user_id),'[]'::jsonb),
  'user',actor,'assignment',assignment,'authority',jsonb_build_object('userVersion',actor_version,'accessRevision',coalesce(access_revision,0)));
end;$read$;

create function public.houseos_commit_event_action(p_event_id text,p_user_id text,p_expected jsonb,p_expected_action jsonb,p_patch jsonb,p_actor jsonb,p_attributed_action jsonb)
returns jsonb language plpgsql volatile security invoker
set search_path=pg_catalog,public as $commit$
declare
 doc public.houseos_shared_documents%rowtype; snapshot jsonb; event jsonb; plan jsonb;
 action jsonb; next_action jsonb; next_plan jsonb; next_state jsonb; provenance jsonb;
 plan_index integer; action_index integer; person_id text; actor_expected jsonb;
 changed boolean; observed boolean; stamp timestamptz:=clock_timestamp(); field text;
 audit_fields text[]:=array['humanAttribution','observedAt','publishedBy','verifiedBy','verifier','updatedBy','actor','actualActor','observedBy','republishedBy','submittedBy','discoveredBy','generatedBy','requestor','acknowledgedBy','resolutionSubmittedBy','approvedBy','contactBy','recordedBy','decidedBy','completedBy','operationalOutcomeBy','guestOutcomeBy','retentionOptOutBy','firstAcknowledgedBy','firstActionBy','reopenedBy','cancelledBy','transferredBy','acceptedBy','changedBy','triagedBy','lastStandardUpgradeBy','createdBy'];
begin
 if nullif(p_event_id,'') is null or nullif(p_user_id,'') is null
 or jsonb_typeof(p_expected) is distinct from 'object' or jsonb_typeof(p_expected_action) is distinct from 'object'
 or jsonb_typeof(p_patch) is distinct from 'object' or jsonb_typeof(p_actor) is distinct from 'object' or jsonb_typeof(p_attributed_action) is distinct from 'object'
 or exists(select 1 from jsonb_object_keys(p_patch) k where k not in('status','observation','blockedReason'))
 or exists(select 1 from jsonb_each(p_patch) t(k,v) where jsonb_typeof(v)<>'string')
 or p_patch?'status' and p_patch->>'status' not in('OPEN','DONE','BLOCKED') then
  raise exception 'Only existing checklist execution fields may change' using errcode='22023';
 end if;
 -- Same scope ordering as the established multi-document transaction. Take all
 -- advisory locks before row locks; old single-document writers share row CAS.
 perform pg_advisory_xact_lock(hashtextextended('access',0));
 perform pg_advisory_xact_lock(hashtextextended('tools',0));
 perform 1 from public.houseos_users where id::text=p_user_id for share;
 perform 1 from public.houseos_shared_documents where scope='access' for share;
 select * into doc from public.houseos_shared_documents where scope='tools' for update;
 if not found then return jsonb_build_object('ok',false,'kind','MISSING'); end if;
 snapshot:=public.houseos_get_event_execution(p_event_id,p_user_id);
 if snapshot is null then return jsonb_build_object('ok',false,'kind','MISSING'); end if;
 event:=snapshot->'event';plan:=snapshot->'plan';
 if snapshot->'user'->'active' is distinct from 'true'::jsonb then
  return jsonb_build_object('ok',false,'kind','AUTHORITY_CHANGED'); end if;
 if snapshot->'authority' is distinct from p_expected->'authority'
 or event is distinct from p_expected->'event'
 or jsonb_build_object('id',plan->'id','eventId',plan->'eventId','status',plan->'status') is distinct from p_expected->'plan'
 or snapshot->'people' is distinct from p_expected->'people' then
  return jsonb_build_object('ok',false,'kind','CONTEXT_CHANGED');
 end if;
 if event->'briefArchive' is not null and event->'briefArchive'<>'null'::jsonb and event->'briefArchive'<>'false'::jsonb
 or event->>'status'='ARCHIVED' or plan->>'status'='ARCHIVED' then
  return jsonb_build_object('ok',false,'kind','ARCHIVED'); end if;
 -- Server-owned immutable actor, checked against the current user and canonical
 -- explicit binding. No name/code inference and no client-selected provenance.
 if jsonb_array_length(snapshot->'people')=1 and
  (nullif(snapshot->'people'->0->>'userCode','') is null or snapshot->'people'->0->>'userCode'=snapshot->'user'->>'userCode') then
  person_id:=snapshot->'people'->0->>'id';
 end if;
 actor_expected:=jsonb_build_object('actorUserId',p_user_id,'actorName',snapshot->'user'->'displayName',
  'actorUserCode',snapshot->'user'->'userCode','actorRole',snapshot->'user'->'role');
 if person_id is not null then actor_expected:=actor_expected||jsonb_build_object('actorPersonId',person_id); end if;
 if p_actor is distinct from actor_expected then return jsonb_build_object('ok',false,'kind','AUTHORITY_CHANGED'); end if;
 if jsonb_typeof(plan->'departmentWork') is distinct from 'array'
 or (select count(*) from jsonb_array_elements(plan->'departmentWork') a where a->>'id'=p_expected_action->>'id')<>1 then
  return jsonb_build_object('ok',false,'kind','MISSING'); end if;
 select a,(n-1)::integer into action,action_index from jsonb_array_elements(plan->'departmentWork') with ordinality t(a,n)
 where a->>'id'=p_expected_action->>'id';
 if action is distinct from p_expected_action then return jsonb_build_object('ok',false,'kind','ACTION_CONFLICT'); end if;
 next_action:=action||p_patch;
 if next_action->>'status'='BLOCKED' and nullif(btrim(next_action->>'blockedReason'),'') is null then
  raise exception 'Blocked actions require a reason' using errcode='22023'; end if;
 changed:=next_action is distinct from action;
 observed:=next_action->'observation' is distinct from action->'observation';
 -- Reuse the existing server attribution algorithm on this one plan; do not
 -- introduce a second clock/legacy-author implementation in SQL. Validate its
 -- bounded output: business fields are exact; changed author snapshots name
 -- only this canonical actor; original creators and prior provenance survive.
 if (p_attributed_action-audit_fields) is distinct from (next_action-audit_fields) then
  raise exception 'Attributed action changed immutable checklist data' using errcode='22023'; end if;
 foreach field in array audit_fields loop
  if field in('humanAttribution','observedAt') then continue; end if;
  if p_attributed_action->field is distinct from action->field and
   (p_attributed_action->>field is distinct from p_actor->>'actorName'
    or p_attributed_action->'humanAttribution'->field is distinct from p_actor
    or field in('createdBy','generatedBy','discoveredBy','requestor') and action?field) then
   raise exception 'Invalid action author snapshot' using errcode='22023'; end if;
 end loop;
 if not observed and p_attributed_action->'observedAt' is distinct from action->'observedAt'
 or observed and (jsonb_typeof(p_attributed_action->'observedAt') is distinct from 'string'
  or p_attributed_action->>'observedAt' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$') then
  raise exception 'Invalid observation clock' using errcode='22023'; end if;
 provenance:=case when jsonb_typeof(action->'humanAttribution')='object' then action->'humanAttribution' else '{}'::jsonb end;
 if changed then
  if p_attributed_action->'humanAttribution'->'updated' is distinct from p_actor
  or exists(select 1 from jsonb_object_keys(provenance) k where not(p_attributed_action->'humanAttribution'?k))
  or exists(select 1 from jsonb_each(p_attributed_action->'humanAttribution') t(k,v)
    where v is distinct from provenance->k and v is distinct from p_actor) then
   raise exception 'Invalid action provenance' using errcode='22023'; end if;
 elsif p_attributed_action is distinct from action then
  raise exception 'An unchanged action must retain its exact provenance' using errcode='22023';
 end if;
 next_action:=p_attributed_action;
 next_plan:=jsonb_set(plan,array['departmentWork',action_index::text],next_action,false);
 if changed then
  next_plan:=jsonb_set(next_plan,'{humanAttribution}',(case when jsonb_typeof(plan->'humanAttribution')='object' then plan->'humanAttribution' else '{}'::jsonb end)||jsonb_build_object('updated',p_actor));
 end if;
 select (n-1)::integer into plan_index from jsonb_array_elements(doc.state_json->'eventPlans') with ordinality t(p,n) where p->>'id'=plan->>'id';
 next_state:=jsonb_set(doc.state_json,array['eventPlans',plan_index::text],next_plan,false);
 if changed then
  next_state:=jsonb_set(next_state,'{humanAttribution}',(case when jsonb_typeof(doc.state_json->'humanAttribution')='object' then doc.state_json->'humanAttribution' else '{}'::jsonb end)||jsonb_build_object('updated',p_actor));
 end if;
 update public.houseos_shared_documents set state_json=next_state,revision=doc.revision+1,updated_at=clock_timestamp(),updated_by=p_actor->>'actorName' where scope='tools';
 return jsonb_build_object('ok',true,'event',event,'plan',next_plan,'revision',doc.revision+1);
end;$commit$;
revoke all on function public.houseos_get_event_execution(text,text) from public,anon,authenticated;
revoke all on function public.houseos_commit_event_action(text,text,jsonb,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.houseos_get_event_execution(text,text) to service_role;
grant execute on function public.houseos_commit_event_action(text,text,jsonb,jsonb,jsonb,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
