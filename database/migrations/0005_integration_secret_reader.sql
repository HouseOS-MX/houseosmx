-- Server-only integration secret access.
-- Secret values remain in Supabase Vault and are never committed to the repository.
create or replace function public.houseos_get_integration_secret(p_name text)
returns text
language sql
security definer
set search_path = public, vault
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
  limit 1;
$$;

revoke all on function public.houseos_get_integration_secret(text) from public;
revoke all on function public.houseos_get_integration_secret(text) from anon;
revoke all on function public.houseos_get_integration_secret(text) from authenticated;
grant execute on function public.houseos_get_integration_secret(text) to service_role;
