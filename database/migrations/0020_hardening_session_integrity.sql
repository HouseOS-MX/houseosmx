-- Local hardening candidate. Requires explicit schema approval before any Production rollout.
-- Invalidation and credential-checked creation share the user-row lock, preventing reset/login races.
create or replace function public.houseos_invalidate_credential_sessions()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
 if old.pin_hash is distinct from new.pin_hash or old.pin_salt is distinct from new.pin_salt
    or old.active is distinct from new.active or old.role is distinct from new.role then
  delete from public.houseos_sessions where user_id=new.id;
 end if;
 return new;
end;$$;
revoke all on function public.houseos_invalidate_credential_sessions() from public, anon, authenticated;
drop trigger if exists houseos_credential_sessions_invalidated on public.houseos_users;
create trigger houseos_credential_sessions_invalidated after update of pin_hash,pin_salt,active,role
 on public.houseos_users for each row execute function public.houseos_invalidate_credential_sessions();

-- Versioned separately from the unmerged account-command RPC already present on shared Preview.
create or replace function public.houseos_create_verified_session_v2(
 p_user_id uuid,p_expected_pin_hash text,p_session_id uuid,p_token_hash text,p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.houseos_users%rowtype;
begin
 select * into u from public.houseos_users where id=p_user_id for update;
 if not found or not u.active or u.pin_hash is distinct from p_expected_pin_hash then
  return jsonb_build_object('ok',false);
 end if;
 if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_expires_at is null
    or p_expires_at<=now() or p_expires_at>now()+interval '8 days' then raise exception 'Invalid session'; end if;
 insert into public.houseos_sessions(id,token_hash,user_id,expires_at,created_at)
 values(p_session_id,p_token_hash,p_user_id,p_expires_at,now());
 return jsonb_build_object('ok',true,'user',jsonb_build_object('id',u.id,'userCode',u.user_code,
  'displayName',u.display_name::text,'role',u.role,'active',u.active,'createdAt',u.created_at));
end;$$;
revoke all on function public.houseos_create_verified_session_v2(uuid,text,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.houseos_create_verified_session_v2(uuid,text,uuid,text,timestamptz) to service_role;
