-- Central stock transaction ledger.
-- Every change to a DB-scoped stock snapshot is recorded transactionally by PostgreSQL.
-- Existing snapshots are imported as a clearly-labelled opening baseline; historical
-- movements that were never stored centrally cannot be reconstructed.

create table if not exists public.sku_stock_ledger (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  db_code text not null,
  sku_code text not null,
  transaction_type text not null,
  quantity_delta numeric(18,3) not null,
  previous_balance numeric(18,3) not null,
  new_balance numeric(18,3) not null,
  source text not null default '',
  reference text not null default '',
  note text not null default '',
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint sku_stock_ledger_db_code_nonempty check (btrim(db_code) <> ''),
  constraint sku_stock_ledger_sku_code_nonempty check (btrim(sku_code) <> '')
);

create index if not exists sku_stock_ledger_db_time_idx
  on public.sku_stock_ledger (db_code, occurred_at desc);
create index if not exists sku_stock_ledger_sku_time_idx
  on public.sku_stock_ledger (sku_code, occurred_at desc);
create index if not exists sku_stock_ledger_actor_time_idx
  on public.sku_stock_ledger (actor_id, occurred_at desc);

alter table public.sku_stock_ledger enable row level security;

drop policy if exists "employees read assigned stock ledger" on public.sku_stock_ledger;
create policy "employees read assigned stock ledger"
on public.sku_stock_ledger
for select
to authenticated
using (
  public.sku_stock_can_access_db_code(db_code)
);

revoke all on public.sku_stock_ledger from anon, authenticated;
grant select on public.sku_stock_ledger to authenticated;

create or replace function public.sku_stock_capture_ledger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_data jsonb;
  old_row jsonb;
  db_code_value text;
  sku_code_value text;
  previous_qty numeric(18,3);
  new_qty numeric(18,3);
  delta_qty numeric(18,3);
  source_value text;
  note_value text;
  occurred_value timestamptz;
  actor_value uuid;
  event_value text;
  movement_value text;
begin
  db_code_value := upper(btrim(coalesce(new.scope_db_code, new.document_key, '')));
  actor_value := new.updated_by;
  occurred_value := coalesce(new.updated_at, now());

  for row_data in
    select value from jsonb_array_elements(
      case when jsonb_typeof(new.payload) = 'array' then new.payload else '[]'::jsonb end
    )
  loop
    sku_code_value := upper(btrim(coalesce(row_data->>'skuCode', '')));
    if sku_code_value = '' then
      continue;
    end if;

    old_row := null;
    if tg_op = 'UPDATE' and jsonb_typeof(old.payload) = 'array' then
      select value into old_row
      from jsonb_array_elements(old.payload)
      where upper(btrim(coalesce(value->>'skuCode', ''))) = sku_code_value
      limit 1;
    end if;

    previous_qty := coalesce(nullif(old_row->>'quantity', '')::numeric, 0);
    new_qty := coalesce(nullif(row_data->>'quantity', '')::numeric, 0);
    delta_qty := new_qty - previous_qty;

    if delta_qty = 0 then
      continue;
    end if;

    source_value := coalesce(nullif(btrim(row_data->>'source'), ''), 'Stock Update');
    note_value := coalesce(nullif(btrim(row_data->>'note'), ''), '');
    movement_value := case
      when source_value ilike '%transfer%' then 'STOCK_TRANSFER'
      when source_value ilike '%opening%' then 'OPENING_STOCK'
      when source_value ilike '%lifting%' then 'STOCK_LIFTING'
      when source_value ilike '%import%' then 'STOCK_IMPORT_OR_ADJUSTMENT'
      when delta_qty > 0 then 'STOCK_IN_OR_ADJUSTMENT'
      else 'STOCK_OUT_OR_ADJUSTMENT'
    end;

    event_value := md5(
      new.document_type || ':' || new.document_key || ':' ||
      sku_code_value || ':' || occurred_value::text || ':' ||
      previous_qty::text || ':' || new_qty::text || ':' ||
      coalesce(new.updated_by::text, '')
    );

    insert into public.sku_stock_ledger (
      event_key, db_code, sku_code, transaction_type, quantity_delta,
      previous_balance, new_balance, source, reference, note,
      actor_id, occurred_at
    ) values (
      event_value, db_code_value, sku_code_value, movement_value, delta_qty,
      previous_qty, new_qty, source_value, new.document_key, note_value,
      actor_value, occurred_value
    )
    on conflict (event_key) do nothing;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_sku_stock_capture_ledger on public.sku_stock_documents;
create trigger trg_sku_stock_capture_ledger
after insert or update of payload, updated_by, updated_at
on public.sku_stock_documents
for each row
when (new.document_type = 'db_stock')
execute function public.sku_stock_capture_ledger();

revoke all on function public.sku_stock_capture_ledger() from public, anon, authenticated;

-- Establish a baseline for stock that already exists when this migration is applied.
-- This is not represented as historical activity; it is explicitly labelled as a baseline.
insert into public.sku_stock_ledger (
  event_key, db_code, sku_code, transaction_type, quantity_delta,
  previous_balance, new_balance, source, reference, note,
  actor_id, occurred_at
)
select
  md5('baseline:' || d.document_key || ':' || upper(btrim(coalesce(row_data->>'skuCode','')))),
  upper(btrim(d.scope_db_code)),
  upper(btrim(row_data->>'skuCode')),
  'MIGRATION_BASELINE',
  coalesce(nullif(row_data->>'quantity','')::numeric, 0),
  0,
  coalesce(nullif(row_data->>'quantity','')::numeric, 0),
  'Existing Central DB Stock',
  d.document_key,
  'Baseline captured when the central stock ledger was introduced; prior movement history was not available.',
  d.updated_by,
  d.updated_at
from public.sku_stock_documents d
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(d.payload) = 'array' then d.payload else '[]'::jsonb end
) row_data
where d.document_type = 'db_stock'
  and upper(btrim(coalesce(row_data->>'skuCode',''))) <> ''
on conflict (event_key) do nothing;

comment on table public.sku_stock_ledger is
  'Append-only, database-generated audit ledger for DB-scoped stock balance changes. Visibility follows assigned DB Point hierarchy.';
