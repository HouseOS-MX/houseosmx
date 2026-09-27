-- Package A: enforce least-privilege access to managed House Physics storage.
revoke all privileges on table public.houseos_physics_proposition_versions from service_role;
grant select, insert, update on table public.houseos_physics_proposition_versions to service_role;

revoke all privileges on table public.houseos_physics_evidence_classifications from service_role;
grant select, insert on table public.houseos_physics_evidence_classifications to service_role;

revoke all privileges on table public.houseos_physics_proposition_versions from anon, authenticated;
revoke all privileges on table public.houseos_physics_evidence_classifications from anon, authenticated;
