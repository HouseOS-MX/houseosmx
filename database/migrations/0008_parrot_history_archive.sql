-- House OS: durable Parrot sales history archive
-- Capture is independent from user report requests. A daily cron job re-reads the
-- two most recent closed Mexico City service dates, making ingestion idempotent and
-- resilient to late voids/edits or one missed scheduled execution.

create extension if not exists pg_cron with schema pg_catalog;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.parrot_orders_history (
  parrot_order_uuid text primary key,
  service_date date not null,
  store_uuid text,
  order_reference text,
  status text,
  order_type_name text,
  customers_count integer,
  total numeric(14,2),
  total_taxes numeric(14,2),
  total_discounts numeric(14,2),
  created_at timestamptz,
  updated_at timestamptz,
  finished_at timestamptz,
  raw jsonb not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists parrot_orders_history_service_date_idx on public.parrot_orders_history(service_date);
create index if not exists parrot_orders_history_status_idx on public.parrot_orders_history(status);

create table if not exists public.parrot_order_items_history (
  parrot_item_uuid text primary key,
  parrot_order_uuid text not null,
  service_date date not null,
  store_uuid text,
  order_reference text,
  product_uuid text,
  sku text,
  item_name text not null,
  category_name text,
  item_status text,
  quantity numeric(14,3) not null default 0,
  unit_price numeric(14,2),
  subtotal numeric(14,2),
  discount numeric(14,2),
  tax_amount numeric(14,2),
  total numeric(14,2),
  currency_code text,
  created_at timestamptz,
  updated_at timestamptz,
  raw jsonb not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists parrot_order_items_history_service_date_idx on public.parrot_order_items_history(service_date);
create index if not exists parrot_order_items_history_order_idx on public.parrot_order_items_history(parrot_order_uuid);
create index if not exists parrot_order_items_history_created_at_idx on public.parrot_order_items_history(created_at);
create index if not exists parrot_order_items_history_item_name_idx on public.parrot_order_items_history(item_name);

create table if not exists public.parrot_history_sync_runs (
  id bigint generated always as identity primary key,
  sync_date date not null,
  triggered_by text not null default 'DAILY_CRON',
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null default 'RUNNING' check (status in ('RUNNING','SUCCESS','FAILED')),
  order_pages integer not null default 0,
  item_pages integer not null default 0,
  orders_seen integer not null default 0,
  items_seen integer not null default 0,
  error_message text
);
create index if not exists parrot_history_sync_runs_date_idx on public.parrot_history_sync_runs(sync_date, started_at desc);

alter table public.parrot_orders_history enable row level security;
alter table public.parrot_order_items_history enable row level security;
alter table public.parrot_history_sync_runs enable row level security;
revoke all on public.parrot_orders_history from anon, authenticated;
revoke all on public.parrot_order_items_history from anon, authenticated;
revoke all on public.parrot_history_sync_runs from anon, authenticated;
grant select, insert, update, delete on public.parrot_orders_history to service_role;
grant select, insert, update, delete on public.parrot_order_items_history to service_role;
grant select, insert, update, delete on public.parrot_history_sync_runs to service_role;
grant usage, select on all sequences in schema public to service_role;

create or replace function private.parrot_history_page(p_path text, p_date date, p_page integer)
returns jsonb
language plpgsql
set search_path = public, extensions, private, pg_temp
as $$
declare
  v_token text;
  v_url text;
  v_status integer;
  v_content text;
  v_attempt integer := 0;
  v_start text := p_date::text || 'T00:00:00-06:00';
  v_end text := p_date::text || 'T23:59:59-06:00';
begin
  if p_path not in ('/v1/orders','/v2/order-items') then
    raise exception 'Unsupported Parrot history path: %', p_path;
  end if;
  v_token := public.houseos_get_integration_secret('houseos_parrot_api_key');
  v_url := 'https://api.parrot.rest/external' || p_path
    || '?startTimestamp=' || v_start
    || '&endTimestamp=' || v_end
    || '&pageSize=100&page=' || p_page::text
    || '&storeUUID=fff7b098-dea1-435b-9e98-0fbe4ca677df'
    || '&storeUUID=3bb8bf9f-36b0-4a54-8263-e59c44424013'
    || '&sort=createdAt';

  loop
    select h.status, h.content
      into v_status, v_content
    from extensions.http((
      'GET',
      v_url,
      array[
        extensions.http_header('Authorization','Bearer ' || v_token),
        extensions.http_header('Accept','application/json')
      ],
      null,
      null
    )::extensions.http_request) as h;

    if v_status = 429 and v_attempt < 2 then
      v_attempt := v_attempt + 1;
      perform pg_sleep(11);
      continue;
    end if;
    if v_status < 200 or v_status >= 300 then
      raise exception 'Parrot history request failed status %: %', v_status, left(coalesce(v_content,''),500);
    end if;
    begin
      return v_content::jsonb;
    exception when others then
      raise exception 'Parrot history returned invalid JSON for % page %', p_path, p_page;
    end;
  end loop;
end;
$$;
revoke all on function private.parrot_history_page(text,date,integer) from public, anon, authenticated;

create or replace function private.houseos_parrot_sync_date(p_date date, p_trigger text default 'DAILY_CRON')
returns jsonb
language plpgsql
set search_path = public, extensions, private, pg_temp
as $$
declare
  v_run_id bigint;
  v_payload jsonb;
  v_row jsonb;
  v_page integer;
  v_next integer;
  v_order_pages integer := 0;
  v_item_pages integer := 0;
  v_orders_seen integer := 0;
  v_items_seen integer := 0;
  v_page_rows integer;
  v_error text;
begin
  if p_date > ((now() at time zone 'America/Mexico_City')::date) then
    raise exception 'Cannot sync future Parrot date %', p_date;
  end if;

  insert into public.parrot_history_sync_runs(sync_date, triggered_by)
  values (p_date, coalesce(nullif(p_trigger,''),'DAILY_CRON'))
  returning id into v_run_id;

  begin
    v_page := 0;
    loop
      if v_order_pages >= 100 then raise exception 'Parrot orders exceeded 100 pages for %', p_date; end if;
      v_payload := private.parrot_history_page('/v1/orders', p_date, v_page);
      v_order_pages := v_order_pages + 1;
      v_page_rows := jsonb_array_length(coalesce(v_payload->'data','[]'::jsonb));
      v_orders_seen := v_orders_seen + v_page_rows;

      for v_row in select value from jsonb_array_elements(coalesce(v_payload->'data','[]'::jsonb))
      loop
        if nullif(v_row->>'uuid','') is null then continue; end if;
        insert into public.parrot_orders_history(
          parrot_order_uuid, service_date, store_uuid, order_reference, status, order_type_name,
          customers_count, total, total_taxes, total_discounts, created_at, updated_at, finished_at, raw, last_seen_at
        ) values (
          v_row->>'uuid', p_date, nullif(v_row->>'storeUuid',''), nullif(v_row->>'orderReference',''),
          nullif(v_row->>'status',''), nullif(v_row->>'orderTypeName',''),
          nullif(v_row->>'customersCount','')::integer,
          nullif(v_row->>'total','')::numeric,
          nullif(v_row->>'totalTaxes','')::numeric,
          nullif(v_row->>'totalDiscounts','')::numeric,
          nullif(v_row->>'createdAt','')::timestamptz,
          nullif(v_row->>'updatedAt','')::timestamptz,
          nullif(v_row->>'finishedAt','')::timestamptz,
          v_row, now()
        )
        on conflict (parrot_order_uuid) do update set
          service_date=excluded.service_date,
          store_uuid=excluded.store_uuid,
          order_reference=excluded.order_reference,
          status=excluded.status,
          order_type_name=excluded.order_type_name,
          customers_count=excluded.customers_count,
          total=excluded.total,
          total_taxes=excluded.total_taxes,
          total_discounts=excluded.total_discounts,
          created_at=excluded.created_at,
          updated_at=excluded.updated_at,
          finished_at=excluded.finished_at,
          raw=excluded.raw,
          last_seen_at=now();
      end loop;

      v_next := nullif(v_payload#>>'{pagination,next}','')::integer;
      exit when v_next is null;
      v_page := v_next;
    end loop;

    v_page := 0;
    loop
      if v_item_pages >= 100 then raise exception 'Parrot order-items exceeded 100 pages for %', p_date; end if;
      v_payload := private.parrot_history_page('/v2/order-items', p_date, v_page);
      v_item_pages := v_item_pages + 1;
      v_page_rows := jsonb_array_length(coalesce(v_payload->'data','[]'::jsonb));
      v_items_seen := v_items_seen + v_page_rows;

      for v_row in select value from jsonb_array_elements(coalesce(v_payload->'data','[]'::jsonb))
      loop
        if nullif(v_row->>'uuid','') is null then continue; end if;
        insert into public.parrot_order_items_history(
          parrot_item_uuid, parrot_order_uuid, service_date, store_uuid, order_reference, product_uuid, sku,
          item_name, category_name, item_status, quantity, unit_price, subtotal, discount, tax_amount, total,
          currency_code, created_at, updated_at, raw, last_seen_at
        ) values (
          v_row->>'uuid', coalesce(nullif(v_row->>'orderUuid',''), 'UNKNOWN'), p_date,
          nullif(v_row->>'storeUuid',''), nullif(v_row->>'orderReference',''), nullif(v_row->>'productUuid',''),
          nullif(v_row->>'sku',''), coalesce(nullif(v_row->>'itemName',''),'Unnamed item'),
          nullif(v_row->>'categoryName',''), nullif(v_row->>'itemStatus',''),
          coalesce(nullif(v_row->>'quantity','')::numeric,0),
          nullif(v_row->>'unitPrice','')::numeric,
          nullif(v_row->>'subtotal','')::numeric,
          nullif(v_row->>'discount','')::numeric,
          nullif(v_row->>'taxAmount','')::numeric,
          nullif(v_row->>'total','')::numeric,
          nullif(v_row->>'currencyCode',''),
          nullif(v_row->>'createdAt','')::timestamptz,
          nullif(v_row->>'updatedAt','')::timestamptz,
          v_row, now()
        )
        on conflict (parrot_item_uuid) do update set
          parrot_order_uuid=excluded.parrot_order_uuid,
          service_date=excluded.service_date,
          store_uuid=excluded.store_uuid,
          order_reference=excluded.order_reference,
          product_uuid=excluded.product_uuid,
          sku=excluded.sku,
          item_name=excluded.item_name,
          category_name=excluded.category_name,
          item_status=excluded.item_status,
          quantity=excluded.quantity,
          unit_price=excluded.unit_price,
          subtotal=excluded.subtotal,
          discount=excluded.discount,
          tax_amount=excluded.tax_amount,
          total=excluded.total,
          currency_code=excluded.currency_code,
          created_at=excluded.created_at,
          updated_at=excluded.updated_at,
          raw=excluded.raw,
          last_seen_at=now();
      end loop;

      v_next := nullif(v_payload#>>'{pagination,next}','')::integer;
      exit when v_next is null;
      v_page := v_next;
    end loop;

    update public.parrot_history_sync_runs
       set completed_at=now(), status='SUCCESS', order_pages=v_order_pages, item_pages=v_item_pages,
           orders_seen=v_orders_seen, items_seen=v_items_seen, error_message=null
     where id=v_run_id;

    return jsonb_build_object('ok',true,'date',p_date,'runId',v_run_id,'orderPages',v_order_pages,'itemPages',v_item_pages,'ordersSeen',v_orders_seen,'itemsSeen',v_items_seen);
  exception when others then
    v_error := SQLERRM;
    update public.parrot_history_sync_runs
       set completed_at=now(), status='FAILED', order_pages=v_order_pages, item_pages=v_item_pages,
           orders_seen=v_orders_seen, items_seen=v_items_seen, error_message=left(v_error,2000)
     where id=v_run_id;
    return jsonb_build_object('ok',false,'date',p_date,'runId',v_run_id,'error',v_error);
  end;
end;
$$;
revoke all on function private.houseos_parrot_sync_date(date,text) from public, anon, authenticated;

create or replace function private.houseos_parrot_daily_ingest()
returns jsonb
language plpgsql
set search_path = public, private, pg_temp
as $$
declare
  v_today date := (now() at time zone 'America/Mexico_City')::date;
  v_yesterday jsonb;
  v_day_before jsonb;
begin
  v_day_before := private.houseos_parrot_sync_date(v_today - 2, 'DAILY_CRON_OVERLAP');
  v_yesterday := private.houseos_parrot_sync_date(v_today - 1, 'DAILY_CRON');
  return jsonb_build_object(
    'ok', coalesce((v_yesterday->>'ok')::boolean,false) and coalesce((v_day_before->>'ok')::boolean,false),
    'mexicoToday', v_today,
    'yesterday', v_yesterday,
    'dayBefore', v_day_before
  );
end;
$$;
revoke all on function private.houseos_parrot_daily_ingest() from public, anon, authenticated;

-- 13:15 UTC = 07:15 America/Mexico_City. One job, two closed-date reads.
do $$
declare v_job bigint;
begin
  for v_job in select jobid from cron.job where jobname='houseos-parrot-daily-history'
  loop
    perform cron.unschedule(v_job);
  end loop;
end $$;
select cron.schedule(
  'houseos-parrot-daily-history',
  '15 13 * * *',
  $cron$select private.houseos_parrot_daily_ingest();$cron$
);
