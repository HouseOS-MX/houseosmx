-- Server-generated patches only. Reuse the installed advisory locks, row revisions,
-- history guards and revision journal. No data migration or client grants.
create function public.houseos_staff_patch_v1(p_scope text, p_revision bigint,
 p_actor text, p_changes jsonb, p_prefix jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 doc public.houseos_shared_documents%rowtype;
 proposed jsonb;
 stamp timestamptz;
begin
 if p_scope is null or p_scope not in ('house','tools') or p_revision is null
  or p_revision not between 1 and 9007199254740990 or nullif(btrim(p_actor),'') is null
  or jsonb_typeof(p_changes) is distinct from 'object' or jsonb_typeof(p_prefix) is distinct from 'array'
  or octet_length(p_changes::text)+octet_length(p_prefix::text)>2600000
  or p_changes ?| array['developmentTaskArchive','auditTrail','cleaningObstructions','operatingDate']
  or (p_scope='tools' and p_prefix<>'[]'::jsonb) then raise exception 'Invalid staff patch'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_scope,0));
 select * into doc from public.houseos_shared_documents where scope=p_scope for update;
 if not found or doc.revision<>p_revision then return jsonb_build_object('ok',false,'conflict',true);end if;
 if jsonb_typeof(doc.state_json) is distinct from 'object' then raise exception 'Invalid source';end if;
 if p_prefix<>'[]'::jsonb then
  if jsonb_typeof(doc.state_json->'auditTrail') is distinct from 'array'
   or exists(select 1 from jsonb_array_elements(p_prefix) e where jsonb_typeof(e->'id') is distinct from 'string' or btrim(e->>'id')='')
   or (select count(distinct e->>'id') from jsonb_array_elements(p_prefix) e)<>jsonb_array_length(p_prefix)
   or exists(select 1 from jsonb_array_elements(doc.state_json->'auditTrail') a
     join jsonb_array_elements(p_prefix) e on e->>'id'=a->>'id') then raise exception 'Ambiguous audit addition';end if;
  p_changes:=p_changes||jsonb_build_object('auditTrail',p_prefix||(doc.state_json->'auditTrail'));
 end if;
 proposed:=doc.state_json||p_changes;
 stamp:=clock_timestamp();
 update public.houseos_shared_documents set state_json=proposed,revision=p_revision+1,updated_by=p_actor,updated_at=stamp
  where scope=p_scope and revision=p_revision returning * into doc;
 if not found or doc.state_json is distinct from proposed or doc.revision<>p_revision+1 then
  raise exception 'Staff patch did not match committed document';end if;
 return jsonb_build_object('ok',true,'exact',true,'scope',doc.scope,'revision',doc.revision,'updatedAt',doc.updated_at,'updatedBy',doc.updated_by);
end;
$$;
revoke all on function public.houseos_staff_patch_v1(text,bigint,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.houseos_staff_patch_v1(text,bigint,text,jsonb,jsonb) to service_role;

create function public.houseos_staff_ledger_v1(p_entry jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 doc public.houseos_shared_documents%rowtype;
begin
 if jsonb_typeof(p_entry) is distinct from 'object' or nullif(btrim(p_entry->>'id'),'') is null
  or nullif(btrim(p_entry->>'actor'),'') is null or octet_length(p_entry::text)>1000000 then raise exception 'Invalid audit entry';end if;
 perform pg_advisory_xact_lock(hashtextextended('audit-ledger',0));
 select * into doc from public.houseos_shared_documents where scope='audit-ledger' for update;
 if not found then return jsonb_build_object('missing',true);end if;
 if jsonb_typeof(doc.state_json->'entries') is distinct from 'array' or
  exists(select 1 from jsonb_array_elements(doc.state_json->'entries') e where e->>'id'=p_entry->>'id') then
  raise exception 'Invalid or duplicate audit entry';end if;
 update public.houseos_shared_documents set state_json=jsonb_set(state_json,'{entries}',jsonb_build_array(p_entry)||(state_json->'entries')),
  revision=revision+1,updated_by='SYSTEM · audit ledger',updated_at=clock_timestamp()
  where scope='audit-ledger' returning * into doc;
 if not found or doc.state_json->'entries'->0 is distinct from p_entry then raise exception 'Audit entry was not confirmed';end if;
 return jsonb_build_object('ok',true,'id',p_entry->>'id');
end;
$$;
revoke all on function public.houseos_staff_ledger_v1(jsonb) from public,anon,authenticated;
grant execute on function public.houseos_staff_ledger_v1(jsonb) to service_role;

-- Schedule authorization uses personnel, policy, activity and assignment records.
-- Unrelated event plan bodies stay in the locked Tools row.
create function public.houseos_staff_schedule_v1()
returns jsonb language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object('scope',scope,'revision',revision,'updatedAt',updated_at,
 'updatedBy',updated_by,'state',state_json-'eventPlans')
 from public.houseos_shared_documents where scope='tools';
$$;
revoke all on function public.houseos_staff_schedule_v1() from public,anon,authenticated;
grant execute on function public.houseos_staff_schedule_v1() to service_role;
