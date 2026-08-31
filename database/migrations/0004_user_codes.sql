-- House OS user login codes
alter table houseos_users add column if not exists user_code text;

-- Backfill every existing user deterministically by creation order so suspended
-- profiles keep their identity when reactivated. Code 00 is reserved.
with ranked as (
  select id, row_number() over (order by created_at asc, id asc) as rn
  from houseos_users
  where user_code is null or user_code = ''
)
update houseos_users u
set user_code = lpad(r.rn::text, 2, '0')
from ranked r
where u.id = r.id and r.rn between 1 and 99;

create unique index if not exists houseos_users_user_code_uq
  on houseos_users(user_code)
  where user_code is not null;

do $$
begin
  alter table houseos_users
    add constraint houseos_users_user_code_format
    check (user_code is null or (user_code ~ '^[0-9]{2}$' and user_code <> '00'));
exception when duplicate_object then null;
end $$;
