-- Read-only captured public function definitions; no operational records.
-- Captured baseline: abdea255427fa5ebb23a2910327b9d1eb65bfb7d.
CREATE OR REPLACE FUNCTION public.houseos_commit_shared_documents(p_writes jsonb, p_events jsonb, p_updated_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 w jsonb; e jsonb; r public.houseos_shared_documents%rowtype;
 expected bigint; rev bigint; exists_row boolean; stamp timestamptz := clock_timestamp();
 next_state jsonb; prior_state jsonb; mode text;
 documents jsonb := '[]'::jsonb;
begin
 if p_updated_by is null or btrim(p_updated_by)='' or jsonb_typeof(p_writes) is distinct from 'array' then
  raise exception 'Writer and shared writes are required';
 end if;
 if jsonb_array_length(p_writes)<1 or jsonb_array_length(p_writes)>32 then raise exception 'Expected 1-32 shared writes'; end if;
 if p_events is null then p_events:='[]'::jsonb; end if;
 if jsonb_typeof(p_events)<>'array' or jsonb_array_length(p_events)>500 then raise exception 'Invalid event batch'; end if;
 if (select count(distinct value->>'scope') from jsonb_array_elements(p_writes)) <> jsonb_array_length(p_writes) then raise exception 'Duplicate or missing scope'; end if;
 for w in select value from jsonb_array_elements(p_writes) order by value->>'scope' loop
  if jsonb_typeof(w->'scope') is distinct from 'string' or btrim(w->>'scope')='' or length(w->>'scope')>500 or
     jsonb_typeof(w->'expectedRevision') is distinct from 'number' or (w->>'expectedRevision') !~ '^[0-9]+$' or
     (w->>'expectedRevision')::numeric>9007199254740991 or
     ((w->'assertOnly' is distinct from 'true'::jsonb) and (not(w?'state') or w->'state'='null'::jsonb)) then raise exception 'Invalid shared write'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(w->>'scope',0));
 end loop;
 if not exists(select 1 from jsonb_array_elements(p_writes) x where x->'assertOnly' is distinct from 'true'::jsonb) then raise exception 'At least one mutation is required'; end if;
 -- Hold all locks and check all revisions before performing the first write.
 for w in select value from jsonb_array_elements(p_writes) loop
  select * into r from public.houseos_shared_documents where scope=w->>'scope' for update;
  exists_row:=found;rev:=case when exists_row then r.revision else 0 end;expected:=(w->>'expectedRevision')::bigint;
  if rev<>expected then
   return jsonb_build_object('ok',false,'conflictScope',w->>'scope','current',case when exists_row then jsonb_build_object('scope',r.scope,'revision',r.revision,'state',case when r.scope='house' then r.state_json-'developmentTaskArchive' else r.state_json end,'updatedAt',r.updated_at,'updatedBy',r.updated_by) else null end);
  end if;
 end loop;
 for w in select value from jsonb_array_elements(p_writes) loop
  if w->'assertOnly'='true'::jsonb then continue; end if;
  rev:=(w->>'expectedRevision')::bigint+1;
  next_state:=w->'state';
  if w->>'scope'='house' then
   if jsonb_typeof(next_state) is distinct from 'object' then raise exception 'House state must be an object'; end if;
   select state_json into prior_state from public.houseos_shared_documents where scope='house';
   next_state:=(next_state-'developmentTaskArchive')||jsonb_build_object('developmentTaskArchive',coalesce(prior_state->'developmentTaskArchive','[]'::jsonb));
   if (next_state->>'operatingDate') < (prior_state->>'operatingDate') then raise exception 'House operating date cannot move backwards'; end if;
   if (next_state->>'operatingDate') > (prior_state->>'operatingDate') then
    if next_state->>'operatingDate' <> to_char(timezone('America/Mexico_City',stamp)-interval '7 hours','YYYY-MM-DD') then
     raise exception 'House rollover must target the current operating day';
    end if;
    select state_json->>'mode' into mode from public.houseos_shared_documents where scope='operating-mode';
    if mode is null or mode not in ('DEVELOPMENT','PILOT','LIVE') then mode:='DEVELOPMENT'; end if;
    if mode='DEVELOPMENT' and jsonb_array_length(coalesce(prior_state->'tasks','[]'::jsonb))>0 then
     if next_state->'tasks' is distinct from '[]'::jsonb then raise exception 'DEVELOPMENT rollover must archive the canonical tasks before clearing the active day'; end if;
     next_state:=jsonb_set(next_state,'{developmentTaskArchive}',jsonb_build_array(jsonb_build_object(
      'operatingDate',prior_state->>'operatingDate','archivedAt',to_char(timezone('UTC',stamp),'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'tasks',prior_state->'tasks'
     ))||coalesce(prior_state->'developmentTaskArchive','[]'::jsonb));
    end if;
   end if;
  end if;
  insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by)
  values(w->>'scope',rev,next_state,stamp,p_updated_by)
  on conflict(scope) do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
  documents:=documents||jsonb_build_array(jsonb_build_object('scope',w->>'scope','revision',rev,'state',case when w->>'scope'='house' then next_state-'developmentTaskArchive' else next_state end,'updatedAt',stamp,'updatedBy',p_updated_by));
 end loop;
 for e in select value from jsonb_array_elements(p_events) loop
  if jsonb_typeof(e->'payload') is distinct from 'object' or
     nullif(e->>'propertyId','') is null or nullif(e->>'eventType','') is null or nullif(e->>'source','') is null or
     nullif(e->>'entityType','') is null or nullif(e->>'entityId','') is null or nullif(e->>'actor','') is null then
   raise exception 'Invalid durable event';
  end if;
  insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,person_id,actor,correlation_id,payload_json)
  values((e->>'id')::uuid,(e->>'occurredAt')::timestamptz,e->>'propertyId',e->>'eventType',e->>'source',e->>'sourceRef',e->>'entityType',e->>'entityId',nullif(e->>'requirementId','')::uuid,e->>'personId',e->>'actor',e->>'correlationId',e->'payload');
 end loop;
 return jsonb_build_object('ok',true,'documents',documents);
end;$function$;

CREATE OR REPLACE FUNCTION public.houseos_save_shared_document(p_scope text, p_state jsonb, p_expected_revision bigint, p_updated_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare result jsonb;
begin
 result:=public.houseos_commit_shared_documents(jsonb_build_array(jsonb_build_object('scope',p_scope,'state',p_state,'expectedRevision',p_expected_revision)),'[]'::jsonb,p_updated_by);
 if not (result->>'ok')::boolean then return jsonb_build_object('ok',false,'current',result->'current'); end if;
 return jsonb_build_object('ok',true,'document',result->'documents'->0);
end;$function$;

CREATE OR REPLACE FUNCTION public.houseos_guard_capacity_commissioning_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare controls jsonb;c jsonb;prior jsonb;replacement jsonb;
begin
 if old.scope<>'capacity-control-ledger-v1' then if tg_op='DELETE' then return old;else return new;end if;end if;
 -- Capacity precedes lifecycle in the same shared-document admission order.
 perform pg_advisory_xact_lock(hashtextextended('requirement-lifecycle-v1',0));
 select state_json->'controls' into controls from public.houseos_shared_documents where scope='requirement-lifecycle-v1' for share;
 for c in select value from jsonb_each(coalesce(controls,'{}'::jsonb)) where value->>'statusOverride'='CANCELLED' and value->'commissioningHistory'->>'kind'='COMMISSIONING_HISTORY' loop
  select value into prior from jsonb_array_elements(old.state_json->'records') where value->>'id'=c->'commissioningHistory'->>'controlId';
  if prior is null then continue;end if;
  if tg_op='DELETE' then raise exception 'Commissioning capacity history and source backing must be retained' using errcode='40001';end if;
  select value into replacement from jsonb_array_elements(new.state_json->'records') where value->>'id'=c->'commissioningHistory'->>'controlId';
  if prior is distinct from replacement then raise exception 'Commissioning capacity history must be retained unchanged; use a current control cycle' using errcode='40001';end if;
 end loop;
 if tg_op='DELETE' then return old;else return new;end if;
end;$function$;

CREATE OR REPLACE FUNCTION public.houseos_guard_case_commissioning_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare prior_cases jsonb;next_cases jsonb;g jsonb;prior jsonb;metadata jsonb;prior_by_id jsonb;restore_metadata jsonb:='{}'::jsonb;restored jsonb;
begin
 if tg_op='INSERT' then
  if new.scope<>'house' then return new;end if;
  -- Shared CAS compares with canonical history before ON CONFLICT runs.
  select case when jsonb_typeof(state_json->'guestCases')='array' then state_json->'guestCases' else '[]'::jsonb end into prior_cases from public.houseos_shared_documents where scope='house' for update;
  prior_cases:=coalesce(prior_cases,'[]'::jsonb);
 else if old.scope<>'house' then if tg_op='DELETE' then return old;else return new;end if;end if;
  prior_cases:=case when jsonb_typeof(old.state_json->'guestCases')='array' then old.state_json->'guestCases' else '[]'::jsonb end;
 end if;
 if tg_op='DELETE' then
  if exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null) then raise exception 'Commissioning cases and their history must be retained' using errcode='40001';end if;return old;
 end if;
 next_cases:=case when jsonb_typeof(new.state_json->'guestCases')='array' then new.state_json->'guestCases' else '[]'::jsonb end;
 if not exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null)
  and not exists(select 1 from jsonb_array_elements(next_cases)c where c->'commissioningDisposition' is not null) then return new;end if;
 if (select count(*)<>count(distinct c->>'id') or count(*)<>count(c->>'id') from jsonb_array_elements(next_cases)c) then raise exception 'Case identity is ambiguous; commissioning history retained' using errcode='40001';end if;
 -- A keyed lookup must never pick one of two ambiguous canonical identities.
 if (select count(*)<>count(distinct c->>'id') or count(*)<>count(c->>'id') from jsonb_array_elements(prior_cases)c) then raise exception 'Canonical case identity is ambiguous; commissioning history retained' using errcode='40001';end if;
 select coalesce(jsonb_object_agg(c->>'id',c),'{}'::jsonb) into prior_by_id from jsonb_array_elements(prior_cases)c;
 if exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null and not exists(select 1 from jsonb_array_elements(next_cases)n where n->>'id'=c->>'id')) then raise exception 'Commissioning cases and references must be retained' using errcode='40001';end if;
 for g in select value from jsonb_array_elements(next_cases) loop
  prior:=prior_by_id->(g->>'id');
  metadata:=g->'commissioningDisposition';
  if prior->'commissioningDisposition' is not null then
   if metadata is null or metadata='null'::jsonb then restore_metadata:=restore_metadata||jsonb_build_object(g->>'id',prior->'commissioningDisposition');
   elsif metadata is distinct from prior->'commissioningDisposition' then raise exception 'Commissioning history is server-owned and immutable' using errcode='42501';end if;
  elsif metadata is not null then
   if prior is null or g-'commissioningDisposition' is distinct from prior or metadata->>'originalCaseFingerprint' is distinct from md5(prior::text)
    or not exists(select 1 from public.houseos_operational_events e,jsonb_array_elements(e.payload_json->'caseDispositions')d
      where e.id=case when metadata->>'requestId'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (metadata->>'requestId')::uuid end
       and e.property_id=metadata->>'propertyId' and e.event_type='COMMISSIONING_HISTORY'
       and e.xmin::text=mod(pg_current_xact_id()::text::numeric,4294967296)::text
       and d->>'caseId'=g->>'id' and d->'disposition'=metadata) then
    raise exception 'Commissioning disposition requires its exact atomic Owner receipt' using errcode='42501';
   end if;
  end if;
 end loop;
 -- Ordinary and first-disposition writes already contain the correct array.
 -- Rebuild once, in original order, only when an old client omitted metadata.
 if restore_metadata<>'{}'::jsonb then
  select jsonb_agg(case when restore_metadata?(c->>'id') then c||jsonb_build_object('commissioningDisposition',restore_metadata->(c->>'id')) else c end order by ord)
   into restored from jsonb_array_elements(next_cases)with ordinality x(c,ord);
  new.state_json:=jsonb_set(new.state_json,'{guestCases}',restored);
 end if;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION public.houseos_preserve_commissioning_baseline()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare prior jsonb;incoming jsonb;request_id uuid;
begin
 if tg_op='UPDATE' and old.scope='commissioning-reset-v1:8335835769864192' and new.scope is distinct from old.scope and old.state_json->'baseline' is not null then
  raise exception 'Baseline scope must be retained' using errcode='40001';end if;
 if (case when tg_op='DELETE' then old.scope else new.scope end)<>'commissioning-reset-v1:8335835769864192' then
  if tg_op='DELETE' then return old;else return new;end if;
 end if;
 if tg_op='INSERT' then select state_json into prior from public.houseos_shared_documents where scope=new.scope for update;else prior:=old.state_json;end if;
 if tg_op='DELETE' then if prior->'baseline' is not null then raise exception 'Baseline and receipts must be retained' using errcode='40001';end if;return old;end if;
 incoming:=new.state_json;
 if prior->'baseline' is null and incoming->'baseline' is null or prior=incoming then return new;end if;
 if not coalesce(incoming->'baseline'->>'requestId'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) then raise exception 'Baseline is server-owned; re-read canonical state' using errcode='40001';end if;
 request_id:=(incoming->'baseline'->>'requestId')::uuid;
 if not exists(select 1 from public.houseos_operational_events e where e.id=request_id and e.property_id='8335835769864192'
  and e.event_type='COMMISSIONING_RESET' and e.payload_json->>'operation'='BASELINE_RETIREMENT'
  and e.payload_json->>'baselineDocumentHash'=md5(incoming::text)
  and e.xmin::text=mod(pg_current_xact_id()::text::numeric,4294967296)::text) then
  raise exception 'Baseline change requires its exact atomic Owner receipt' using errcode='42501';end if;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION public.houseos_journal_shared_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,payload_json)
 values(gen_random_uuid(),new.updated_at,'8335835769864192','SHARED_DOCUMENT_COMMITTED','HOUSE_OS_STORAGE',new.scope,'SHARED_DOCUMENT',new.scope,new.updated_by,
 jsonb_build_object('beforeRevision',case when tg_op='INSERT' then 0 else old.revision end,'afterRevision',new.revision));
 return new;
end;$function$;

