-- NON-EXECUTABLE REVIEW DRAFT — Primary financial foundation.
-- Store under supabase/drafts; NEVER apply with Supabase CLI.
-- No account activation, opening balance import, live payment processing or order RPC.
-- Independent of Supply Chain Demand and all existing sales/IMS/stock ledgers.
--
-- Shared IDs verified in repository history:
--   public.concerns(id, company_id) has UNIQUE(id, company_id)
--   public.supply_chain_distributors(id) exists.
-- Distributor-to-tenant canonical mapping still requires server-side validation
-- against the current distributor/location DDL before any executable migration.
-- Per-payment reservation allocations are represented explicitly; the aggregate
-- reservation payment amount must be reconciled against child allocation rows by RPC.

begin;

create table if not exists public.primary_credit_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  credit_limit numeric(18,2) check (credit_limit is null or credit_limit >= 0),
  advance_balance numeric(18,2) not null default 0 check (advance_balance >= 0),
  unused_credit_balance numeric(18,2) not null default 0 check (unused_credit_balance >= 0),
  used_credit numeric(18,2) not null default 0 check (used_credit >= 0),
  account_status text not null default 'setup_required'
    check (account_status in ('setup_required','active','suspended','closed')),
  account_version bigint not null default 1 check (account_version > 0),
  opening_effective_date date,
  reconciliation_batch_id uuid,
  source_reference text,
  verified_by uuid references auth.users(id) on delete restrict,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint primary_credit_accounts_concern_company_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict,
  constraint primary_credit_accounts_distributor_uq unique (company_id, concern_id, distributor_id),
  constraint primary_credit_accounts_id_tenant_uq unique (id, company_id, concern_id, distributor_id),
  constraint primary_credit_accounts_activation_gate_ck check (
    account_status <> 'active'
    or (opening_effective_date is not null
        and reconciliation_batch_id is not null
        and source_reference is not null
        and verified_by is not null
        and verified_at is not null)
  )
);
create index if not exists primary_credit_accounts_status_idx
  on public.primary_credit_accounts(company_id, concern_id, account_status);

create table if not exists public.primary_online_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  provider_key text not null,
  payment_reference text not null,
  amount numeric(18,2) not null check (amount > 0),
  verified_amount numeric(18,2) not null default 0 check (verified_amount >= 0 and verified_amount <= amount),
  payment_status text not null default 'submitted'
    check (payment_status in ('submitted','under_review','verified','posted_to_advance','available_unallocated','reserved','allocated','reversed','failed')),
  reserved_amount numeric(18,2) not null default 0 check (reserved_amount >= 0),
  allocated_amount numeric(18,2) not null default 0 check (allocated_amount >= 0),
  proof_object_path text,
  verified_by uuid references auth.users(id) on delete restrict,
  verified_at timestamptz,
  posted_to_advance_at timestamptz,
  source_import_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint primary_online_payments_concern_company_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict,
  constraint primary_online_payments_reference_uq unique (company_id, concern_id, provider_key, payment_reference),
  constraint primary_online_payments_id_tenant_uq unique (id, company_id, concern_id, distributor_id),
  constraint primary_online_payments_reservation_bounds_ck
    check (reserved_amount + allocated_amount <= verified_amount),
  constraint primary_online_payments_verified_state_ck
    check (payment_status not in ('verified','posted_to_advance','available_unallocated','reserved','allocated')
      or (verified_amount > 0 and verified_by is not null and verified_at is not null)),
  constraint primary_online_payments_advance_state_ck
    check (payment_status <> 'posted_to_advance' or posted_to_advance_at is not null)
);
create index if not exists primary_online_payments_available_idx
  on public.primary_online_payments(company_id, concern_id, distributor_id, created_at)
  where payment_status = 'available_unallocated';

create table if not exists public.primary_credit_reservations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  order_id uuid not null,
  reservation_key text not null,
  total_amount numeric(18,2) not null check (total_amount > 0),
  advance_amount numeric(18,2) not null default 0 check (advance_amount >= 0),
  unused_credit_amount numeric(18,2) not null default 0 check (unused_credit_amount >= 0),
  online_payment_amount numeric(18,2) not null default 0 check (online_payment_amount >= 0),
  reservation_status text not null default 'reserved'
    check (reservation_status in ('reserved','consumed','released')),
  created_at timestamptz not null default now(),
  consumed_at timestamptz,
  released_at timestamptz,
  constraint primary_credit_reservations_concern_company_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict,
  constraint primary_credit_reservations_order_uq unique (order_id),
  constraint primary_credit_reservations_id_tenant_distributor_uq unique (id, company_id, concern_id, distributor_id),
  constraint primary_credit_reservations_key_uq unique (company_id, concern_id, reservation_key),
  constraint primary_credit_reservations_order_tenant_fk
    foreign key (order_id, company_id, concern_id, distributor_id)
    references public.primary_orders(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_credit_reservations_amount_split_ck
    check (total_amount = advance_amount + unused_credit_amount + online_payment_amount),
  constraint primary_credit_reservations_terminal_time_ck check (
    (reservation_status = 'reserved' and consumed_at is null and released_at is null)
    or (reservation_status = 'consumed' and consumed_at is not null and released_at is null)
    or (reservation_status = 'released' and released_at is not null and consumed_at is null)
  )
);
create index if not exists primary_credit_reservations_open_idx
  on public.primary_credit_reservations(company_id, concern_id, distributor_id, created_at)
  where reservation_status = 'reserved';

-- Explicit per-payment allocation rows prevent aggregate-only reservations from
-- obscuring which verified payment funds a given order. RPCs must lock both the
-- payment row and credit-account row before inserting/updating allocations.
create table if not exists public.primary_credit_reservation_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null,
  reservation_id uuid not null,
  payment_id uuid not null,
  amount numeric(18,2) not null check (amount > 0),
  allocation_status text not null default 'reserved'
    check (allocation_status in ('reserved','allocated','released')),
  created_at timestamptz not null default now(),
  released_at timestamptz,
  constraint primary_credit_reservation_payments_reservation_fk
    foreign key (reservation_id, company_id, concern_id, distributor_id)
    references public.primary_credit_reservations(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_credit_reservation_payments_payment_fk
    foreign key (payment_id, company_id, concern_id, distributor_id)
    references public.primary_online_payments(id, company_id, concern_id, distributor_id) on delete restrict,
  constraint primary_credit_reservation_payments_release_ck
    check ((allocation_status = 'released' and released_at is not null)
      or (allocation_status <> 'released' and released_at is null))
);
create index if not exists primary_credit_reservation_payments_payment_idx
  on public.primary_credit_reservation_payments(payment_id, allocation_status);

create table if not exists public.primary_credit_adjustments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  adjustment_type text not null check (adjustment_type in ('advance_balance','unused_credit','used_credit','credit_limit')),
  amount numeric(18,2) not null check (amount <> 0),
  reason text not null check (length(btrim(reason)) between 5 and 1000),
  approval_reference text not null,
  approved_by uuid not null references auth.users(id) on delete restrict,
  approved_at timestamptz not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint primary_credit_adjustments_concern_company_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict
);
create index if not exists primary_credit_adjustments_distributor_idx
  on public.primary_credit_adjustments(company_id, concern_id, distributor_id, created_at desc);

create table if not exists public.primary_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  distributor_id uuid not null references public.supply_chain_distributors(id) on delete restrict,
  entry_type text not null check (entry_type in (
    'opening_balance','invoice_debit','cleared_collection_credit',
    'advance_adjustment','unused_credit_adjustment','used_credit_adjustment',
    'credit_limit_adjustment','payment_posted_to_advance','reversal'
  )),
  debit_amount numeric(18,2) not null default 0 check (debit_amount >= 0),
  credit_amount numeric(18,2) not null default 0 check (credit_amount >= 0),
  source_table text not null,
  source_id uuid not null,
  posting_key text not null,
  effective_at timestamptz not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint primary_ledger_entries_concern_company_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict,
  constraint primary_ledger_entries_one_sided_amount_ck
    check ((debit_amount > 0 and credit_amount = 0) or (credit_amount > 0 and debit_amount = 0)),
  constraint primary_ledger_entries_posting_uq unique (company_id, concern_id, posting_key)
);
create index if not exists primary_ledger_entries_statement_idx
  on public.primary_ledger_entries(company_id, concern_id, distributor_id, effective_at, id);

-- Protect event/ledger history from destructive edits. Future corrections use
-- separately approved compensating rows; even service code must not rewrite history.
create or replace function public.primary_reject_financial_history_mutation()
returns trigger language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Primary financial history is append-only; use a compensating entry'
    using errcode = '55000';
end;
$$;
revoke all on function public.primary_reject_financial_history_mutation() from public, anon, authenticated;

drop trigger if exists primary_ledger_entries_immutable on public.primary_ledger_entries;
create trigger primary_ledger_entries_immutable
before update or delete on public.primary_ledger_entries
for each row execute function public.primary_reject_financial_history_mutation();
drop trigger if exists primary_credit_adjustments_immutable on public.primary_credit_adjustments;
create trigger primary_credit_adjustments_immutable
before update or delete on public.primary_credit_adjustments
for each row execute function public.primary_reject_financial_history_mutation();

-- Default-deny. No policies and no client grants. RPCs are intentionally absent
-- until accounting definitions, opening reconciliation and authorization are approved.
alter table public.primary_credit_accounts enable row level security;
alter table public.primary_online_payments enable row level security;
alter table public.primary_credit_reservations enable row level security;
alter table public.primary_credit_reservation_payments enable row level security;
alter table public.primary_credit_adjustments enable row level security;
alter table public.primary_ledger_entries enable row level security;

revoke all on public.primary_credit_accounts, public.primary_online_payments,
  public.primary_credit_reservations, public.primary_credit_reservation_payments, public.primary_credit_adjustments,
  public.primary_ledger_entries from public, anon, authenticated;

comment on table public.primary_credit_accounts is
  'Primary-only Distributor credit account. Defaults to setup_required; never infer spendable opening balances.';
comment on table public.primary_online_payments is
  'Primary-only verified payment evidence and allocation state; posted-to-advance amounts must not be double-counted.';
comment on table public.primary_credit_reservation_payments is
  'Per-payment Primary reservation allocation; aggregate balances alone are not payment-allocation evidence.';
comment on table public.primary_credit_reservations is
  'Primary-only order reservation record; atomic row-locking RPC required before operational use.';
comment on table public.primary_credit_adjustments is
  'Approved Primary financial adjustments; no direct balance overwrite.';
comment on table public.primary_ledger_entries is
  'Append-only Primary financial ledger; statement is a read-only projection.';

commit;
