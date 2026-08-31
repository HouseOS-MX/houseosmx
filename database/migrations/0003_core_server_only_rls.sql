-- House OS Batch 4: server-only lockdown for normalized core tables
-- Browser roles intentionally receive no policies. All access must flow through
-- trusted House OS server code using the Supabase service role.

alter table public.properties enable row level security;
alter table public.spaces enable row level security;
alter table public.rooms enable row level security;
alter table public.beds enable row level security;
alter table public.profiles enable row level security;
alter table public.property_memberships enable row level security;
alter table public.task_templates enable row level security;
alter table public.tasks enable row level security;
alter table public.task_evidence enable row level security;
alter table public.task_verifications enable row level security;
alter table public.exceptions enable row level security;
alter table public.events enable row level security;
alter table public.event_items enable row level security;
alter table public.expense_categories enable row level security;
alter table public.cash_sources enable row level security;
alter table public.cash_requests enable row level security;
alter table public.cash_movements enable row level security;
alter table public.cash_counts enable row level security;
alter table public.deposits enable row level security;
alter table public.audit_log enable row level security;

revoke all on public.properties from anon, authenticated;
revoke all on public.spaces from anon, authenticated;
revoke all on public.rooms from anon, authenticated;
revoke all on public.beds from anon, authenticated;
revoke all on public.profiles from anon, authenticated;
revoke all on public.property_memberships from anon, authenticated;
revoke all on public.task_templates from anon, authenticated;
revoke all on public.tasks from anon, authenticated;
revoke all on public.task_evidence from anon, authenticated;
revoke all on public.task_verifications from anon, authenticated;
revoke all on public.exceptions from anon, authenticated;
revoke all on public.events from anon, authenticated;
revoke all on public.event_items from anon, authenticated;
revoke all on public.expense_categories from anon, authenticated;
revoke all on public.cash_sources from anon, authenticated;
revoke all on public.cash_requests from anon, authenticated;
revoke all on public.cash_movements from anon, authenticated;
revoke all on public.cash_counts from anon, authenticated;
revoke all on public.deposits from anon, authenticated;
revoke all on public.audit_log from anon, authenticated;

grant select, insert, update, delete on public.properties to service_role;
grant select, insert, update, delete on public.spaces to service_role;
grant select, insert, update, delete on public.rooms to service_role;
grant select, insert, update, delete on public.beds to service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.property_memberships to service_role;
grant select, insert, update, delete on public.task_templates to service_role;
grant select, insert, update, delete on public.tasks to service_role;
grant select, insert, update, delete on public.task_evidence to service_role;
grant select, insert, update, delete on public.task_verifications to service_role;
grant select, insert, update, delete on public.exceptions to service_role;
grant select, insert, update, delete on public.events to service_role;
grant select, insert, update, delete on public.event_items to service_role;
grant select, insert, update, delete on public.expense_categories to service_role;
grant select, insert, update, delete on public.cash_sources to service_role;
grant select, insert, update, delete on public.cash_requests to service_role;
grant select, insert, update, delete on public.cash_movements to service_role;
grant select, insert, update, delete on public.cash_counts to service_role;
grant select, insert, update, delete on public.deposits to service_role;
grant select, insert, update, delete on public.audit_log to service_role;
