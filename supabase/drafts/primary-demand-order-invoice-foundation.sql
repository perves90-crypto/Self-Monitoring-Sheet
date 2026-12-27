-- NON-EXECUTABLE REVIEW DRAFT — Primary Demand / DB Order System
-- Location: supabase/drafts (never auto-applied by Supabase CLI).
-- Do not move to supabase/migrations until the unresolved prerequisites in
-- docs/PRIMARY-DB-SCHEMA-BLUEPRINT.md and the account/approval specifications are approved.
-- This draft creates ONLY the order + invoice document foundation.
-- It does not alter Supply Chain Demand, stock, IMS, Daily Sales, or Target workflows.
--
-- Verified shared master identities from repository migrations:
--   concerns(id, company_id), concerns UNIQUE(id, company_id)
--   supply_chain_locations(id uuid), supply_chain_distributors(id uuid)
--   sku_items(id uuid), sku_items(sku_code, dp_rate)
-- Tenant ownership and Distributor-to-location consistency for shared Distributor/location
-- rows must still be checked server-side against active concern membership and canonical mapping.
-- Composite tenant FKs are added for Primary-owned document relationships below.
-- No client write policy is intentionally created here.

begin;

create table if not exists public.primary_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  order_number text not null,
  idempotency_key text not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  distributor_location_id uuid not null references public.supply_chain_locations(id) on delete restrict,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  submitted_as_role text not null check (submitted_as_role in ('rsm','asm','so','distributor')),
  currency_code text not null default 'BDT' check (currency_code = 'BDT'),
  subtotal numeric(18,2) not null default 0 check (subtotal >= 0),
  vat_applicable boolean not null default false,
  vat_rate_basis_points integer check (vat_rate_basis_points is null or vat_rate_basis_points between 1 and 100000),
  vat_treatment text check (vat_treatment is null or vat_treatment in ('inclusive','exclusive')),
  vat_amount numeric(18,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(18,2) not null default 0 check (total_amount >= 0),
  workflow_status text not null default 'submitted'
    check (workflow_status in ('submitted','pending_review','returned','approved','rejected','cancelled','invoiced')),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint primary_orders_concern_company_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict,
  constraint primary_orders_concern_order_number_uq unique (concern_id, order_number),
  constraint primary_orders_id_tenant_distributor_uq unique (id, company_id, concern_id, distributor_id),
  constraint primary_orders_submitter_idempotency_uq unique (submitted_by, idempotency_key),
  constraint primary_orders_vat_consistency_ck check (
    (vat_applicable and vat_rate_basis_points is not null and vat_treatment is not null)
    or (not vat_applicable and vat_amount = 0)
  )
);

create index if not exists primary_orders_distributor_created_idx
  on public.primary_orders(concern_id, distributor_id, created_at desc);
create index if not exists primary_orders_status_created_idx
  on public.primary_orders(concern_id, workflow_status, created_at desc);
create index if not exists primary_orders_submitter_created_idx
  on public.primary_orders(submitted_by, created_at desc);

create table if not exists public.primary_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (quantity_cartons > 0),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_order_lines_order_sku_uq unique (order_id, sku_id),
  constraint primary_order_lines_order_tenant_fk foreign key (order_id) references public.primary_orders(id) on delete restrict
);
create index if not exists primary_order_lines_order_idx on public.primary_order_lines(order_id);

create table if not exists public.primary_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.primary_orders(id) on delete restrict,
  action text not null check (action in ('submitted','reviewed','returned','approved','rejected','cancelled','invoice_created')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  actor_role_snapshot text not null,
  from_status text,
  to_status text not null,
  reason text not null default '',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists primary_order_events_history_idx
  on public.primary_order_events(order_id, created_at desc);

create table if not exists public.primary_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  order_id uuid not null unique,
  invoice_number text not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  distributor_location_id uuid not null references public.supply_chain_locations(id) on delete restrict,
  currency_code text not null default 'BDT' check (currency_code = 'BDT'),
  subtotal numeric(18,2) not null check (subtotal >= 0),
  vat_applicable boolean not null default false,
  vat_rate_basis_points integer check (vat_rate_basis_points is null or vat_rate_basis_points between 1 and 100000),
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
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict,
  constraint primary_invoices_order_tenant_distributor_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_invoices_concern_number_uq unique (concern_id, invoice_number),
  constraint primary_invoices_approval_consistency_ck check (
    (approval_status = 'approved' and approved_by is not null and approved_at is not null)
    or (approval_status <> 'approved' and approved_at is null)
  ),
  constraint primary_invoices_vat_consistency_ck check (
    (vat_applicable and vat_rate_basis_points is not null and vat_treatment is not null)
    or (not vat_applicable and vat_amount = 0)
  )
);

create table if not exists public.primary_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.primary_invoices(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  sku_code_snapshot text not null,
  sku_name_snapshot text not null,
  quantity_cartons numeric(18,3) not null check (quantity_cartons > 0),
  dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  created_at timestamptz not null default now(),
  constraint primary_invoice_lines_invoice_sku_uq unique (invoice_id, sku_id)
);

create table if not exists public.primary_invoice_events (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.primary_invoices(id) on delete restrict,
  action text not null check (action in ('created','submitted_for_approval','approved','rejected','cancelled')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  actor_role_snapshot text not null,
  from_status text,
  to_status text not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);

-- RLS enabled, with no policies: default-deny for all client roles.
-- Writes and scoped reads must be exposed only through separately reviewed RPCs.
alter table public.primary_orders enable row level security;
alter table public.primary_order_lines enable row level security;
alter table public.primary_order_events enable row level security;
alter table public.primary_invoices enable row level security;
alter table public.primary_invoice_lines enable row level security;
alter table public.primary_invoice_events enable row level security;

revoke all on public.primary_orders, public.primary_order_lines, public.primary_order_events,
  public.primary_invoices, public.primary_invoice_lines, public.primary_invoice_events
  from public, anon, authenticated;

comment on table public.primary_orders is
  'Standalone Primary Demand order documents; intentionally separate from Supply Chain Demand.';
comment on table public.primary_order_lines is
  'Server-snapshotted SKU identity and DP Rate; client-provided price is never authoritative.';
comment on table public.primary_invoices is
  'Primary invoice documents; Primary Sales recognition occurs only after approved status.';
comment on table public.primary_order_events is
  'Append-only workflow history; direct client mutation is not granted.';
comment on table public.primary_invoice_events is
  'Invoice approval/rejection audit history; direct client mutation is not granted.';

commit;
