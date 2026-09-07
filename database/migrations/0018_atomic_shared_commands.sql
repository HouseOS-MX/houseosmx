-- AV-015/020: state, response clocks and semantic events commit or fail together.
-- Additive; no historical state rewrite. Requires 0002, 0006 and 0017.
create or replace function public.houseos_journal_shared_revision()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,payload_json)
 values(gen_random_uuid(),new.updated_at,'8335835769864192','SHARED_DOCUMENT_COMMITTED','HOUSE_OS_STORAGE',new.scope,'SHARED_DOCUMENT',new.scope,new.updated_by,
 jsonb_build_object('beforeRevision',case when tg_op='INSERT' then 0 else old.revision end,'afterRevision',new.revision));
 return new;
end;$$;
revoke all on function public.houseos_journal_shared_revision() from public, anon, authenticated;
drop trigger if exists houseos_shared_revision_journal on public.houseos_shared_documents;
create trigger houseos_shared_revision_journal after insert or update on public.houseos_shared_documents
for each row execute function public.houseos_journal_shared_revision();

create or replace function public.houseos_commit_shared_documents(p_writes jsonb,p_events jsonb,p_updated_by text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
 w jsonb; e jsonb; r public.houseos_shared_documents%rowtype;
 expected bigint; rev bigint; exists_row boolean; stamp timestamptz := clock_timestamp();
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
   return jsonb_build_object('ok',false,'conflictScope',w->>'scope','current',case when exists_row then jsonb_build_object('scope',r.scope,'revision',r.revision,'state',r.state_json,'updatedAt',r.updated_at,'updatedBy',r.updated_by) else null end);
  end if;
 end loop;
 for w in select value from jsonb_array_elements(p_writes) loop
  if w->'assertOnly'='true'::jsonb then continue; end if;
  rev:=(w->>'expectedRevision')::bigint+1;
  insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by)
  values(w->>'scope',rev,w->'state',stamp,p_updated_by)
  on conflict(scope) do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
  documents:=documents||jsonb_build_array(jsonb_build_object('scope',w->>'scope','revision',rev,'state',w->'state','updatedAt',stamp,'updatedBy',p_updated_by));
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
end;$$;
revoke all on function public.houseos_commit_shared_documents(jsonb,jsonb,text) from public, anon, authenticated;
grant execute on function public.houseos_commit_shared_documents(jsonb,jsonb,text) to service_role;

-- Old application versions retain their existing RPC signature. They acquire
-- identical locks and receive a durable revision receipt under the new schema.
create or replace function public.houseos_save_shared_document(p_scope text,p_state jsonb,p_expected_revision bigint,p_updated_by text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare result jsonb;
begin
 result:=public.houseos_commit_shared_documents(jsonb_build_array(jsonb_build_object('scope',p_scope,'state',p_state,'expectedRevision',p_expected_revision)),'[]'::jsonb,p_updated_by);
 if not (result->>'ok')::boolean then return jsonb_build_object('ok',false,'current',result->'current'); end if;
 return jsonb_build_object('ok',true,'document',result->'documents'->0);
end;$$;
revoke all on function public.houseos_save_shared_document(text,jsonb,bigint,text) from public, anon, authenticated;
grant execute on function public.houseos_save_shared_document(text,jsonb,bigint,text) to service_role;
