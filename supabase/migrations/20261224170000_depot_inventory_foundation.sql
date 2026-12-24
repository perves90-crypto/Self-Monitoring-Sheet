-- Depot Inventory foundation: batch-wise, read-only inventory source for the first module phase.
-- All stock mutations will be introduced through the later secured dispatch/receipt RPCs.
-- This migration does not write or migrate existing DB Point stock snapshots.

alter table public.supply_chain_role_assignments
  drop constraint if exists supply_chain_role_assignments_role_key_check;
alter table public.supply_chain_role_assignments
  add constraint supply_chain_role_assignments_role_key_check
  check (role_key in (
    'primary','distributor','asm','rsm','admin_department',
    'order_management','finance','distribution_manager','depot','factory'
  ));

create table if not exists public.supply_chain_depot_inventory_batches (
  id uuid primary key default gen_random_uuid(),
  depot_location_id uuid not null references public.supply_chain_locations(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  batch_number text not null,
  production_date date not null,
  expiry_date date not null,
  quantity_on_hand numeric(18,3) not null default 0 check (quantity_on_hand >= 0),
  quantity_reserved numeric(18,3) not null default 0 check (quantity_reserved >= 0),
  source_reference text not null default '',
  received_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supply_chain_depot_batch_dates_check check (expiry_date > production_date),
  constraint supply_chain_depot_batch_identity_key unique (depot_location_id, sku_id, batch_number),
  constraint supply_chain_depot_batch_reserved_check check (quantity_reserved <= quantity_on_hand)
);

create index if not exists supply_chain_depot_inventory_depot_sku_idx
  on public.supply_chain_depot_inventory_batches(depot_location_id, sku_id);
create index if not exists supply_chain_depot_inventory_expiry_idx
  on public.supply_chain_depot_inventory_batches(depot_location_id, expiry_date, production_date);

create table if not exists public.supply_chain_depot_inventory_ledger (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  depot_location_id uuid not null references public.supply_chain_locations(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  batch_id uuid references public.supply_chain_depot_inventory_batches(id) on delete restrict,
  batch_number text not null,
  movement_type text not null check (movement_type in (
    'FACTORY_RECEIPT','DEMAND_RESERVATION','RESERVATION_RELEASE',
    'DEMAND_DISPATCH','STOCK_ADJUSTMENT','OPENING_BALANCE'
  )),
  quantity_delta numeric(18,3) not null,
  previous_balance numeric(18,3) not null,
  new_balance numeric(18,3) not null,
  reference_type text not null default '',
  reference_id uuid,
  reference_number text not null default '',
  note text not null default '',
  actor_user_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists supply_chain_depot_inventory_ledger_depot_time_idx
  on public.supply_chain_depot_inventory_ledger(depot_location_id, occurred_at desc);
create index if not exists supply_chain_depot_inventory_ledger_sku_batch_idx
  on public.supply_chain_depot_inventory_ledger(sku_id, batch_number, occurred_at desc);

create or replace function public.supply_chain_can_view_depot_inventory(p_depot_location_id uuid)
returns boolean
language sql stable security definer
set search_path=public
as $$
  select exists (
    select 1
    from public.supply_chain_role_assignments a
    where a.user_id=auth.uid() and a.is_active and a.is_primary
      and (
        (a.role_key='depot' and a.location_id=p_depot_location_id)
        or a.role_key in ('admin_department','distribution_manager')
      )
  ) or public.is_team_admin() or public.is_global_admin();
$$;

alter table public.supply_chain_depot_inventory_batches enable row level security;
alter table public.supply_chain_depot_inventory_ledger enable row level security;

drop policy if exists "authorized roles read depot inventory batches" on public.supply_chain_depot_inventory_batches;
create policy "authorized roles read depot inventory batches"
on public.supply_chain_depot_inventory_batches
for select to authenticated
using (public.supply_chain_can_view_depot_inventory(depot_location_id));

drop policy if exists "authorized roles read depot inventory ledger" on public.supply_chain_depot_inventory_ledger;
create policy "authorized roles read depot inventory ledger"
on public.supply_chain_depot_inventory_ledger
for select to authenticated
using (public.supply_chain_can_view_depot_inventory(depot_location_id));

revoke all on public.supply_chain_depot_inventory_batches,
  public.supply_chain_depot_inventory_ledger from anon, authenticated;
grant select on public.supply_chain_depot_inventory_batches,
  public.supply_chain_depot_inventory_ledger to authenticated;

revoke all on function public.supply_chain_can_view_depot_inventory(uuid) from public, anon;
grant execute on function public.supply_chain_can_view_depot_inventory(uuid) to authenticated;

create or replace function public.supply_chain_depot_inventory_ledger_immutable()
returns trigger
language plpgsql
security definer
set search_path=public
as $$
begin
  raise exception 'Depot inventory ledger is append-only; stock movements cannot be edited or deleted';
end;
$$;

drop trigger if exists trg_supply_chain_depot_inventory_ledger_immutable on public.supply_chain_depot_inventory_ledger;
create trigger trg_supply_chain_depot_inventory_ledger_immutable
before update or delete on public.supply_chain_depot_inventory_ledger
for each row execute function public.supply_chain_depot_inventory_ledger_immutable();

revoke all on function public.supply_chain_depot_inventory_ledger_immutable() from public, anon, authenticated;

comment on table public.supply_chain_depot_inventory_batches is
  'Central batch-wise depot inventory. Stock writes are reserved for future secured factory dispatch, depot receipt, demand reservation and dispatch RPCs.';
comment on table public.supply_chain_depot_inventory_ledger is
  'Append-only audit ledger for depot stock movements. Every change is linked to a source reference and batch.';
