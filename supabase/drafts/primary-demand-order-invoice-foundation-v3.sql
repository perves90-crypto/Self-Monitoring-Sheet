-- NON-EXECUTABLE REVIEW DRAFT v3 — Primary Demand / DB Order + Invoice foundation
-- This is a further hardened DESIGN DRAFT, not a deployable migration.
-- Keep in supabase/drafts. Never apply with Supabase CLI or move to migrations
-- until live-schema preflight, security review, approval decisions and explicit
-- user authorization are complete.
--
-- Standalone Primary Order / Invoice only. Does not alter Supply Chain Demand,
-- Distribution Setup, Depot stock, IMS, Daily Sales or Target workflows.
--
-- Known repository-level shared identities: concerns(id, company_id);
-- sku_items(id, sku_code, dp_rate); supply_chain_distributors(id);
-- supply_chain_locations(id). The deployed Distributor -> Location FK and
-- tenant-aware unique keys are NOT yet verified. Therefore this draft
-- deliberately does not invent a composite FK between shared Distributor and
-- Location. Trusted server-side authorization must resolve and verify it.
--
-- All Primary child tables carry tenant + Distributor identity and reference
-- composite Primary-owned parent keys. Do not execute before reviewing exact
-- PostgreSQL version, existing objects, migration state, owners and grants.

begin;

-- ---------------------------------------------------------------------------
-- 1. Order header
-- ---------------------------------------------------------------------------
create table public.primary_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  distributor_location_id uuid not null references public.supply_chain_locations(id) on delete restrict,
  order_number text not null,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  currency_code text not null default 'BDT' check (currency_code = 'BDT'),
  subtotal numeric(18,2) not null check (subtotal >= 0),
  vat_applicable boolean not null default false,
  vat_rule_reference text,
  vat_rule_version text,
  vat_classification text,
  vat_effective_date date,
  vat_rate_basis_points integer,
  vat_treatment text check (vat_treatment is null or vat_treatment in ('inclusive','exclusive')),
  vat_amount numeric(18,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(18,2) not null check (total_amount >= 0),
  -- Workflow deliberately starts at submitted. Do not add approval-chain
  -- transitions until the user approves the actual workflow and permissions.
  workflow_status text not null default 'submitted'
    check (workflow_status = 'submitted'),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint primary_orders_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_orders_concern_number_uq
    unique (concern_id, order_number),
  constraint primary_orders_composite_identity_uq
    unique (id, company_id, concern_id, distributor_id),
  constraint primary_orders_location_identity_uq
    unique (id, company_id, concern_id, distributor_id, distributor_location_id),
  constraint primary_orders_submitter_identity_uq
    unique (id, company_id, concern_id, submitted_by),
  constraint primary_orders_vat_provenance_ck check (
    (vat_applicable
      and vat_rule_reference is not null
      and vat_rule_version is not null
      and vat_classification is not null
      and vat_effective_date is not null
      and vat_rate_basis_points is not null
      and vat_rate_basis_points is not null
      and vat_rate_basis_points between 1 and 100000
      and vat_treatment is not null)
    or
    (not vat_applicable
      and vat_rule_reference is null
      and vat_rule_version is null
      and vat_classification is null
      and vat_effective_date is null
      and vat_rate_basis_points is null
      and vat_treatment is null
      and vat_amount = 0)
  )
);

create index primary_orders_distributor_created_idx
  on public.primary_orders(company_id, concern_id, distributor_id, created_at desc);
create index primary_orders_status_created_idx
  on public.primary_orders(company_id, concern_id, workflow_status, created_at desc);

-- Candidate key required by the idempotency result FK; create before child table.
alter table public.primary_orders
  add constraint primary_orders_id_company_concern_uq unique (id, company_id, concern_id);

-- ---------------------------------------------------------------------------
-- 2. Request idempotency. The request fingerprint must be computed by the
-- trusted server from canonicalized payload; never accepted from the client.
-- ---------------------------------------------------------------------------
create table public.primary_order_idempotency (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  operation_key text not null check (operation_key = 'primary_order_submit_v1'),
  idempotency_key text not null,
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}  result_order_id uuid,
  request_state text not null default 'completed'
    check (request_state in ('processing','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint primary_order_idempotency_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_order_idempotency_identity_uq
    unique (company_id, concern_id, actor_user_id, operation_key, idempotency_key),
  constraint primary_order_idempotency_result_fk
    foreign key (result_order_id, company_id, concern_id, actor_user_id)
    references public.primary_orders(id, company_id, concern_id, submitted_by) on delete restrict,
  constraint primary_order_idempotency_state_ck check (
    (request_state = 'processing' and result_order_id is null and completed_at is null)
    or (request_state = 'completed' and result_order_id is not null and completed_at is not null)
  )
);
-- ---------------------------------------------------------------------------
-- 3. Order lines. Tenant and Distributor identity are part of the FK.
-- ---------------------------------------------------------------------------
create table public.primary_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_order_lines_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id, distributor_location_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id, distributor_location_id) on delete restrict,
  constraint primary_order_lines_order_sku_uq unique (order_id, sku_id),
  constraint primary_order_lines_composite_identity_uq
    unique (id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id)
);
create index primary_order_lines_order_idx
  on public.primary_order_lines(company_id, concern_id, order_id);

-- ---------------------------------------------------------------------------
-- 4. Append-only order events. Actor role is intentionally not accepted as
-- client data; trusted RPC may add a separately verified role snapshot later.
-- ---------------------------------------------------------------------------
create table public.primary_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in ('submitted')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null check (to_status = 'submitted'),
  reason text not null default '',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint primary_order_events_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_order_events_history_idx
  on public.primary_order_events(company_id, concern_id, order_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Invoice header. Invoice approval is a distinct process. Approval actor
-- and timestamp are both null until approved. No approval grants are seeded.
-- ---------------------------------------------------------------------------
create table public.primary_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  order_id uuid not null unique,
  invoice_number text not null,
  currency_code text not null default 'BDT' check (currency_code = 'BDT'),
  subtotal numeric(18,2) not null check (subtotal >= 0),
  vat_applicable boolean not null default false,
  vat_rule_reference text,
  vat_rule_version text,
  vat_classification text,
  vat_effective_date date,
  vat_rate_basis_points integer,
  vat_treatment text check (vat_treatment is null or vat_treatment in ('inclusive','exclusive')),
  vat_amount numeric(18,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(18,2) not null check (total_amount >= 0),
  approval_status text not null default 'draft'
    check (approval_status in ('draft','pending_approval','approved','rejected','cancelled')),
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint primary_invoices_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_invoices_order_tenant_distributor_fk
    foreign key (order_id, company_id, concern_id, distributor_id, distributor_location_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id, distributor_location_id) on delete restrict,
  constraint primary_invoices_concern_number_uq unique (concern_id, invoice_number),
  constraint primary_invoices_composite_identity_uq
    unique (id, company_id, concern_id, distributor_id),
  constraint primary_invoices_order_location_identity_uq
    unique (id, order_id, distributor_location_id, company_id, concern_id, distributor_id),
  constraint primary_invoices_approval_consistency_ck check (
    (approval_status = 'approved' and approved_by is not null and approved_at is not null)
    or
    (approval_status <> 'approved' and approved_by is null and approved_at is null)
  ),
  constraint primary_invoices_vat_provenance_ck check (
    (vat_applicable
      and vat_rule_reference is not null
      and vat_rule_version is not null
      and vat_classification is not null
      and vat_effective_date is not null
      and vat_rate_basis_points between 1 and 100000
      and vat_treatment is not null)
    or
    (not vat_applicable
      and vat_rule_reference is null
      and vat_rule_version is null
      and vat_classification is null
      and vat_effective_date is null
      and vat_rate_basis_points is null
      and vat_treatment is null
      and vat_amount = 0)
  )
);

-- Invoice identity must agree with the source order identity. Location is
-- checked against the canonical Distributor mapping by trusted server logic,
-- pending live shared-schema verification.
create index primary_invoices_distributor_created_idx
  on public.primary_invoices(company_id, concern_id, distributor_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. Invoice lines link to both the invoice and exact source order line.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  source_order_line_id uuid not null,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_invoice_lines_invoice_fk
    foreign key (invoice_id, order_id, distributor_location_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, order_id, distributor_location_id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_invoice_lines_order_line_fk
    foreign key (source_order_line_id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id)
    references public.primary_order_lines(id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id)
    on delete restrict,
  constraint primary_invoice_lines_invoice_sku_uq unique (invoice_id, sku_id)
);
create index primary_invoice_lines_invoice_idx
  on public.primary_invoice_lines(company_id, concern_id, invoice_id);

-- ---------------------------------------------------------------------------
-- 7. Append-only invoice events. No role snapshot from client.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_events (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in (
    'created','submitted_for_approval','approved','rejected','cancelled'
  )),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint primary_invoice_events_invoice_fk
    foreign key (invoice_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_invoice_events_history_idx
  on public.primary_invoice_events(company_id, concern_id, invoice_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 8. Immutable event guard. This blocks UPDATE/DELETE regardless of caller;
-- privileged owner/service paths still require separate privilege review.
-- ---------------------------------------------------------------------------
create function public.primary_document_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document events are append-only';
end;
$$;

create trigger trg_primary_order_events_immutable
before update or delete on public.primary_order_events
for each row execute function public.primary_document_event_immutable();

create trigger trg_primary_invoice_events_immutable
before update or delete on public.primary_invoice_events
for each row execute function public.primary_document_event_immutable();

-- Immutable commercial snapshots: updates may change only the explicitly
-- permitted workflow columns on headers. This guard intentionally makes no
-- assumptions about future approval transitions; extend only with a reviewed
-- state-machine migration. No deletes.
create function public.primary_order_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary orders cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_number, new.submitted_by,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.submitted_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_number, old.submitted_by,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.submitted_at) then
    raise exception 'Primary order commercial snapshot is immutable';
  end if;
  return new;
end;
$$;

create trigger trg_primary_order_snapshot_guard
before update or delete on public.primary_orders
for each row execute function public.primary_order_snapshot_guard();

create function public.primary_invoice_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary invoices cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_id, new.invoice_number,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.created_by, new.created_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_id, old.invoice_number,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.created_by, old.created_at) then
    raise exception 'Primary invoice commercial snapshot is immutable';
  end if;
  if new.approval_status = 'approved'
     and old.approval_status <> 'approved'
     and (new.approved_by is null or new.approved_at is null) then
    raise exception 'Approved invoice requires approver and timestamp';
  end if;
  return new;
end;
$$;

create trigger trg_primary_invoice_snapshot_guard
before update or delete on public.primary_invoices
for each row execute function public.primary_invoice_snapshot_guard();

-- Order and invoice line snapshots are fully immutable after insertion.
create function public.primary_document_line_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document lines are immutable; use a compensating document';
end;
$$;

create trigger trg_primary_order_lines_immutable
before update or delete on public.primary_order_lines
for each row execute function public.primary_document_line_immutable();

create trigger trg_primary_invoice_lines_immutable
before update or delete on public.primary_invoice_lines
for each row execute function public.primary_document_line_immutable();

-- Approval status transitions are disabled until the user approves the
-- workflow and a permission-checking atomic state machine is implemented.
create function public.primary_invoice_status_freeze()
returns trigger
language plpgsql
set search_path = pg_catalog
as $
begin
  if new.approval_status is distinct from old.approval_status
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at then
    raise exception 'Invoice approval workflow is not enabled in this draft';
  end if;
  return new;
end;
$;
create trigger trg_primary_invoice_status_freeze
before update on public.primary_invoices
for each row execute function public.primary_invoice_status_freeze();

-- ---------------------------------------------------------------------------
-- 8A. Immutable idempotency identity and one-way completion binding.

create function public.primary_order_idempotency_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary idempotency records cannot be deleted';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.actor_user_id,
         new.operation_key, new.idempotency_key, new.request_fingerprint, new.created_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.actor_user_id,
         old.operation_key, old.idempotency_key, old.request_fingerprint, old.created_at) then
    raise exception 'Primary idempotency identity and fingerprint are immutable';
  end if;
  if old.request_state = 'completed' then
    raise exception 'Completed idempotency records are immutable';
  end if;
  if not (old.request_state = 'processing' and new.request_state = 'completed'
      and old.result_order_id is null and new.result_order_id is not null
      and old.completed_at is null and new.completed_at is not null) then
    raise exception 'Only processing to completed idempotency transition is allowed';
  end if;
  return new;
end;
$;
create trigger trg_primary_order_idempotency_guard
before update or delete on public.primary_order_idempotency
for each row execute function public.primary_order_idempotency_guard();

-- ---------------------------------------------------------------------------
-- 9. RLS and privileges: no client policies and no direct client writes.
-- Exact function owner/EXECUTE grants are intentionally deferred.
-- ---------------------------------------------------------------------------
alter table public.primary_orders enable row level security;
alter table public.primary_order_idempotency enable row level security;
alter table public.primary_order_lines enable row level security;
alter table public.primary_order_events enable row level security;
alter table public.primary_invoices enable row level security;
alter table public.primary_invoice_lines enable row level security;
alter table public.primary_invoice_events enable row level security;

revoke all on public.primary_orders, public.primary_order_idempotency,
  public.primary_order_lines, public.primary_order_events,
  public.primary_invoices, public.primary_invoice_lines,
  public.primary_invoice_events
  from public, anon, authenticated;

revoke all on function public.primary_document_event_immutable() from public, anon, authenticated;
revoke all on function public.primary_order_idempotency_guard() from public, anon, authenticated;
revoke all on function public.primary_invoice_status_freeze() from public, anon, authenticated;
revoke all on function public.primary_order_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_invoice_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_document_line_immutable() from public, anon, authenticated;

comment on table public.primary_order_idempotency is
  'Immutable actor + tenant + operation idempotency identity; only processing-to-completed binding allowed.';
comment on table public.primary_orders is
  'Standalone Primary Demand order header; DP Rate and VAT snapshots are server-authoritative.';
comment on table public.primary_order_idempotency is
  'Actor + tenant + operation scoped idempotency with canonical request fingerprint.';
comment on table public.primary_order_lines is
  'Immutable Primary order lines; quantity in Cartons to 3 decimal places.';
comment on table public.primary_order_events is
  'Append-only Primary order history; actor is trusted server-derived identity.';
comment on table public.primary_invoices is
  'Primary invoice header; Primary Sales count only after approved status.';
comment on table public.primary_invoice_lines is
  'Invoice lines bound to both invoice and exact source order line.';
comment on table public.primary_invoice_events is
  'Append-only Primary invoice approval and lifecycle history.';

commit;

-- ---------------------------------------------------------------------------
-- 10. Mandatory implementation constraints before any future RPC:
-- - Fingerprint canonicalization and idempotency insert/order creation must be
--   one transaction; same key/different fingerprint must reject.
-- - Actor = auth.uid(); tenant, Distributor, Location, operational role/scope
--   and permissions resolved server-side. Never trust client snapshots.
-- - Distributor -> Location -> tenant -> DB Point -> assigned Depot must be
--   verified against the live canonical shared master mapping.
-- - SKU Master DP Rate only; server reads it and snapshots it. Never TP Rate.
-- - VAT zero if no applicable authorized rule; if applicable but treatment or
--   rule provenance is unknown, reject. Server computes arithmetic/rounding.
-- - Invoice lines must be copied from the exact source order lines; only
--   authorized invoice approval transition may set approved_by/approved_at.
-- - Do not add an approval chain or permission grants without user approval.
-- - Financial balance and verified payment allocations require locked,
--   reconciled ledger transactions; posted-to-advance payment cannot double count.
-- - No stock reservation/dispatch until all shared Depot stock writers use
--   the same proven batch-row locking protocol.
-- - No client read policies until tenant-scoped read contract is reviewed.
-- - Test owner/service-role bypass, trigger ownership, SECURITY DEFINER
--   functions, grants and concurrency against the intended database.
--
-- NOT EXECUTED. No migration, RPC, permission, live data or deployment changed.
),
  result_order_id uuid,
  request_state text not null default 'completed'
    check (request_state in ('processing','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint primary_order_idempotency_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_order_idempotency_identity_uq
    unique (company_id, concern_id, actor_user_id, operation_key, idempotency_key),
  constraint primary_order_idempotency_result_fk
    foreign key (result_order_id, company_id, concern_id)
    references public.primary_orders(id, company_id, concern_id) on delete restrict,
  constraint primary_order_idempotency_state_ck check (
    (request_state = 'processing' and result_order_id is null and completed_at is null)
    or (request_state = 'completed' and result_order_id is not null and completed_at is not null)
  )
);
-- ---------------------------------------------------------------------------
-- 3. Order lines. Tenant and Distributor identity are part of the FK.
-- ---------------------------------------------------------------------------
create table public.primary_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_order_lines_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_order_lines_order_sku_uq unique (order_id, sku_id),
  constraint primary_order_lines_composite_identity_uq
    unique (id, order_id, company_id, concern_id, distributor_id, sku_id)
);
create index primary_order_lines_order_idx
  on public.primary_order_lines(company_id, concern_id, order_id);

-- ---------------------------------------------------------------------------
-- 4. Append-only order events. Actor role is intentionally not accepted as
-- client data; trusted RPC may add a separately verified role snapshot later.
-- ---------------------------------------------------------------------------
create table public.primary_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in ('submitted')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null check (to_status = 'submitted'),
  reason text not null default '',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint primary_order_events_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_order_events_history_idx
  on public.primary_order_events(company_id, concern_id, order_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Invoice header. Invoice approval is a distinct process. Approval actor
-- and timestamp are both null until approved. No approval grants are seeded.
-- ---------------------------------------------------------------------------
create table public.primary_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  order_id uuid not null unique,
  invoice_number text not null,
  currency_code text not null default 'BDT' check (currency_code = 'BDT'),
  subtotal numeric(18,2) not null check (subtotal >= 0),
  vat_applicable boolean not null default false,
  vat_rule_reference text,
  vat_rule_version text,
  vat_classification text,
  vat_effective_date date,
  vat_rate_basis_points integer,
  vat_treatment text check (vat_treatment is null or vat_treatment in ('inclusive','exclusive')),
  vat_amount numeric(18,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(18,2) not null check (total_amount >= 0),
  approval_status text not null default 'draft'
    check (approval_status in ('draft','pending_approval','approved','rejected','cancelled')),
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint primary_invoices_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_invoices_order_tenant_distributor_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_invoices_concern_number_uq unique (concern_id, invoice_number),
  constraint primary_invoices_composite_identity_uq
    unique (id, company_id, concern_id, distributor_id),
  constraint primary_invoices_approval_consistency_ck check (
    (approval_status = 'approved' and approved_by is not null and approved_at is not null)
    or
    (approval_status <> 'approved' and approved_by is null and approved_at is null)
  ),
  constraint primary_invoices_vat_provenance_ck check (
    (vat_applicable
      and vat_rule_reference is not null
      and vat_rule_version is not null
      and vat_classification is not null
      and vat_effective_date is not null
      and vat_rate_basis_points between 1 and 100000
      and vat_treatment is not null)
    or
    (not vat_applicable
      and vat_rule_reference is null
      and vat_rule_version is null
      and vat_classification is null
      and vat_effective_date is null
      and vat_rate_basis_points is null
      and vat_treatment is null
      and vat_amount = 0)
  )
);

-- Invoice identity must agree with the source order identity. Location is
-- checked against the canonical Distributor mapping by trusted server logic,
-- pending live shared-schema verification.
create index primary_invoices_distributor_created_idx
  on public.primary_invoices(company_id, concern_id, distributor_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. Invoice lines link to both the invoice and exact source order line.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  source_order_line_id uuid not null,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_invoice_lines_invoice_fk
    foreign key (invoice_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_invoice_lines_order_line_fk
    foreign key (source_order_line_id, order_id, company_id, concern_id, distributor_id, sku_id)
    references public.primary_order_lines(id, order_id, company_id, concern_id, distributor_id, sku_id)
    on delete restrict,
  constraint primary_invoice_lines_invoice_sku_uq unique (invoice_id, sku_id)
);
create index primary_invoice_lines_invoice_idx
  on public.primary_invoice_lines(company_id, concern_id, invoice_id);

-- ---------------------------------------------------------------------------
-- 7. Append-only invoice events. No role snapshot from client.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_events (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in (
    'created','submitted_for_approval','approved','rejected','cancelled'
  )),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint primary_invoice_events_invoice_fk
    foreign key (invoice_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_invoice_events_history_idx
  on public.primary_invoice_events(company_id, concern_id, invoice_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 8. Immutable event guard. This blocks UPDATE/DELETE regardless of caller;
-- privileged owner/service paths still require separate privilege review.
-- ---------------------------------------------------------------------------
create function public.primary_document_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document events are append-only';
end;
$$;

create trigger trg_primary_order_events_immutable
before update or delete on public.primary_order_events
for each row execute function public.primary_document_event_immutable();

create trigger trg_primary_invoice_events_immutable
before update or delete on public.primary_invoice_events
for each row execute function public.primary_document_event_immutable();

-- Immutable commercial snapshots: updates may change only the explicitly
-- permitted workflow columns on headers. This guard intentionally makes no
-- assumptions about future approval transitions; extend only with a reviewed
-- state-machine migration. No deletes.
create function public.primary_order_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary orders cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_number, new.submitted_by,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.submitted_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_number, old.submitted_by,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.submitted_at) then
    raise exception 'Primary order commercial snapshot is immutable';
  end if;
  return new;
end;
$$;

create trigger trg_primary_order_snapshot_guard
before update or delete on public.primary_orders
for each row execute function public.primary_order_snapshot_guard();

create function public.primary_invoice_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary invoices cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_id, new.invoice_number,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.created_by, new.created_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_id, old.invoice_number,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.created_by, old.created_at) then
    raise exception 'Primary invoice commercial snapshot is immutable';
  end if;
  if new.approval_status = 'approved'
     and old.approval_status <> 'approved'
     and (new.approved_by is null or new.approved_at is null) then
    raise exception 'Approved invoice requires approver and timestamp';
  end if;
  return new;
end;
$$;

create trigger trg_primary_invoice_snapshot_guard
before update or delete on public.primary_invoices
for each row execute function public.primary_invoice_snapshot_guard();

-- Order and invoice line snapshots are fully immutable after insertion.
create function public.primary_document_line_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document lines are immutable; use a compensating document';
end;
$$;

create trigger trg_primary_order_lines_immutable
before update or delete on public.primary_order_lines
for each row execute function public.primary_document_line_immutable();

create trigger trg_primary_invoice_lines_immutable
before update or delete on public.primary_invoice_lines
for each row execute function public.primary_document_line_immutable();

-- ---------------------------------------------------------------------------
-- 9. RLS and privileges: no client policies and no direct client writes.
-- Exact function owner/EXECUTE grants are intentionally deferred.
-- ---------------------------------------------------------------------------
alter table public.primary_orders enable row level security;
alter table public.primary_order_idempotency enable row level security;
alter table public.primary_order_lines enable row level security;
alter table public.primary_order_events enable row level security;
alter table public.primary_invoices enable row level security;
alter table public.primary_invoice_lines enable row level security;
alter table public.primary_invoice_events enable row level security;

revoke all on public.primary_orders, public.primary_order_idempotency,
  public.primary_order_lines, public.primary_order_events,
  public.primary_invoices, public.primary_invoice_lines,
  public.primary_invoice_events
  from public, anon, authenticated;

revoke all on function public.primary_document_event_immutable() from public, anon, authenticated;
revoke all on function public.primary_order_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_invoice_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_document_line_immutable() from public, anon, authenticated;

comment on table public.primary_orders is
  'Standalone Primary Demand order header; DP Rate and VAT snapshots are server-authoritative.';
comment on table public.primary_order_idempotency is
  'Actor + tenant + operation scoped idempotency with canonical request fingerprint.';
comment on table public.primary_order_lines is
  'Immutable Primary order lines; quantity in Cartons to 3 decimal places.';
comment on table public.primary_order_events is
  'Append-only Primary order history; actor is trusted server-derived identity.';
comment on table public.primary_invoices is
  'Primary invoice header; Primary Sales count only after approved status.';
comment on table public.primary_invoice_lines is
  'Invoice lines bound to both invoice and exact source order line.';
comment on table public.primary_invoice_events is
  'Append-only Primary invoice approval and lifecycle history.';

commit;

-- ---------------------------------------------------------------------------
-- 10. Mandatory implementation constraints before any future RPC:
-- - Fingerprint canonicalization and idempotency insert/order creation must be
--   one transaction; same key/different fingerprint must reject.
-- - Actor = auth.uid(); tenant, Distributor, Location, operational role/scope
--   and permissions resolved server-side. Never trust client snapshots.
-- - Distributor -> Location -> tenant -> DB Point -> assigned Depot must be
--   verified against the live canonical shared master mapping.
-- - SKU Master DP Rate only; server reads it and snapshots it. Never TP Rate.
-- - VAT zero if no applicable authorized rule; if applicable but treatment or
--   rule provenance is unknown, reject. Server computes arithmetic/rounding.
-- - Invoice lines must be copied from the exact source order lines; only
--   authorized invoice approval transition may set approved_by/approved_at.
-- - Do not add an approval chain or permission grants without user approval.
-- - Financial balance and verified payment allocations require locked,
--   reconciled ledger transactions; posted-to-advance payment cannot double count.
-- - No stock reservation/dispatch until all shared Depot stock writers use
--   the same proven batch-row locking protocol.
-- - No client read policies until tenant-scoped read contract is reviewed.
-- - Test owner/service-role bypass, trigger ownership, SECURITY DEFINER
--   functions, grants and concurrency against the intended database.
--
-- NOT EXECUTED. No migration, RPC, permission, live data or deployment changed.

-- V3 REMAINING SECURITY GATES:
-- Invoice line now binds invoice and source order line to the same order,
-- Distributor, tenant and Distributor Location through composite FKs.
-- VAT applicable branch explicitly rejects NULL rate. Idempotency fingerprint
-- is lowercase SHA-256 hex format and identity is immutable; only a one-way
-- processing -> completed result binding is allowed.
-- Still unresolved and intentionally NOT implemented here:
-- * Trusted invoice/order state-machine RPCs and actor permission checks.
-- * Live canonical Distributor/Location/tenant mapping verification.
-- * Exact subtotal/line/VAT arithmetic and approved rounding implementation.
-- * RLS FORCE/owner/service-role threat model and deployed grants.
-- * Financial ledger locking and all shared Depot stock writer coordination.
-- * User approval of invoice/order approval routing and permission grants.
-- Therefore V3 remains a review draft, not deployable SQL.
),
  result_order_id uuid,
  request_state text not null default 'completed'
    check (request_state in ('processing','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint primary_order_idempotency_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_order_idempotency_identity_uq
    unique (company_id, concern_id, actor_user_id, operation_key, idempotency_key),
  constraint primary_order_idempotency_result_fk
    foreign key (result_order_id, company_id, concern_id, actor_user_id)
    references public.primary_orders(id, company_id, concern_id, submitted_by) on delete restrict,
  constraint primary_order_idempotency_state_ck check (
    (request_state = 'processing' and result_order_id is null and completed_at is null)
    or (request_state = 'completed' and result_order_id is not null and completed_at is not null)
  )
);
-- ---------------------------------------------------------------------------
-- 3. Order lines. Tenant and Distributor identity are part of the FK.
-- ---------------------------------------------------------------------------
create table public.primary_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_order_lines_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id, distributor_location_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id, distributor_location_id) on delete restrict,
  constraint primary_order_lines_order_sku_uq unique (order_id, sku_id),
  constraint primary_order_lines_composite_identity_uq
    unique (id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id)
);
create index primary_order_lines_order_idx
  on public.primary_order_lines(company_id, concern_id, order_id);

-- ---------------------------------------------------------------------------
-- 4. Append-only order events. Actor role is intentionally not accepted as
-- client data; trusted RPC may add a separately verified role snapshot later.
-- ---------------------------------------------------------------------------
create table public.primary_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in ('submitted')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null check (to_status = 'submitted'),
  reason text not null default '',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint primary_order_events_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_order_events_history_idx
  on public.primary_order_events(company_id, concern_id, order_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Invoice header. Invoice approval is a distinct process. Approval actor
-- and timestamp are both null until approved. No approval grants are seeded.
-- ---------------------------------------------------------------------------
create table public.primary_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  order_id uuid not null unique,
  invoice_number text not null,
  currency_code text not null default 'BDT' check (currency_code = 'BDT'),
  subtotal numeric(18,2) not null check (subtotal >= 0),
  vat_applicable boolean not null default false,
  vat_rule_reference text,
  vat_rule_version text,
  vat_classification text,
  vat_effective_date date,
  vat_rate_basis_points integer,
  vat_treatment text check (vat_treatment is null or vat_treatment in ('inclusive','exclusive')),
  vat_amount numeric(18,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(18,2) not null check (total_amount >= 0),
  approval_status text not null default 'draft'
    check (approval_status in ('draft','pending_approval','approved','rejected','cancelled')),
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint primary_invoices_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_invoices_order_tenant_distributor_fk
    foreign key (order_id, company_id, concern_id, distributor_id, distributor_location_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id, distributor_location_id) on delete restrict,
  constraint primary_invoices_concern_number_uq unique (concern_id, invoice_number),
  constraint primary_invoices_composite_identity_uq
    unique (id, company_id, concern_id, distributor_id),
  constraint primary_invoices_order_location_identity_uq
    unique (id, order_id, distributor_location_id, company_id, concern_id, distributor_id),
  constraint primary_invoices_approval_consistency_ck check (
    (approval_status = 'approved' and approved_by is not null and approved_at is not null)
    or
    (approval_status <> 'approved' and approved_by is null and approved_at is null)
  ),
  constraint primary_invoices_vat_provenance_ck check (
    (vat_applicable
      and vat_rule_reference is not null
      and vat_rule_version is not null
      and vat_classification is not null
      and vat_effective_date is not null
      and vat_rate_basis_points between 1 and 100000
      and vat_treatment is not null)
    or
    (not vat_applicable
      and vat_rule_reference is null
      and vat_rule_version is null
      and vat_classification is null
      and vat_effective_date is null
      and vat_rate_basis_points is null
      and vat_treatment is null
      and vat_amount = 0)
  )
);

-- Invoice identity must agree with the source order identity. Location is
-- checked against the canonical Distributor mapping by trusted server logic,
-- pending live shared-schema verification.
create index primary_invoices_distributor_created_idx
  on public.primary_invoices(company_id, concern_id, distributor_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. Invoice lines link to both the invoice and exact source order line.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  source_order_line_id uuid not null,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_invoice_lines_invoice_fk
    foreign key (invoice_id, order_id, distributor_location_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, order_id, distributor_location_id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_invoice_lines_order_line_fk
    foreign key (source_order_line_id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id)
    references public.primary_order_lines(id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id)
    on delete restrict,
  constraint primary_invoice_lines_invoice_sku_uq unique (invoice_id, sku_id)
);
create index primary_invoice_lines_invoice_idx
  on public.primary_invoice_lines(company_id, concern_id, invoice_id);

-- ---------------------------------------------------------------------------
-- 7. Append-only invoice events. No role snapshot from client.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_events (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in (
    'created','submitted_for_approval','approved','rejected','cancelled'
  )),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint primary_invoice_events_invoice_fk
    foreign key (invoice_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_invoice_events_history_idx
  on public.primary_invoice_events(company_id, concern_id, invoice_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 8. Immutable event guard. This blocks UPDATE/DELETE regardless of caller;
-- privileged owner/service paths still require separate privilege review.
-- ---------------------------------------------------------------------------
create function public.primary_document_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document events are append-only';
end;
$$;

create trigger trg_primary_order_events_immutable
before update or delete on public.primary_order_events
for each row execute function public.primary_document_event_immutable();

create trigger trg_primary_invoice_events_immutable
before update or delete on public.primary_invoice_events
for each row execute function public.primary_document_event_immutable();

-- Immutable commercial snapshots: updates may change only the explicitly
-- permitted workflow columns on headers. This guard intentionally makes no
-- assumptions about future approval transitions; extend only with a reviewed
-- state-machine migration. No deletes.
create function public.primary_order_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary orders cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_number, new.submitted_by,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.submitted_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_number, old.submitted_by,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.submitted_at) then
    raise exception 'Primary order commercial snapshot is immutable';
  end if;
  return new;
end;
$$;

create trigger trg_primary_order_snapshot_guard
before update or delete on public.primary_orders
for each row execute function public.primary_order_snapshot_guard();

create function public.primary_invoice_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary invoices cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_id, new.invoice_number,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.created_by, new.created_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_id, old.invoice_number,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.created_by, old.created_at) then
    raise exception 'Primary invoice commercial snapshot is immutable';
  end if;
  if new.approval_status = 'approved'
     and old.approval_status <> 'approved'
     and (new.approved_by is null or new.approved_at is null) then
    raise exception 'Approved invoice requires approver and timestamp';
  end if;
  return new;
end;
$$;

create trigger trg_primary_invoice_snapshot_guard
before update or delete on public.primary_invoices
for each row execute function public.primary_invoice_snapshot_guard();

-- Order and invoice line snapshots are fully immutable after insertion.
create function public.primary_document_line_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document lines are immutable; use a compensating document';
end;
$$;

create trigger trg_primary_order_lines_immutable
before update or delete on public.primary_order_lines
for each row execute function public.primary_document_line_immutable();

create trigger trg_primary_invoice_lines_immutable
before update or delete on public.primary_invoice_lines
for each row execute function public.primary_document_line_immutable();

-- Approval status transitions are disabled until the user approves the
-- workflow and a permission-checking atomic state machine is implemented.
create function public.primary_invoice_status_freeze()
returns trigger
language plpgsql
set search_path = pg_catalog
as $
begin
  if new.approval_status is distinct from old.approval_status
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at then
    raise exception 'Invoice approval workflow is not enabled in this draft';
  end if;
  return new;
end;
$;
create trigger trg_primary_invoice_status_freeze
before update on public.primary_invoices
for each row execute function public.primary_invoice_status_freeze();

-- ---------------------------------------------------------------------------
-- 8A. Immutable idempotency identity and one-way completion binding.

create function public.primary_order_idempotency_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary idempotency records cannot be deleted';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.actor_user_id,
         new.operation_key, new.idempotency_key, new.request_fingerprint, new.created_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.actor_user_id,
         old.operation_key, old.idempotency_key, old.request_fingerprint, old.created_at) then
    raise exception 'Primary idempotency identity and fingerprint are immutable';
  end if;
  if old.request_state = 'completed' then
    raise exception 'Completed idempotency records are immutable';
  end if;
  if not (old.request_state = 'processing' and new.request_state = 'completed'
      and old.result_order_id is null and new.result_order_id is not null
      and old.completed_at is null and new.completed_at is not null) then
    raise exception 'Only processing to completed idempotency transition is allowed';
  end if;
  return new;
end;
$;
create trigger trg_primary_order_idempotency_guard
before update or delete on public.primary_order_idempotency
for each row execute function public.primary_order_idempotency_guard();

-- ---------------------------------------------------------------------------
-- 9. RLS and privileges: no client policies and no direct client writes.
-- Exact function owner/EXECUTE grants are intentionally deferred.
-- ---------------------------------------------------------------------------
alter table public.primary_orders enable row level security;
alter table public.primary_order_idempotency enable row level security;
alter table public.primary_order_lines enable row level security;
alter table public.primary_order_events enable row level security;
alter table public.primary_invoices enable row level security;
alter table public.primary_invoice_lines enable row level security;
alter table public.primary_invoice_events enable row level security;

revoke all on public.primary_orders, public.primary_order_idempotency,
  public.primary_order_lines, public.primary_order_events,
  public.primary_invoices, public.primary_invoice_lines,
  public.primary_invoice_events
  from public, anon, authenticated;

revoke all on function public.primary_document_event_immutable() from public, anon, authenticated;
revoke all on function public.primary_order_idempotency_guard() from public, anon, authenticated;
revoke all on function public.primary_invoice_status_freeze() from public, anon, authenticated;
revoke all on function public.primary_order_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_invoice_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_document_line_immutable() from public, anon, authenticated;

comment on table public.primary_order_idempotency is
  'Immutable actor + tenant + operation idempotency identity; only processing-to-completed binding allowed.';
comment on table public.primary_orders is
  'Standalone Primary Demand order header; DP Rate and VAT snapshots are server-authoritative.';
comment on table public.primary_order_idempotency is
  'Actor + tenant + operation scoped idempotency with canonical request fingerprint.';
comment on table public.primary_order_lines is
  'Immutable Primary order lines; quantity in Cartons to 3 decimal places.';
comment on table public.primary_order_events is
  'Append-only Primary order history; actor is trusted server-derived identity.';
comment on table public.primary_invoices is
  'Primary invoice header; Primary Sales count only after approved status.';
comment on table public.primary_invoice_lines is
  'Invoice lines bound to both invoice and exact source order line.';
comment on table public.primary_invoice_events is
  'Append-only Primary invoice approval and lifecycle history.';

commit;

-- ---------------------------------------------------------------------------
-- 10. Mandatory implementation constraints before any future RPC:
-- - Fingerprint canonicalization and idempotency insert/order creation must be
--   one transaction; same key/different fingerprint must reject.
-- - Actor = auth.uid(); tenant, Distributor, Location, operational role/scope
--   and permissions resolved server-side. Never trust client snapshots.
-- - Distributor -> Location -> tenant -> DB Point -> assigned Depot must be
--   verified against the live canonical shared master mapping.
-- - SKU Master DP Rate only; server reads it and snapshots it. Never TP Rate.
-- - VAT zero if no applicable authorized rule; if applicable but treatment or
--   rule provenance is unknown, reject. Server computes arithmetic/rounding.
-- - Invoice lines must be copied from the exact source order lines; only
--   authorized invoice approval transition may set approved_by/approved_at.
-- - Do not add an approval chain or permission grants without user approval.
-- - Financial balance and verified payment allocations require locked,
--   reconciled ledger transactions; posted-to-advance payment cannot double count.
-- - No stock reservation/dispatch until all shared Depot stock writers use
--   the same proven batch-row locking protocol.
-- - No client read policies until tenant-scoped read contract is reviewed.
-- - Test owner/service-role bypass, trigger ownership, SECURITY DEFINER
--   functions, grants and concurrency against the intended database.
--
-- NOT EXECUTED. No migration, RPC, permission, live data or deployment changed.
),
  result_order_id uuid,
  request_state text not null default 'completed'
    check (request_state in ('processing','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint primary_order_idempotency_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_order_idempotency_identity_uq
    unique (company_id, concern_id, actor_user_id, operation_key, idempotency_key),
  constraint primary_order_idempotency_result_fk
    foreign key (result_order_id, company_id, concern_id)
    references public.primary_orders(id, company_id, concern_id) on delete restrict,
  constraint primary_order_idempotency_state_ck check (
    (request_state = 'processing' and result_order_id is null and completed_at is null)
    or (request_state = 'completed' and result_order_id is not null and completed_at is not null)
  )
);
-- ---------------------------------------------------------------------------
-- 3. Order lines. Tenant and Distributor identity are part of the FK.
-- ---------------------------------------------------------------------------
create table public.primary_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_order_lines_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_order_lines_order_sku_uq unique (order_id, sku_id),
  constraint primary_order_lines_composite_identity_uq
    unique (id, order_id, company_id, concern_id, distributor_id, sku_id)
);
create index primary_order_lines_order_idx
  on public.primary_order_lines(company_id, concern_id, order_id);

-- ---------------------------------------------------------------------------
-- 4. Append-only order events. Actor role is intentionally not accepted as
-- client data; trusted RPC may add a separately verified role snapshot later.
-- ---------------------------------------------------------------------------
create table public.primary_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in ('submitted')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null check (to_status = 'submitted'),
  reason text not null default '',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint primary_order_events_order_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_order_events_history_idx
  on public.primary_order_events(company_id, concern_id, order_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Invoice header. Invoice approval is a distinct process. Approval actor
-- and timestamp are both null until approved. No approval grants are seeded.
-- ---------------------------------------------------------------------------
create table public.primary_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  distributor_location_id uuid not null,
  order_id uuid not null unique,
  invoice_number text not null,
  currency_code text not null default 'BDT' check (currency_code = 'BDT'),
  subtotal numeric(18,2) not null check (subtotal >= 0),
  vat_applicable boolean not null default false,
  vat_rule_reference text,
  vat_rule_version text,
  vat_classification text,
  vat_effective_date date,
  vat_rate_basis_points integer,
  vat_treatment text check (vat_treatment is null or vat_treatment in ('inclusive','exclusive')),
  vat_amount numeric(18,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(18,2) not null check (total_amount >= 0),
  approval_status text not null default 'draft'
    check (approval_status in ('draft','pending_approval','approved','rejected','cancelled')),
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint primary_invoices_concern_company_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_invoices_order_tenant_distributor_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_invoices_concern_number_uq unique (concern_id, invoice_number),
  constraint primary_invoices_composite_identity_uq
    unique (id, company_id, concern_id, distributor_id),
  constraint primary_invoices_approval_consistency_ck check (
    (approval_status = 'approved' and approved_by is not null and approved_at is not null)
    or
    (approval_status <> 'approved' and approved_by is null and approved_at is null)
  ),
  constraint primary_invoices_vat_provenance_ck check (
    (vat_applicable
      and vat_rule_reference is not null
      and vat_rule_version is not null
      and vat_classification is not null
      and vat_effective_date is not null
      and vat_rate_basis_points between 1 and 100000
      and vat_treatment is not null)
    or
    (not vat_applicable
      and vat_rule_reference is null
      and vat_rule_version is null
      and vat_classification is null
      and vat_effective_date is null
      and vat_rate_basis_points is null
      and vat_treatment is null
      and vat_amount = 0)
  )
);

-- Invoice identity must agree with the source order identity. Location is
-- checked against the canonical Distributor mapping by trusted server logic,
-- pending live shared-schema verification.
create index primary_invoices_distributor_created_idx
  on public.primary_invoices(company_id, concern_id, distributor_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. Invoice lines link to both the invoice and exact source order line.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  order_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  source_order_line_id uuid not null,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (
    quantity_cartons > 0 and quantity_cartons = round(quantity_cartons, 3)
  ),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_invoice_lines_invoice_fk
    foreign key (invoice_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_invoice_lines_order_line_fk
    foreign key (source_order_line_id, order_id, company_id, concern_id, distributor_id, sku_id)
    references public.primary_order_lines(id, order_id, company_id, concern_id, distributor_id, sku_id)
    on delete restrict,
  constraint primary_invoice_lines_invoice_sku_uq unique (invoice_id, sku_id)
);
create index primary_invoice_lines_invoice_idx
  on public.primary_invoice_lines(company_id, concern_id, invoice_id);

-- ---------------------------------------------------------------------------
-- 7. Append-only invoice events. No role snapshot from client.
-- ---------------------------------------------------------------------------
create table public.primary_invoice_events (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  action text not null check (action in (
    'created','submitted_for_approval','approved','rejected','cancelled'
  )),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint primary_invoice_events_invoice_fk
    foreign key (invoice_id, company_id, concern_id, distributor_id)
    references public.primary_invoices(id, company_id, concern_id, distributor_id) on delete restrict
);
create index primary_invoice_events_history_idx
  on public.primary_invoice_events(company_id, concern_id, invoice_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 8. Immutable event guard. This blocks UPDATE/DELETE regardless of caller;
-- privileged owner/service paths still require separate privilege review.
-- ---------------------------------------------------------------------------
create function public.primary_document_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document events are append-only';
end;
$$;

create trigger trg_primary_order_events_immutable
before update or delete on public.primary_order_events
for each row execute function public.primary_document_event_immutable();

create trigger trg_primary_invoice_events_immutable
before update or delete on public.primary_invoice_events
for each row execute function public.primary_document_event_immutable();

-- Immutable commercial snapshots: updates may change only the explicitly
-- permitted workflow columns on headers. This guard intentionally makes no
-- assumptions about future approval transitions; extend only with a reviewed
-- state-machine migration. No deletes.
create function public.primary_order_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary orders cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_number, new.submitted_by,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.submitted_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_number, old.submitted_by,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.submitted_at) then
    raise exception 'Primary order commercial snapshot is immutable';
  end if;
  return new;
end;
$$;

create trigger trg_primary_order_snapshot_guard
before update or delete on public.primary_orders
for each row execute function public.primary_order_snapshot_guard();

create function public.primary_invoice_snapshot_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Primary invoices cannot be deleted; use an approved compensating flow';
  end if;
  if row(new.id, new.company_id, new.concern_id, new.distributor_id,
         new.distributor_location_id, new.order_id, new.invoice_number,
         new.currency_code, new.subtotal, new.vat_applicable, new.vat_rule_reference,
         new.vat_rule_version, new.vat_classification, new.vat_effective_date,
         new.vat_rate_basis_points, new.vat_treatment, new.vat_amount,
         new.total_amount, new.created_by, new.created_at)
     is distinct from
     row(old.id, old.company_id, old.concern_id, old.distributor_id,
         old.distributor_location_id, old.order_id, old.invoice_number,
         old.currency_code, old.subtotal, old.vat_applicable, old.vat_rule_reference,
         old.vat_rule_version, old.vat_classification, old.vat_effective_date,
         old.vat_rate_basis_points, old.vat_treatment, old.vat_amount,
         old.total_amount, old.created_by, old.created_at) then
    raise exception 'Primary invoice commercial snapshot is immutable';
  end if;
  if new.approval_status = 'approved'
     and old.approval_status <> 'approved'
     and (new.approved_by is null or new.approved_at is null) then
    raise exception 'Approved invoice requires approver and timestamp';
  end if;
  return new;
end;
$$;

create trigger trg_primary_invoice_snapshot_guard
before update or delete on public.primary_invoices
for each row execute function public.primary_invoice_snapshot_guard();

-- Order and invoice line snapshots are fully immutable after insertion.
create function public.primary_document_line_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary document lines are immutable; use a compensating document';
end;
$$;

create trigger trg_primary_order_lines_immutable
before update or delete on public.primary_order_lines
for each row execute function public.primary_document_line_immutable();

create trigger trg_primary_invoice_lines_immutable
before update or delete on public.primary_invoice_lines
for each row execute function public.primary_document_line_immutable();

-- ---------------------------------------------------------------------------
-- 9. RLS and privileges: no client policies and no direct client writes.
-- Exact function owner/EXECUTE grants are intentionally deferred.
-- ---------------------------------------------------------------------------
alter table public.primary_orders enable row level security;
alter table public.primary_order_idempotency enable row level security;
alter table public.primary_order_lines enable row level security;
alter table public.primary_order_events enable row level security;
alter table public.primary_invoices enable row level security;
alter table public.primary_invoice_lines enable row level security;
alter table public.primary_invoice_events enable row level security;

revoke all on public.primary_orders, public.primary_order_idempotency,
  public.primary_order_lines, public.primary_order_events,
  public.primary_invoices, public.primary_invoice_lines,
  public.primary_invoice_events
  from public, anon, authenticated;

revoke all on function public.primary_document_event_immutable() from public, anon, authenticated;
revoke all on function public.primary_order_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_invoice_snapshot_guard() from public, anon, authenticated;
revoke all on function public.primary_document_line_immutable() from public, anon, authenticated;

comment on table public.primary_orders is
  'Standalone Primary Demand order header; DP Rate and VAT snapshots are server-authoritative.';
comment on table public.primary_order_idempotency is
  'Actor + tenant + operation scoped idempotency with canonical request fingerprint.';
comment on table public.primary_order_lines is
  'Immutable Primary order lines; quantity in Cartons to 3 decimal places.';
comment on table public.primary_order_events is
  'Append-only Primary order history; actor is trusted server-derived identity.';
comment on table public.primary_invoices is
  'Primary invoice header; Primary Sales count only after approved status.';
comment on table public.primary_invoice_lines is
  'Invoice lines bound to both invoice and exact source order line.';
comment on table public.primary_invoice_events is
  'Append-only Primary invoice approval and lifecycle history.';

commit;

-- ---------------------------------------------------------------------------
-- 10. Mandatory implementation constraints before any future RPC:
-- - Fingerprint canonicalization and idempotency insert/order creation must be
--   one transaction; same key/different fingerprint must reject.
-- - Actor = auth.uid(); tenant, Distributor, Location, operational role/scope
--   and permissions resolved server-side. Never trust client snapshots.
-- - Distributor -> Location -> tenant -> DB Point -> assigned Depot must be
--   verified against the live canonical shared master mapping.
-- - SKU Master DP Rate only; server reads it and snapshots it. Never TP Rate.
-- - VAT zero if no applicable authorized rule; if applicable but treatment or
--   rule provenance is unknown, reject. Server computes arithmetic/rounding.
-- - Invoice lines must be copied from the exact source order lines; only
--   authorized invoice approval transition may set approved_by/approved_at.
-- - Do not add an approval chain or permission grants without user approval.
-- - Financial balance and verified payment allocations require locked,
--   reconciled ledger transactions; posted-to-advance payment cannot double count.
-- - No stock reservation/dispatch until all shared Depot stock writers use
--   the same proven batch-row locking protocol.
-- - No client read policies until tenant-scoped read contract is reviewed.
-- - Test owner/service-role bypass, trigger ownership, SECURITY DEFINER
--   functions, grants and concurrency against the intended database.
--
-- NOT EXECUTED. No migration, RPC, permission, live data or deployment changed.

-- V3 REMAINING SECURITY GATES:
-- Invoice line now binds invoice and source order line to the same order,
-- Distributor, tenant and Distributor Location through composite FKs.
-- VAT applicable branch explicitly rejects NULL rate. Idempotency fingerprint
-- is lowercase SHA-256 hex format and identity is immutable; only a one-way
-- processing -> completed result binding is allowed.
-- Still unresolved and intentionally NOT implemented here:
-- * Trusted invoice/order state-machine RPCs and actor permission checks.
-- * Live canonical Distributor/Location/tenant mapping verification.
-- * Exact subtotal/line/VAT arithmetic and approved rounding implementation.
-- * RLS FORCE/owner/service-role threat model and deployed grants.
-- * Financial ledger locking and all shared Depot stock writer coordination.
-- * User approval of invoice/order approval routing and permission grants.
-- Therefore V3 remains a review draft, not deployable SQL.
