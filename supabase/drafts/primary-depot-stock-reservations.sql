-- NON-EXECUTABLE REVIEW DRAFT — Primary Depot Stock Reservations
-- Keep in supabase/drafts. Do NOT move to migrations or apply to any database
-- until the shared Depot stock-writer locking protocol is approved and verified.
-- This draft creates Primary-owned reservation records only. It does not mutate
-- supply_chain_depot_inventory_batches or its ledger and does not create RPCs.

begin;

-- Composite identities prevent an allocation from pairing a valid batch ID with
-- a forged Depot or SKU, and prevent an order line from crossing order/SKU.
-- This prerequisite is intentionally in the draft; it is not applied to any DB.
alter table public.supply_chain_depot_inventory_batches
  add constraint supply_chain_depot_batch_id_depot_sku_uq
  unique (id, depot_location_id, sku_id);

alter table public.primary_order_lines
  add constraint primary_order_lines_id_order_sku_uq unique (id, order_id, sku_id);

create table public.primary_depot_stock_reservations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  order_id uuid not null,
  order_line_id uuid not null,
  depot_location_id uuid not null,
  sku_id uuid not null,
  depot_batch_id uuid not null,
  reserved_cartons numeric(18,3) not null check (reserved_cartons > 0),
  remaining_cartons numeric(18,3) not null check (
    remaining_cartons >= 0 and remaining_cartons <= reserved_cartons
  ),
  lifecycle_status text not null check (lifecycle_status in (
    'unapproved_demand',
    'approved_undelivered',
    'partially_dispatched',
    'dispatched',
    'released'
  )),
  allocation_key text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint primary_depot_reservation_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_depot_reservation_line_fk
    foreign key (order_line_id, order_id, sku_id)
    references public.primary_order_lines(id, order_id, sku_id) on delete restrict,
  constraint primary_depot_reservation_depot_fk
    foreign key (company_id, concern_id, depot_location_id)
    references public.supply_chain_locations(company_id, concern_id, id) on delete restrict,
  constraint primary_depot_reservation_batch_identity_fk
    foreign key (depot_batch_id, depot_location_id, sku_id)
    references public.supply_chain_depot_inventory_batches(id, depot_location_id, sku_id)
    on delete restrict,
  constraint primary_depot_reservation_allocation_uq
    unique (order_line_id, depot_batch_id),
  constraint primary_depot_reservation_allocation_key_uq
    unique (allocation_key),
  constraint primary_depot_reservation_terminal_qty_ck check (
    (lifecycle_status in ('dispatched','released') and remaining_cartons = 0)
    or (lifecycle_status in (
      'unapproved_demand','approved_undelivered','partially_dispatched'
    ) and remaining_cartons > 0)
  )
);

create index primary_depot_reservation_batch_active_idx
  on public.primary_depot_stock_reservations(depot_batch_id, lifecycle_status)
  where lifecycle_status in (
    'unapproved_demand','approved_undelivered','partially_dispatched'
  );
create index primary_depot_reservation_order_idx
  on public.primary_depot_stock_reservations(order_id, created_at);
create index primary_depot_reservation_tenant_distributor_idx
  on public.primary_depot_stock_reservations(company_id, concern_id, distributor_id, created_at desc);

create table public.primary_depot_stock_reservation_events (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null
    references public.primary_depot_stock_reservations(id) on delete restrict,
  action text not null check (action in (
    'reserved','approved','partially_dispatched','dispatched','released'
  )),
  prior_status text,
  new_status text not null,
  quantity_delta_cartons numeric(18,3) not null default 0,
  remaining_after_cartons numeric(18,3) not null check (remaining_after_cartons >= 0),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null default '',
  source_reference text not null default '',
  created_at timestamptz not null default now()
);

create index primary_depot_reservation_events_history_idx
  on public.primary_depot_stock_reservation_events(reservation_id, created_at);

alter table public.primary_depot_stock_reservations enable row level security;
alter table public.primary_depot_stock_reservation_events enable row level security;

revoke all on public.primary_depot_stock_reservations,
  public.primary_depot_stock_reservation_events from public, anon, authenticated;

create or replace function public.primary_depot_reservation_events_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Primary Depot reservation events are append-only';
end;
$$;

create trigger trg_primary_depot_reservation_events_immutable
before update or delete on public.primary_depot_stock_reservation_events
for each row execute function public.primary_depot_reservation_events_immutable();

revoke all on function public.primary_depot_reservation_events_immutable()
  from public, anon, authenticated;

comment on table public.primary_depot_stock_reservations is
  'Primary-owned batch allocations in Cartons. Does not own or mutate source Depot batch balances.';
comment on table public.primary_depot_stock_reservation_events is
  'Append-only Primary reservation lifecycle audit.';

commit;

-- REQUIRED SERVER-SIDE VALIDATION BEFORE ANY FUTURE RPC MAY INSERT:
-- 1. auth.uid(), active tenant membership, operational role/scope, distributor mapping.
-- 2. Order and line belong to the same tenant, distributor and selected authorized Depot.
-- 3. depot_batch_id belongs to depot_location_id and sku_id; linked Depot is active
--    and tenant-matched; distributor's assigned Depot equals this Depot.
-- 4. SKU is active; batch is not expired and is otherwise eligible.
-- 5. Carton quantities are positive and at most 3 decimal places.
-- 6. Lock source batch rows in deterministic order, then re-read physical on-hand
--    and source quantity_reserved, and include all active Primary reservations.
-- 7. Insert order, lines, all batch reservations and events atomically.
-- 8. Approval changes the same reservation classification; never insert a second one.
-- 9. Partial dispatch reduces source on-hand and reservation remainder in one
--    transaction; this is BLOCKED until every stock writer uses the same row-lock protocol.
-- 10. Rejection/cancellation releases the remaining reservation exactly once.
-- 11. Every transition uses a strict server-side state machine and idempotency key.
-- 12. No direct client writes; expose only narrowly scoped reviewed SECURITY DEFINER RPCs.
