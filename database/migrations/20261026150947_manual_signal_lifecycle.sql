-- D-SIGNALS-OPERATE-01: PROPOSED ONLY; requires separate Production approval.
-- Existing canonical signals + operational events only. No data backfill or new table.
begin;
create function public.houseos_operate_manual_signal(p_property_id text,p_actor jsonb,p_command jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
 v_operation uuid := (p_command->>'operationId')::uuid;
 v_now timestamptz := clock_timestamp();
 v_hash text; v_source_hash text; v_source_id uuid; v_key text; v_url_id uuid;
 v_receipt public.houseos_operational_events%rowtype;
 v_source_event public.houseos_operational_events%rowtype;
 v_standard public.houseos_standards%rowtype;
 v_signal public.houseos_signals%rowtype;
 v_source jsonb; v_issue jsonb; v_meta jsonb; v_payload jsonb; v_result jsonb;
 v_ids jsonb := '[]'::jsonb; v_created integer := 0; v_duplicates integer := 0;
 v_id uuid; v_revision integer; v_status text; v_note text; v_mutation text;
begin
 if p_property_id is distinct from '8335835769864192' then raise exception using errcode='42501',message='Only Apapacho is available.'; end if;
 if not exists(select 1 from public.houseos_users u where u.id=(p_actor->>'actorUserId')::uuid and u.active
   and u.role=p_actor->>'actorRole')
   or not coalesce(((p_actor->>'capability'='OWNER' and p_actor->>'actorRole'='Owner')
     or (p_actor->>'capability'='MANAGER' and p_actor->>'actorRole' in ('General Manager','Operations Manager'))),false)
 then raise exception using errcode='42501',message='A verified active management actor is required.'; end if;
 -- All human inputs and resolved permissions are supplied only by the authenticated server route.
 -- Service-role-only EXECUTE below prevents a browser from asserting p_actor.
 v_hash := encode(sha256(convert_to((p_command-'operationId')::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended('manual-command:'||v_operation::text,0));
 select * into v_receipt from public.houseos_operational_events where id=v_operation;
 if found then
  if v_receipt.property_id<>p_property_id or v_receipt.entity_type<>'MANUAL_SIGNAL_COMMAND'
   or v_receipt.payload_json->>'commandHash' is distinct from v_hash
   or v_receipt.payload_json->'actor'->>'actorUserId' is distinct from p_actor->>'actorUserId'
  then raise exception using errcode='P0001',message='Operation ID was already used for a different action.'; end if;
  return v_receipt.payload_json->'result'||jsonb_build_object('replayed',true);
 end if;
 if p_command->>'action'='REGISTER' then
  if p_actor->>'capability' is distinct from 'OWNER' then raise exception using errcode='42501',message='Owner authority is required to record signals.'; end if;
  v_source:=p_command->'source';
  if not coalesce(jsonb_typeof(v_source)='object' and length(btrim(v_source->>'text')) between 1 and 20000
   and length(btrim(v_source->>'platform')) between 1 and 80 and jsonb_typeof(p_command->'issues')='array',false)
  then raise exception using errcode='22023',message='Valid original source evidence and issues are required.'; end if;
  if jsonb_array_length(p_command->'issues') not between 1 and 10
   or (nullif(v_source->>'publicationDate','') is not null and v_source->>'publicationVerified' is distinct from 'true')
  then raise exception using errcode='22023',message='Valid original source evidence and issues are required.'; end if;
  -- Evidence is stored once by content identity. A URL alias contains only its source pointer.
  -- Neither adding a previously unknown URL nor changing text behind a known URL creates a second source.
  v_source_hash:=encode(sha256(convert_to(jsonb_build_object('platform',lower(v_source->>'platform'),
    'text',v_source->>'text','stayMonth',v_source->'stayMonth','score',v_source->'score','scoreScale',v_source->'scoreScale')::text,'UTF8')),'hex');
  v_source_id:=substr(v_source_hash,1,32)::uuid;
  perform pg_advisory_xact_lock(hashtextextended('manual-source:'||v_source_hash,0));
  if nullif(v_source->>'url','') is not null then
   v_url_id:=substr(encode(sha256(convert_to(jsonb_build_object('kind','review-url','platform',lower(v_source->>'platform'),'url',v_source->>'url')::text,'UTF8')),'hex'),1,32)::uuid;
   perform pg_advisory_xact_lock(hashtextextended('manual-url:'||v_url_id::text,0));
   select * into v_source_event from public.houseos_operational_events where id=v_url_id;
   if found then
    if v_source_event.property_id<>p_property_id or v_source_event.entity_type<>'MANUAL_SIGNAL_SOURCE_ALIAS'
     then raise exception using errcode='P0001',message='Review source identity is ambiguous; no registration was changed.'; end if;
    v_source_id:=(v_source_event.payload_json->>'sourceId')::uuid;
   end if;
  end if;
  select * into v_source_event from public.houseos_operational_events where id=v_source_id;
  if found then
   if v_source_event.property_id<>p_property_id or v_source_event.entity_type<>'MANUAL_SIGNAL_SOURCE'
    or v_source_event.payload_json->'source' is distinct from v_source
   then raise exception using errcode='P0001',message='This source is already retained with different evidence or metadata; review the original source.'; end if;
  else
   insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
   values(v_source_id,v_now,p_property_id,'MANUAL_SIGNAL_SOURCE_RECORDED','HOUSE_OS','manual-review:'||v_source_hash,'MANUAL_SIGNAL_SOURCE',v_source_id::text,p_actor->>'actorName',v_operation::text,
    jsonb_build_object('source',v_source,'actor',p_actor,'humanAttribution',jsonb_build_object('recordedBy',p_actor),'allegationsUnverified',true,'screenshotArchived',false));
  end if;
  if v_url_id is not null then
   insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
   values(v_url_id,v_now,p_property_id,'MANUAL_SIGNAL_SOURCE_ALIAS_RECORDED','HOUSE_OS',v_source_id::text,'MANUAL_SIGNAL_SOURCE_ALIAS',v_source_id::text,p_actor->>'actorName',v_operation::text,jsonb_build_object('sourceId',v_source_id,'actor',p_actor))
   on conflict(id) do nothing;
  end if;
  for v_issue in select value from jsonb_array_elements(p_command->'issues') loop
   select * into v_standard from public.houseos_standards where id=(v_issue->>'standardId')::uuid and property_id=p_property_id and status='ACTIVE' for share;
   if not found then raise exception using errcode='22023',message='The selected existing Standard must be active in Apapacho.'; end if;
   if not coalesce(length(btrim(v_issue->>'title')) between 1 and 160 and length(btrim(v_issue->>'evidence')) between 1 and 10000
    and strpos(v_source->>'text',v_issue->>'evidence')>0 and length(btrim(v_issue->>'nextAction')) between 1 and 4000
    and length(btrim(v_issue->>'responsibleFunction')) between 1 and 160
    and v_issue->>'severity' in ('INFO','WATCH','ATTENTION','CRITICAL'),false)
   then raise exception using errcode='22023',message='Each issue requires a title, exact source excerpt, responsible function, next action and valid severity.'; end if;
   v_key:='manual-review:'||v_source_hash||':'||encode(sha256(convert_to(v_standard.id::text||':'||(v_issue->>'evidence'),'UTF8')),'hex');
   select * into v_signal from public.houseos_signals where property_id=p_property_id and signal_key=v_key;
   if found then
    -- Never upsert over an existing issue, including a resolved/dismissed one.
    v_id:=v_signal.id; v_duplicates:=v_duplicates+1;
   else
    v_id:=gen_random_uuid();
    v_meta:=jsonb_build_object('schemaVersion',1,'revision',1,'sourceId',v_source_id,'createdAt',v_now,'createdBy',p_actor,
     'responsibleFunction',v_issue->>'responsibleFunction','nextAction',v_issue->>'nextAction','followUpDate',v_issue->'followUpDate');
    insert into public.houseos_signals(id,signal_key,property_id,detected_at,signal_type,polarity,domain,title,summary,severity,confidence,status,standard_id,subject_type,subject_id,first_observed_at,last_observed_at,occurrence_count,evidence_json,source_json,metrics_json)
    values(v_id,v_key,p_property_id,v_now,'ANOMALY','RISK',v_standard.domain,v_issue->>'title',
     'Unverified reported allegation. '||(v_issue->>'nextAction'),v_issue->>'severity',null,'WATCHING',v_standard.id,'REVIEW_EVIDENCE',v_source_id::text,v_now,v_now,1,
     jsonb_build_array(jsonb_build_object('sourceId',v_source_id,'start',strpos(v_source->>'text',v_issue->>'evidence')-1,'length',length(v_issue->>'evidence'))),
     jsonb_build_array(jsonb_build_object('sourceId',v_source_id)),jsonb_build_object('manual',v_meta));
    insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,signal_id,standard_id,payload_json)
    values(gen_random_uuid(),v_now,p_property_id,'MANUAL_SIGNAL_REGISTERED','HOUSE_OS',v_source_id::text,'MANUAL_SIGNAL',v_id::text,p_actor->>'actorName',v_operation::text,v_id,v_standard.id,
     jsonb_build_object('actor',p_actor,'humanAttribution',jsonb_build_object('recordedBy',p_actor),'fromStatus',null,'toStatus','WATCHING','revision',1,'sourceId',v_source_id,
      'responsibleFunction',v_issue->>'responsibleFunction','nextAction',v_issue->>'nextAction','followUpDate',v_issue->'followUpDate'));
    v_created:=v_created+1;
   end if;
   if not v_ids @> jsonb_build_array(v_id) then v_ids:=v_ids||jsonb_build_array(v_id); end if;
  end loop;
  v_result:=jsonb_build_object('signalIds',v_ids,'sourceId',v_source_id,'created',v_created,'duplicates',v_duplicates);
 elsif p_command->>'action'='UPDATE' then
  select * into v_signal from public.houseos_signals where id=(p_command->>'signalId')::uuid and property_id=p_property_id for update;
  if not found or v_signal.signal_key not like 'manual-review:%'
   or (v_signal.metrics_json->'manual'->>'schemaVersion') is distinct from '1'
   or coalesce((v_signal.metrics_json->'manual'->>'revision')::integer,0)<1
   then raise exception using errcode='42501',message='Only manual signals in Apapacho can be updated here.'; end if;
  v_meta:=v_signal.metrics_json->'manual';
  perform 1 from public.houseos_operational_events where id=(v_meta->>'sourceId')::uuid
   and property_id=p_property_id and entity_type='MANUAL_SIGNAL_SOURCE' for share;
  if not found then raise exception using errcode='22023',message='Original source evidence is unavailable; no signal update was saved.'; end if;
  v_mutation:=encode(sha256(convert_to((p_command-'operationId'-'expectedRevision')::text,'UTF8')),'hex');
  if v_meta->>'lastMutationHash'=v_mutation and v_meta->>'lastMutationActor'=p_actor->>'actorUserId' then
   v_result:=jsonb_build_object('signalIds',jsonb_build_array(v_signal.id),'unchanged',true);
  else
   v_revision:=(v_meta->>'revision')::integer;
   if v_revision<>(p_command->>'expectedRevision')::integer then raise exception using errcode='P0001',message='This signal changed elsewhere. Your notes were not saved; review the latest revision.'; end if;
   v_status:=p_command->>'status';v_note:=btrim(p_command->>'note');
   if not coalesce(v_status in ('WATCHING','ACTIVE','RESOLVED','DISMISSED') and length(v_note) between 1 and 4000
    and length(btrim(p_command->>'nextAction')) between 1 and 4000,false)
   then raise exception using errcode='22023',message='A valid status, investigation note and next action are required.'; end if;
   if p_command ? 'responsibleFunction' and not coalesce(length(btrim(p_command->>'responsibleFunction')) between 1 and 160,false)
    then raise exception using errcode='22023',message='A valid responsible function is required.'; end if;
   if v_signal.status in ('RESOLVED','DISMISSED') and (v_status<>'WATCHING' or nullif(btrim(p_command->>'reason'),'') is null)
    then raise exception using errcode='22023',message='Reopen the closed signal to WATCHING with a recorded reason.'; end if;
   if v_signal.status='WATCHING' and v_status='RESOLVED' then raise exception using errcode='22023',message='Confirm work as ACTIVE before resolving.'; end if;
   if v_status='RESOLVED' and (nullif(btrim(p_command->>'actionTaken'),'') is null or nullif(btrim(p_command->>'verificationEvidence'),'') is null or p_command->>'verified' is distinct from 'true')
    then raise exception using errcode='22023',message='Resolution requires completed action, verification evidence and explicit human verification.'; end if;
   if v_status='DISMISSED' and nullif(btrim(p_command->>'reason'),'') is null
    then raise exception using errcode='22023',message='Dismissal requires a recorded reason.'; end if;
   v_meta:=v_meta||jsonb_build_object('revision',v_revision+1,'nextAction',p_command->>'nextAction','followUpDate',p_command->'followUpDate',
    'responsibleFunction',coalesce(p_command->>'responsibleFunction',v_meta->>'responsibleFunction'),'lastMutationHash',v_mutation,'lastMutationActor',p_actor->>'actorUserId');
   update public.houseos_signals set status=v_status,metrics_json=jsonb_set(metrics_json,'{manual}',v_meta),
    resolved_at=case when v_status in ('RESOLVED','DISMISSED') then v_now else null end,
    resolution_json=case when v_status='RESOLVED' then jsonb_build_object('actionTaken',p_command->>'actionTaken','evidence',p_command->>'verificationEvidence','verifiedAt',v_now,'verifiedBy',p_actor)
     when v_status='DISMISSED' then jsonb_build_object('reason',p_command->>'reason','reviewedAt',v_now,'reviewedBy',p_actor) else '{}'::jsonb end,updated_at=v_now
    where id=v_signal.id;
   v_payload:=jsonb_build_object('actor',p_actor,'humanAttribution',jsonb_build_object('updatedBy',p_actor),'fromStatus',v_signal.status,'toStatus',v_status,'revision',v_revision+1,
    'note',v_note,'actionTaken',p_command->>'actionTaken','verificationEvidence',p_command->>'verificationEvidence','verified',p_command->'verified','reason',p_command->>'reason','nextAction',p_command->>'nextAction','followUpDate',p_command->'followUpDate',
    'previousResponsibleFunction',v_signal.metrics_json->'manual'->>'responsibleFunction','responsibleFunction',v_meta->>'responsibleFunction');
   insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,signal_id,standard_id,payload_json)
   values(gen_random_uuid(),v_now,p_property_id,'MANUAL_SIGNAL_UPDATED','HOUSE_OS',v_meta->>'sourceId','MANUAL_SIGNAL',v_signal.id::text,p_actor->>'actorName',v_operation::text,v_signal.id,v_signal.standard_id,v_payload);
   v_result:=jsonb_build_object('signalIds',jsonb_build_array(v_signal.id),'revision',v_revision+1);
  end if;
 else raise exception using errcode='22023',message='Unknown manual signal action.';
 end if;
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,correlation_id,payload_json)
 values(v_operation,v_now,p_property_id,'MANUAL_SIGNAL_COMMAND_RECORDED','HOUSE_OS','MANUAL_SIGNAL_COMMAND',v_operation::text,p_actor->>'actorName',v_operation::text,jsonb_build_object('actor',p_actor,'commandHash',v_hash,'result',v_result));
 return v_result;
end;
$$;
revoke all on function public.houseos_operate_manual_signal(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.houseos_operate_manual_signal(text,jsonb,jsonb) to service_role;
commit;
