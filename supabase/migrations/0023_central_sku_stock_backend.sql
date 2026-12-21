-- Centralize the complete SKU & Stock workspace while retaining the existing UI cache.
-- Global SKU catalogue documents are shared by authenticated employees; DB stock documents
-- are restricted to the employee's assigned hierarchy through org_units + RLS.

alter table public.sku_items
  add column if not exists product_code text,
  add column if not exists pieces_per_carton numeric(18,3),
  add column if not exists pack_size text,
  add column if not exists barcode text,
  add column if not exists custom_fields jsonb not null default '{}'::jsonb,
  add column if not exists reorder_level numeric(18,3) not null default 0,
  add column if not exists dp_rate numeric(18,2) not null default 0,
  add column if not exists tp_rate numeric(18,2) not null default 0,
  add column if not exists tp_rate_manual boolean not null default false,
  add column if not exists opening_qty numeric(18,3) not null default 0,
  add column if not exists stock_qty numeric(18,3) not null default 0;

create table if not exists public.sku_stock_documents (
  id uuid primary key default gen_random_uuid(),
  document_type text not null check (document_type in (
    'sku_master','sku_fields','db_stock','import_history','opening_lock','transfer_history'
  )),
  document_key text not null,
  scope_db_code text not null default '',
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) in ('object','array','boolean')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create unique index if not exists sku_stock_documents_identity_idx
  on public.sku_stock_documents(document_type, document_key, scope_db_code);

create index if not exists sku_stock_documents_scope_idx
  on public.sku_stock_documents(scope_db_code, document_type);

create or replace function public.sku_stock_can_access_db_code(p_db_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_team_admin()
    or public.is_global_admin()
    or exists (
      select 1
      from public.org_units db
      where db.unit_type = 'db_point'
        and db.is_active
        and (
          upper(btrim(db.code)) = upper(btrim(coalesce(p_db_code, '')))
          or upper(btrim(db.name)) = upper(btrim(coalesce(p_db_code, '')))
        )
        and (
          public.can_access_org_unit(db.id)
          or exists (
            select 1
            from public.user_scope_assignments so_assignment
            join public.org_units so_unit on so_unit.id = so_assignment.org_unit_id
            where so_assignment.user_id = auth.uid()
              and so_assignment.is_active
              and so_assignment.is_primary
              and so_assignment.role = 'so'
              and so_unit.unit_type = 'so'
              and so_unit.parent_id = db.id
          )
        )
    );
$$;

create or replace function public.sku_stock_can_edit()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_team_admin()
    or public.has_role_permission('SKU & Stock', 'edit');
$$;

alter table public.sku_stock_documents enable row level security;

drop policy if exists "employees read central sku stock documents" on public.sku_stock_documents;
create policy "employees read central sku stock documents"
on public.sku_stock_documents
for select
to authenticated
using (
  (scope_db_code = '' and document_type in ('sku_master','sku_fields','import_history'))
  or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
);

drop policy if exists "authorized employees create central sku stock documents" on public.sku_stock_documents;
create policy "authorized employees create central sku stock documents"
on public.sku_stock_documents
for insert
to authenticated
with check (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields','import_history'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
  and updated_by = auth.uid()
);

drop policy if exists "authorized employees update central sku stock documents" on public.sku_stock_documents;
create policy "authorized employees update central sku stock documents"
on public.sku_stock_documents
for update
to authenticated
using (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields','import_history'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
)
with check (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields','import_history'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
  and updated_by = auth.uid()
);

drop policy if exists "authorized employees delete central sku stock documents" on public.sku_stock_documents;
create policy "authorized employees delete central sku stock documents"
on public.sku_stock_documents
for delete
to authenticated
using (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields','import_history'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
);

revoke all on public.sku_stock_documents from anon;
grant select, insert, update, delete on public.sku_stock_documents to authenticated;
revoke all on function public.sku_stock_can_access_db_code(text) from public, anon;
revoke all on function public.sku_stock_can_edit() from public, anon;
grant execute on function public.sku_stock_can_access_db_code(text) to authenticated;
grant execute on function public.sku_stock_can_edit() to authenticated;

-- Extend the original Admin SKU sync RPC to honor the centrally managed SKU & Stock edit permission.
create or replace function public.sales_entry_admin_sync_skus(p_skus jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
  sku_code_value text;
  sku_name_value text;
  synced_count integer := 0;
begin
  if not public.sku_stock_can_edit() then
    raise exception 'SKU & Stock edit permission required';
  end if;
  if jsonb_typeof(p_skus) is distinct from 'array' or jsonb_array_length(p_skus) = 0 then
    raise exception 'SKU payload must be a non-empty JSON array';
  end if;

  for item in select value from jsonb_array_elements(p_skus)
  loop
    sku_code_value := upper(trim(coalesce(item->>'sku_code', '')));
    sku_name_value := trim(coalesce(item->>'sku_name', ''));
    if sku_code_value = '' or sku_name_value = '' then
      raise exception 'Every SKU must include both SKU Code and SKU Name';
    end if;

    insert into public.sku_items (
      sku_code, sku_name, category, sub_category, unit, is_active,
      product_code, pieces_per_carton, pack_size, barcode, custom_fields,
      reorder_level, dp_rate, tp_rate, tp_rate_manual, opening_qty, stock_qty, updated_at
    )
    values (
      sku_code_value, sku_name_value,
      nullif(trim(coalesce(item->>'category', '')), ''),
      nullif(trim(coalesce(item->>'sub_category', '')), ''),
      coalesce(nullif(trim(coalesce(item->>'unit', '')), ''), 'Carton'),
      coalesce((item->>'is_active')::boolean, true),
      nullif(trim(coalesce(item->>'product_code', '')), ''),
      nullif(item->>'pieces_per_carton', '')::numeric,
      nullif(trim(coalesce(item->>'pack_size', '')), ''),
      nullif(trim(coalesce(item->>'barcode', '')), ''),
      coalesce(item->'custom_fields', '{}'::jsonb),
      coalesce(nullif(item->>'reorder_level', '')::numeric, 0),
      coalesce(nullif(item->>'dp_rate', '')::numeric, 0),
      coalesce(nullif(item->>'tp_rate', '')::numeric, 0),
      coalesce((item->>'tp_rate_manual')::boolean, false),
      coalesce(nullif(item->>'opening_qty', '')::numeric, 0),
      coalesce(nullif(item->>'stock_qty', '')::numeric, 0),
      now()
    )
    on conflict (sku_code) do update set
      sku_name = excluded.sku_name,
      category = excluded.category,
      sub_category = excluded.sub_category,
      unit = excluded.unit,
      is_active = excluded.is_active,
      product_code = excluded.product_code,
      pieces_per_carton = excluded.pieces_per_carton,
      pack_size = excluded.pack_size,
      barcode = excluded.barcode,
      custom_fields = excluded.custom_fields,
      reorder_level = excluded.reorder_level,
      dp_rate = excluded.dp_rate,
      tp_rate = excluded.tp_rate,
      tp_rate_manual = excluded.tp_rate_manual,
      opening_qty = excluded.opening_qty,
      stock_qty = excluded.stock_qty,
      updated_at = now();
    synced_count := synced_count + 1;
  end loop;
  return synced_count;
end;
$$;

revoke all on function public.sales_entry_admin_sync_skus(jsonb) from public, anon;
grant execute on function public.sales_entry_admin_sync_skus(jsonb) to authenticated;

comment on table public.sku_stock_documents is
  'Central JSON documents backing SKU & Stock workspace settings and per-DB stock, import, opening-lock and transfer history. Row access is restricted by assigned organization hierarchy.';
