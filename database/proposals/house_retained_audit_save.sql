-- PROPOSAL ONLY: requires explicit Production installation approval.
-- Add one server-only transport adapter. Do not change any existing contract,
-- trigger, table, history, ACL or stored record. Rollback: drop this function
-- only after the application has returned to the legacy transport.
begin;
do $$begin
 if md5(pg_get_functiondef('public.houseos_commit_shared_documents(jsonb,jsonb,text)'::regprocedure))<>'7d3fd667037ea6cfd5cfdf274834d09b'
 or md5(pg_get_functiondef('public.houseos_save_shared_document(text,jsonb,bigint,text)'::regprocedure))<>'1c64d334ec02d451baa59bfb3f93771f'
 or md5(pg_get_functiondef('public.houseos_guard_case_commissioning_history()'::regprocedure))<>'9ce8b34e2fc3d22ca5e1620dd83fef32'
 or md5(pg_get_functiondef('public.houseos_journal_shared_revision()'::regprocedure))<>'0bedc08c4966b663db6097f3417004dc' then
  raise exception 'Reviewed House transaction/history contract differs';
 end if;
 if has_function_privilege('anon','public.houseos_save_shared_document(text,jsonb,bigint,text)','EXECUTE')
 or has_function_privilege('authenticated','public.houseos_save_shared_document(text,jsonb,bigint,text)','EXECUTE')
 or has_function_privilege('anon','public.houseos_commit_shared_documents(jsonb,jsonb,text)','EXECUTE')
 or has_function_privilege('authenticated','public.houseos_commit_shared_documents(jsonb,jsonb,text)','EXECUTE') then
  raise exception 'Original backend-only House ACL differs';end if;
 if to_regprocedure('public.houseos_save_house_retaining_audit(jsonb,jsonb,bigint,text)') is not null then raise exception 'Adapter already exists; inspect before proceeding';end if;
 if (select count(*) from pg_trigger where tgrelid='public.houseos_shared_documents'::regclass and not tgisinternal and tgenabled in ('O','A')
  and (tgname,tgfoid) in (('houseos_case_commissioning_history_guard','public.houseos_guard_case_commissioning_history()'::regprocedure),('houseos_shared_revision_journal','public.houseos_journal_shared_revision()'::regprocedure)))<>2 then
  raise exception 'Canonical history guard and revision journal are required';end if;
end$$;

create function public.houseos_save_house_retaining_audit(p_state jsonb,p_audit_additions jsonb,p_expected_revision bigint,p_updated_by text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare h public.houseos_shared_documents%rowtype;audit jsonb;next_state jsonb;result jsonb;
begin
 if p_expected_revision is null or p_expected_revision<1 or p_expected_revision>=9007199254740991
 or p_updated_by is null or btrim(p_updated_by)='' or jsonb_typeof(p_state) is distinct from 'object'
 or p_state ?| array['auditTrail','developmentTaskArchive','cleaningObstructions']
 or jsonb_typeof(p_audit_additions) is distinct from 'object'
 or (select array_agg(key order by key) from jsonb_object_keys(p_audit_additions) key) is distinct from array['prefix','suffix']::text[]
 or jsonb_typeof(p_audit_additions->'prefix') is distinct from 'array' or jsonb_typeof(p_audit_additions->'suffix') is distinct from 'array'
 or octet_length(p_state::text)+octet_length(p_audit_additions::text)>2500000 then raise exception 'Invalid bounded House save';end if;
 -- Same admission lock as the unchanged complete-state writer; the delegated
 -- call reacquires it in the same transaction and retains its final CAS.
 perform pg_advisory_xact_lock(hashtextextended('house',0));
 select * into h from public.houseos_shared_documents where scope='house' for update;
 if not found or h.revision<>p_expected_revision then
  return jsonb_build_object('ok',false,'current',case when h.scope is not null then jsonb_build_object('scope','house','revision',h.revision,'state',h.state_json-'developmentTaskArchive','updatedAt',h.updated_at,'updatedBy',h.updated_by) else null end);
 end if;
 if p_state->'operatingDate' is distinct from h.state_json->'operatingDate' or jsonb_typeof(h.state_json->'auditTrail') is distinct from 'array' then raise exception 'A canonical same-day House audit is required';end if;
 audit:=(p_audit_additions->'prefix')||(h.state_json->'auditTrail')||(p_audit_additions->'suffix');
 if exists(select 1 from jsonb_array_elements(audit) x where jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'id') is distinct from 'string' or x->>'id'='')
 or (select count(*)<>count(distinct x->>'id') from jsonb_array_elements(audit) x) then raise exception 'Ambiguous House audit identity';end if;
 next_state:=p_state||jsonb_build_object('auditTrail',audit);
 result:=public.houseos_save_shared_document('house',next_state,p_expected_revision,p_updated_by);
 -- Preserve the complete legacy result if a trigger ever changes the audit.
 -- Otherwise return the same document without retransmitting this known field.
 if result->'ok'='true'::jsonb and result#>'{document,state,auditTrail}' is not distinct from audit then
  result:=jsonb_set(result,'{document,state}',(result#>'{document,state}')-'auditTrail')||jsonb_build_object('retainedAudit',true);
 end if;
 return result;
end$$;
revoke all on function public.houseos_save_house_retaining_audit(jsonb,jsonb,bigint,text) from public,anon,authenticated;
grant execute on function public.houseos_save_house_retaining_audit(jsonb,jsonb,bigint,text) to service_role;
notify pgrst,'reload schema';
commit;
