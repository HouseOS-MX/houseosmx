-- Autonomous House OS operating-day boundary.
-- Supersedes the HTTP reset portion of 0012: the 07:00 rollover itself lives
-- entirely inside Supabase and therefore does not depend on Vercel or a browser.

create or replace function private.houseos_operating_day_rollover()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_target text := to_char(timezone('America/Mexico_City', now()), 'YYYY-MM-DD');
  v_previous text;
  v_state jsonb;
  v_tasks jsonb;
  v_prior_audit jsonb;
  v_audit jsonb;
  v_revision bigint;
  v_now_iso text := to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_clock text := to_char(timezone('America/Mexico_City', now()), 'HH24:MI');
begin
  select state_json, revision
    into v_state, v_revision
    from public.houseos_shared_documents
   where scope='house'
   for update;

  if v_state is null then return false; end if;
  v_previous := v_state->>'operatingDate';
  if v_previous is null or v_previous = v_target then return false; end if;

  select coalesce(jsonb_agg(
    case
      when coalesce(t->>'scheduledDate','') <> ''
       and (t->>'scheduledDate') < v_target
       and coalesce(t->>'dueAt','') not like 'Overdue ·%'
      then jsonb_set(t,'{dueAt}',to_jsonb('Overdue · '||coalesce(t->>'scheduledDate',v_previous)||' · '||coalesce(t->>'dueAt','')))
      else t
    end
  ),'[]'::jsonb)
  into v_tasks
  from jsonb_array_elements(coalesce(v_state->'tasks','[]'::jsonb)) t
  where coalesce(t->>'status','') <> 'VERIFIED';

  select coalesce(jsonb_agg(value order by ord),'[]'::jsonb)
    into v_prior_audit
    from jsonb_array_elements(coalesce(v_state->'auditTrail','[]'::jsonb)) with ordinality a(value,ord)
   where ord <= 249;

  v_audit := jsonb_build_object(
    'id','AU-'||replace(extensions.gen_random_uuid()::text,'-',''),
    'time',v_clock,
    'type','DAY_ROLLOVER',
    'actor','HOUSE OS',
    'record','Operating day '||v_previous||' → '||v_target||' · 07:00 Mexico City boundary · server scheduled',
    'occurredAt',v_now_iso,
    'source','HOUSE_OS',
    'before',jsonb_build_object('operatingDate',v_previous),
    'after',jsonb_build_object('operatingDate',v_target)
  );

  v_state := jsonb_set(v_state,'{operatingDate}',to_jsonb(v_target));
  v_state := jsonb_set(v_state,'{tasks}',v_tasks);
  v_state := jsonb_set(v_state,'{eventItems}','[]'::jsonb);
  v_state := jsonb_set(v_state,'{eventPreflight}','{}'::jsonb);
  v_state := jsonb_set(v_state,'{eventControls}','{}'::jsonb);
  v_state := jsonb_set(v_state,'{standardAudits}','[]'::jsonb);
  v_state := jsonb_set(v_state,'{auditTrail}',jsonb_build_array(v_audit)||v_prior_audit);

  update public.houseos_shared_documents
     set state_json=v_state,
         revision=v_revision+1,
         updated_at=now(),
         updated_by='SYSTEM · 07:00 operating-day rollover'
   where scope='house' and revision=v_revision;

  if not found then raise exception 'House state changed during server rollover'; end if;
  return true;
end;
$$;

revoke all on function private.houseos_operating_day_rollover() from public;

DO $$
declare r record;
begin
  for r in select jobid from cron.job where jobname = 'houseos-operating-day-rollover' loop
    perform cron.unschedule(r.jobid);
  end loop;
  -- Disable the old HTTP morning-cycle job until a permanent Vercel automation
  -- protection bypass is configured for the protected House OS deployment.
  for r in select jobid from cron.job where jobname = 'houseos-morning-cycle' loop
    perform cron.unschedule(r.jobid);
  end loop;
end $$;

select cron.schedule(
  'houseos-operating-day-rollover',
  '0 13 * * *',
  'select private.houseos_operating_day_rollover();'
);
