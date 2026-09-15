-- Preserve the existing application permission and last-administrator rules, but bind the
-- entire validated user/access/tools snapshot to one transaction. No automatic command retry.
create or replace function public.houseos_commit_user_update_v1(p_command jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare current_users jsonb; access_row public.houseos_shared_documents%rowtype;
 audit_row public.houseos_shared_documents%rowtype; tools_revision bigint; access_revision bigint;
 target uuid:=(p_command->>'userId')::uuid; result jsonb; next_entries jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('houseos-user-admin-v1',0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('access',0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audit-ledger',0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tools',0));
 perform 1 from public.houseos_users order by id for update;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'userCode',user_code,'displayName',display_name::text,'role',role,'active',active) order by id),'[]'::jsonb) into current_users from public.houseos_users;
 select * into access_row from public.houseos_shared_documents where scope='access' for update;
 access_revision:=coalesce(access_row.revision,0);
 select revision into tools_revision from public.houseos_shared_documents where scope='tools' for update;
 if current_users is distinct from p_command->'expectedUsers' or access_revision is distinct from (p_command->>'accessRevision')::bigint or coalesce(tools_revision,0) is distinct from (p_command->>'toolsRevision')::bigint then
  return jsonb_build_object('ok',false,'error','Accounts or permissions changed. Refresh before retrying.');
 end if;
 if not exists(select 1 from public.houseos_users where id=(p_command->>'actorId')::uuid and active) then return jsonb_build_object('ok',false,'error','Acting account unavailable.');end if;
 update public.houseos_users set
  display_name=case when p_command->'profile'?'displayName' then p_command->'profile'->>'displayName' else display_name end,
  role=case when p_command->'profile'?'role' then p_command->'profile'->>'role' else role end,
  active=case when p_command->'profile'?'active' then (p_command->'profile'->>'active')::boolean else active end,
  pin_hash=coalesce(p_command->>'pinHash',pin_hash),pin_salt=coalesce(p_command->>'pinSalt',pin_salt) where id=target;
 if not found then raise exception 'Target account unavailable';end if;
 if p_command?'assignment' then
  result:=public.houseos_save_shared_document('access',coalesce(access_row.state_json,'{}'::jsonb)||jsonb_build_object('assignments',coalesce(access_row.state_json->'assignments','{}'::jsonb)||jsonb_build_object(target::text,p_command->'assignment'||jsonb_build_object('userId',target,'updatedAt',p_command->'audit'->>'occurredAt','updatedBy',p_command->>'actorName'))),access_revision,p_command->>'actorName');
  if not(result->>'ok')::boolean then raise exception 'Access assignment conflict';end if;
 end if;
 select * into audit_row from public.houseos_shared_documents where scope='audit-ledger' for update;
 select jsonb_agg(value order by ordinal) into next_entries from jsonb_array_elements(jsonb_build_array(p_command->'audit')||coalesce(audit_row.state_json->'entries','[]'::jsonb)) with ordinality as entries(value,ordinal) where ordinal<=2000;
 result:=public.houseos_save_shared_document('audit-ledger',jsonb_build_object('entries',next_entries),coalesce(audit_row.revision,0),p_command->>'actorName');
 if not(result->>'ok')::boolean then raise exception 'Account audit conflict';end if;
 return jsonb_build_object('ok',true);
end;$$;
revoke all on function public.houseos_commit_user_update_v1(jsonb) from public,anon,authenticated;
grant execute on function public.houseos_commit_user_update_v1(jsonb) to service_role;
