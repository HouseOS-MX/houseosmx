-- H1B PROPOSED ONLY. Apply only after separate Production approval.
-- No data rewrite: the archive stays in the existing canonical JSON document.
-- Preserve the established transaction locks, CAS, durable events and ACL.
begin;
-- Release precondition: House writers and the rollover scheduler are quiesced
-- and in-flight calls have drained. A table lock alone cannot invalidate an
-- already-running old function body. No quiescence is performed by this file.
lock table public.houseos_shared_documents in access exclusive mode;
do $$ begin
 if md5(pg_get_functiondef('public.houseos_commit_shared_documents(jsonb,jsonb,text)'::regprocedure)) <> 'ed06b7ae670855b40f25b3038c88757c'
 or md5(pg_get_functiondef('public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure)) <> '1c64d334ec02d451baa59bfb3f93771f'
 or has_function_privilege('anon','public.houseos_commit_shared_documents(jsonb,jsonb,text)','EXECUTE')
 or has_function_privilege('anon','public.houseos_save_shared_document(text,jsonb,bigint,text)','EXECUTE')
 or has_function_privilege('authenticated','public.houseos_save_shared_document(text,jsonb,bigint,text)','EXECUTE')
 or has_function_privilege('authenticated','public.houseos_commit_shared_documents(jsonb,jsonb,text)','EXECUTE') then
  raise exception 'H1B transaction definition or server-only ACL differs from the reviewed baseline';
 end if;
 if to_regprocedure('public.houseos_get_operational_house()') is not null or to_regprocedure('public.houseos_get_development_archive(integer,integer,integer)') is not null then
  raise exception 'H1B read functions already exist; inspect migration state before proceeding';
 end if;
end; $$;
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

-- Stable read-only RPC: projection happens in PostgreSQL, before HTTP transport.
create or replace function public.houseos_get_operational_house()
returns jsonb language sql stable security definer set search_path=pg_catalog,public
as $$
 select jsonb_build_object('scope',scope,'revision',revision,
  'state',state_json-'developmentTaskArchive','updatedAt',updated_at,'updatedBy',updated_by)
 from public.houseos_shared_documents where scope='house';
$$;

-- One archived day, at most 25 snapshots and 256 KiB per request. No read barrier
-- or rollover is invoked. Revision lets the caller detect an intervening append.
create or replace function public.houseos_get_development_archive(p_entry integer,p_offset integer,p_limit integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare r public.houseos_shared_documents%rowtype; a jsonb; entry jsonb; result jsonb;
begin
 if p_entry is null or p_entry<0 or p_offset is null or p_offset<0 or p_limit is null or p_limit<1 or p_limit>25 then raise exception 'Invalid archive page'; end if;
 select * into r from public.houseos_shared_documents where scope='house';
 a:=coalesce(r.state_json->'developmentTaskArchive','[]'::jsonb); entry:=a->p_entry;
 result:=jsonb_build_object('revision',coalesce(r.revision,0),'entryCount',jsonb_array_length(a),'entryIndex',p_entry,
  'operatingDate',entry->'operatingDate','archivedAt',entry->'archivedAt',
  'taskCount',coalesce(jsonb_array_length(entry->'tasks'),0),'offset',p_offset,
  'tasks',coalesce((select jsonb_agg(value order by ord) from jsonb_array_elements(coalesce(entry->'tasks','[]'::jsonb)) with ordinality t(value,ord) where ord>p_offset and ord<=p_offset::bigint+p_limit),'[]'::jsonb));
 if octet_length(result::text)>262144 then raise exception 'Archive page exceeds 256 KiB; request fewer tasks'; end if;
 return result;
end;
$$;

-- Existing mutation RPC ACL is retained by CREATE OR REPLACE. New reads are
-- server-only; application SYSTEM_MEMORY + property authorization remains required.
revoke all on function public.houseos_get_operational_house() from public,anon,authenticated;
revoke all on function public.houseos_get_development_archive(integer,integer,integer) from public,anon,authenticated;
grant execute on function public.houseos_get_operational_house() to service_role;
grant execute on function public.houseos_get_development_archive(integer,integer,integer) to service_role;
notify pgrst,'reload schema';
commit;
