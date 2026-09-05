-- Decision 60: explicit DEVELOPMENT / PILOT / LIVE operating modes.
-- DEVELOPMENT archives test tasks at the operating-day boundary instead of
-- carrying them into the active next day. PILOT and LIVE preserve unresolved
-- obligations using the existing carry-forward behavior.

insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by)
values(
  'operating-mode',
  1,
  jsonb_build_object(
    'propertyId','8335835769864192',
    'mode','DEVELOPMENT',
    'changedAt',to_char(timezone('UTC',now()),'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'changedBy','SYSTEM · Decision 60 migration',
    'reason','House OS is under active development; test operational debt must not carry into live backlog.',
    'history',jsonb_build_array(jsonb_build_object(
      'from',null,
      'to','DEVELOPMENT',
      'changedAt',to_char(timezone('UTC',now()),'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'changedBy','SYSTEM · Decision 60 migration',
      'reason','House OS is under active development; test operational debt must not carry into live backlog.'
    ))
  ),
  now(),
  'SYSTEM · Decision 60 migration'
)
on conflict (scope) do nothing;

create or replace function private.houseos_operating_day_rollover()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_target text := to_char(timezone('America/Mexico_City', now()), 'YYYY-MM-DD');
  v_previous text;
  v_mode text;
  v_state jsonb;
  v_tasks jsonb;
  v_source_tasks jsonb;
  v_prior_archive jsonb;
  v_archive_entry jsonb;
  v_archived_count integer := 0;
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

  select state_json->>'mode'
    into v_mode
    from public.houseos_shared_documents
   where scope='operating-mode';
  v_mode := coalesce(v_mode,'DEVELOPMENT');
  if v_mode not in ('DEVELOPMENT','PILOT','LIVE') then v_mode := 'DEVELOPMENT'; end if;

  v_source_tasks := coalesce(v_state->'tasks','[]'::jsonb);

  if v_mode = 'DEVELOPMENT' then
    v_tasks := '[]'::jsonb;
    v_archived_count := jsonb_array_length(v_source_tasks);
    if v_archived_count > 0 then
      v_prior_archive := coalesce(v_state->'developmentTaskArchive','[]'::jsonb);
      v_archive_entry := jsonb_build_object(
        'operatingDate',v_previous,
        'archivedAt',v_now_iso,
        'tasks',v_source_tasks
      );
      v_state := jsonb_set(v_state,'{developmentTaskArchive}',jsonb_build_array(v_archive_entry)||v_prior_archive);
    end if;
  else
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
    from jsonb_array_elements(v_source_tasks) t
    where coalesce(t->>'status','') <> 'VERIFIED';
  end if;

  select coalesce(jsonb_agg(value order by ord),'[]'::jsonb)
    into v_prior_audit
    from jsonb_array_elements(coalesce(v_state->'auditTrail','[]'::jsonb)) with ordinality a(value,ord)
   where ord <= 249;

  v_audit := jsonb_build_object(
    'id','AU-'||replace(extensions.gen_random_uuid()::text,'-',''),
    'time',v_clock,
    'type','DAY_ROLLOVER',
    'actor','HOUSE OS',
    'record',case
      when v_mode='DEVELOPMENT' then 'Operating day '||v_previous||' → '||v_target||' · 07:00 Mexico City boundary · DEVELOPMENT · '||v_archived_count||' test tasks archived from active day'
      else 'Operating day '||v_previous||' → '||v_target||' · 07:00 Mexico City boundary · '||v_mode||' · server scheduled'
    end,
    'occurredAt',v_now_iso,
    'source','HOUSE_OS',
    'before',jsonb_build_object('operatingDate',v_previous,'mode',v_mode),
    'after',jsonb_build_object('operatingDate',v_target,'mode',v_mode,'archivedTestTasks',v_archived_count)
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
         updated_by='SYSTEM · 07:00 operating-day rollover · '||v_mode
   where scope='house' and revision=v_revision;

  if not found then raise exception 'House state changed during server rollover'; end if;
  return true;
end;
$$;

revoke all on function private.houseos_operating_day_rollover() from public;
