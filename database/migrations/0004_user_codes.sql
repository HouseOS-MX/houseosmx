-- House OS current login codes. Only an actual legacy schema initialization
-- may backfill. Re-running this file must preserve intentionally released NULLs.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = current_schema() and table_name = 'houseos_users'
      and column_name = 'user_code'
  ) then
    alter table houseos_users add column user_code text;
    with ranked as (
      select id, row_number() over (order by created_at asc, id asc) as rn
      from houseos_users
    )
    update houseos_users u
    set user_code = lpad(r.rn::text, 2, '0')
    from ranked r
    where u.id = r.id and r.rn between 1 and 99;
  end if;
end $$;

create unique index if not exists houseos_users_user_code_uq
  on houseos_users(user_code) where user_code is not null;

do $$
begin
  alter table houseos_users
    add constraint houseos_users_user_code_format
    check (user_code is null or (user_code ~ '^[0-9]{2}$' and user_code <> '00'));
exception when duplicate_object then null;
end $$;
