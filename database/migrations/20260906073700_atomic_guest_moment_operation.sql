-- Guest Moment requirements, documents, approvals, work and history form one commit.
-- Additive RPC only: no scheduler, external requests, data rewrite or new client access.
create or replace function public.houseos_commit_guest_moment_operation(
 p_writes jsonb,p_events jsonb,p_updated_by text,p_requirements jsonb
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
 w jsonb; q jsonb; r public.houseos_requirements%rowtype;
 expected public.houseos_requirements%rowtype; next_row public.houseos_requirements%rowtype;
 present boolean; result jsonb;
begin
 if jsonb_typeof(p_writes) is distinct from 'array' or jsonb_typeof(p_requirements) is distinct from 'array' then raise exception 'Invalid operation batch'; end if;
 if jsonb_array_length(p_requirements)>128 then raise exception 'Too many requirement dependencies'; end if;
 if (select count(distinct value->>'key') from jsonb_array_elements(p_requirements))<>jsonb_array_length(p_requirements) then raise exception 'Duplicate requirement dependency'; end if;
 -- Match the shared-document RPC lock order, then acquire requirement locks.
 for w in select value from jsonb_array_elements(p_writes) order by value->>'scope' loop
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(w->>'scope',0));
 end loop;
 for q in select value from jsonb_array_elements(p_requirements) order by value->>'key' loop
  if nullif(q->>'key','') is null or not(q?'expected') then raise exception 'Invalid requirement dependency'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('requirement:'||(q->>'key'),0));
  select * into r from public.houseos_requirements where requirement_key=q->>'key' for update;
  present:=found;
  if q->'expected'='null'::jsonb then
   if present then return jsonb_build_object('ok',false,'conflictScope','requirement:'||(q->>'key')); end if;
  else
   if jsonb_typeof(q->'expected')<>'object' then raise exception 'Invalid requirement expectation'; end if;
   expected:=jsonb_populate_record(null::public.houseos_requirements,q->'expected');
   if not present or to_jsonb(r) is distinct from to_jsonb(expected) then
    return jsonb_build_object('ok',false,'conflictScope','requirement:'||(q->>'key'));
   end if;
  end if;
  if q?'state' then
   if jsonb_typeof(q->'state')<>'object' then raise exception 'Invalid requirement state'; end if;
   next_row:=jsonb_populate_record(null::public.houseos_requirements,q->'state');
   if next_row.requirement_key is distinct from q->>'key' or (present and next_row.id is distinct from r.id) then raise exception 'Requirement identity cannot change'; end if;
  end if;
 end loop;
 -- Any later error also rolls back this nested function's document/history writes.
 result:=public.houseos_commit_shared_documents(p_writes,p_events,p_updated_by);
 if not (result->>'ok')::boolean then return result; end if;
 for q in select value from jsonb_array_elements(p_requirements) loop
  if not(q?'state') then continue; end if;
  next_row:=jsonb_populate_record(null::public.houseos_requirements,q->'state');
  insert into public.houseos_requirements select next_row.*
  on conflict(requirement_key) do update set
   observation=excluded.observation,required_outcome=excluded.required_outcome,priority=excluded.priority,
   status=excluded.status,owner_function=excluded.owner_function,assigned_person_id=excluded.assigned_person_id,
   deadline=excluded.deadline,room_id=excluded.room_id,guest_case_id=excluded.guest_case_id,event_id=excluded.event_id,
   maintenance_id=excluded.maintenance_id,related_requirement_ids=excluded.related_requirement_ids,
   policy_json=excluded.policy_json,evidence_ids=excluded.evidence_ids,verification_json=excluded.verification_json,
   updated_at=excluded.updated_at,satisfied_at=excluded.satisfied_at;
 end loop;
 return result;
end;$$;
revoke all on function public.houseos_commit_guest_moment_operation(jsonb,jsonb,text,jsonb) from public, anon, authenticated;
grant execute on function public.houseos_commit_guest_moment_operation(jsonb,jsonb,text,jsonb) to service_role;

