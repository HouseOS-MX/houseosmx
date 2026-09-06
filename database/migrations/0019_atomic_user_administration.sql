-- AV-014/031: compare the entire authorization snapshot under one account lock.
-- Requires 0004 user codes and 0018 multi-document commands. Service-only RPCs.
create or replace function public.houseos_commit_user_command(p_command jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
 current_users jsonb; access_row public.houseos_shared_documents%rowtype;
 revision bigint; tools_revision bigint; user_row jsonb := p_command->'user'; mode text := p_command->>'mode';
 actor_id uuid := nullif(p_command->>'actorId','')::uuid;
 target_id uuid := (p_command->'user'->>'id')::uuid; next_access jsonb; result jsonb;
begin
 if mode is null or mode not in ('CREATE','UPDATE','BOOTSTRAP') or jsonb_typeof(p_command->'expectedUsers') is distinct from 'array' or
    jsonb_typeof(p_command->'assignment') is distinct from 'object' or
    p_command->'assignment'->>'userId' is distinct from user_row->>'id' then raise exception 'Invalid account command'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('houseos-user-admin-v1',0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('access',0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tools',0));
 select d.revision into tools_revision from public.houseos_shared_documents d where d.scope='tools' for update;
 tools_revision:=coalesce(tools_revision,0);
 -- Lock users too: verified session creation uses a row lock on these records.
 perform 1 from public.houseos_users order by id for update;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'userCode',user_code,'displayName',display_name::text,'role',role,'active',active) order by id),'[]'::jsonb)
 into current_users from public.houseos_users;
 select * into access_row from public.houseos_shared_documents where scope='access' for update;
 revision:=case when found then access_row.revision else 0 end;
 if tools_revision is distinct from (p_command->>'expectedToolsRevision')::bigint or current_users is distinct from p_command->'expectedUsers' or revision is distinct from (p_command->>'expectedAccessRevision')::bigint then
  return jsonb_build_object('ok',false,'error','Accounts or permissions changed. Refresh before retrying.');
 end if;
 if mode='BOOTSTRAP' then
  if jsonb_array_length(current_users)>0 or user_row->>'role'<>'Owner' then return jsonb_build_object('ok',false,'error','Initial setup is no longer valid.'); end if;
 else
  if not exists(select 1 from public.houseos_users where id=actor_id and active) then return jsonb_build_object('ok',false,'error','Acting account is unavailable.'); end if;
 end if;
 if mode='UPDATE' then
  if not exists(select 1 from public.houseos_users where id=target_id) then return jsonb_build_object('ok',false,'error','Target account disappeared.'); end if;
  update public.houseos_users set display_name=user_row->>'displayName',role=user_row->>'role',active=(user_row->>'active')::boolean,
   pin_salt=coalesce(nullif(p_command->>'pinSalt',''),pin_salt),pin_hash=coalesce(nullif(p_command->>'pinHash',''),pin_hash)
  where id=target_id;
  delete from public.houseos_sessions where user_id=target_id;
 else
  if nullif(p_command->>'pinSalt','') is null or nullif(p_command->>'pinHash','') is null then raise exception 'New accounts require credentials'; end if;
  insert into public.houseos_users(id,user_code,display_name,role,active,pin_salt,pin_hash,created_at)
   values(target_id,user_row->>'userCode',user_row->>'displayName',user_row->>'role',(user_row->>'active')::boolean,p_command->>'pinSalt',p_command->>'pinHash',(user_row->>'createdAt')::timestamptz);
 end if;
 next_access:=coalesce(access_row.state_json,'{}'::jsonb)||jsonb_build_object('assignments',coalesce(access_row.state_json->'assignments','{}'::jsonb)||jsonb_build_object(target_id::text,p_command->'assignment'));
 result:=public.houseos_commit_shared_documents(jsonb_build_array(jsonb_build_object('scope','access','state',next_access,'expectedRevision',revision)),jsonb_build_array(jsonb_build_object(
  'id',p_command->>'eventId','occurredAt',p_command->>'at','propertyId','8335835769864192','eventType','USER_'||mode,'source','HOUSE_OS','entityType','USER','entityId',target_id::text,'actor',p_command->>'actorName',
  'payload',jsonb_build_object('actorUserId',actor_id,'targetUserId',target_id,'accessRevision',revision+1,'sessionsRevoked',mode='UPDATE','pinChanged',nullif(p_command->>'pinHash','') is not null))),p_command->>'actorName');
 if not (result->>'ok')::boolean then raise exception 'Account access state conflict'; end if;
 return jsonb_build_object('ok',true);
end;$$;
revoke all on function public.houseos_commit_user_command(jsonb) from public,anon,authenticated;
grant execute on function public.houseos_commit_user_command(jsonb) to service_role;

create or replace function public.houseos_create_verified_session(p_user_id uuid,p_expected_pin_hash text,p_session_id uuid,p_token_hash text,p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.houseos_users%rowtype;
begin
 select * into u from public.houseos_users where id=p_user_id for update;
 if not found or not u.active or u.pin_hash is distinct from p_expected_pin_hash then return jsonb_build_object('ok',false); end if;
 if p_token_hash !~ '^[0-9a-f]{64}$' or p_expires_at<=now() or p_expires_at>now()+interval '8 days' then raise exception 'Invalid session'; end if;
 insert into public.houseos_sessions(id,token_hash,user_id,expires_at,created_at) values(p_session_id,p_token_hash,p_user_id,p_expires_at,now());
 return jsonb_build_object('ok',true,'user',jsonb_build_object('id',u.id,'userCode',u.user_code,'displayName',u.display_name::text,'role',u.role,'active',u.active,'createdAt',u.created_at));
end;$$;
revoke all on function public.houseos_create_verified_session(uuid,text,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.houseos_create_verified_session(uuid,text,uuid,text,timestamptz) to service_role;
