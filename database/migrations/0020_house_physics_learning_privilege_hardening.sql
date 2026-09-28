-- Package D1: narrow managed learning-candidate storage to its server-only contract.
revoke all privileges on table public.houseos_physics_learning_candidates
  from public, anon, authenticated, service_role;
grant select, insert, update on table public.houseos_physics_learning_candidates
  to service_role;

revoke all privileges on table public.houseos_physics_learning_candidate_events
  from public, anon, authenticated, service_role;
grant select on table public.houseos_physics_learning_candidate_events
  to service_role;

-- These functions are trigger helpers, not Data API RPC surfaces. The triggers
-- remain owned by postgres and continue to invoke them without caller-supplied
-- parameters. The event helper stays SECURITY DEFINER so it alone can append
-- audit events while service_role has read-only event-table access.
alter function public.houseos_validate_physics_learning_candidate()
  set search_path = '';
alter function public.houseos_guard_physics_learning_candidate_update()
  set search_path = '';
alter function public.houseos_physics_learning_no_delete()
  set search_path = '';
alter function public.houseos_append_physics_learning_candidate_event()
  set search_path = '';

revoke all privileges on function public.houseos_validate_physics_learning_candidate()
  from public, anon, authenticated, service_role;
revoke all privileges on function public.houseos_guard_physics_learning_candidate_update()
  from public, anon, authenticated, service_role;
revoke all privileges on function public.houseos_physics_learning_no_delete()
  from public, anon, authenticated, service_role;
revoke all privileges on function public.houseos_append_physics_learning_candidate_event()
  from public, anon, authenticated, service_role;
