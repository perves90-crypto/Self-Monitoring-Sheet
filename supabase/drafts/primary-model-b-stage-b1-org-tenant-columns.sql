-- MODEL B STAGE B1 — REVIEW DRAFT ONLY; NOT A MIGRATION.
-- Do not move this file into supabase/migrations or execute it without explicit approval.
-- Additive nullable ownership foundation. No legacy tenant mapping or backfill occurs.
-- Intended target: a disposable copy of the exact application schema baseline.

begin;

alter table public.org_units
  add column if not exists company_id uuid,
  add column if not exists concern_id uuid;

-- A composite unique key is required as the target of the same-tenant parent FK.
-- Existing id remains the primary key. NULL ownership is intentionally allowed
-- during the legacy mapping phase.
create unique index if not exists org_units_id_company_concern_uq
  on public.org_units (id, company_id, concern_id);

create index if not exists org_units_company_concern_parent_idx
  on public.org_units (company_id, concern_id, parent_id);

-- Constraint names are checked explicitly to keep the draft re-runnable.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.org_units'::regclass
      and conname = 'org_units_concern_company_fk'
  ) then
    alter table public.org_units
      add constraint org_units_concern_company_fk
      foreign key (concern_id, company_id)
      references public.concerns (id, company_id)
      on update restrict on delete restrict
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.org_units'::regclass
      and conname = 'org_units_parent_same_tenant_fk'
  ) then
    alter table public.org_units
      add constraint org_units_parent_same_tenant_fk
      foreign key (parent_id, company_id, concern_id)
      references public.org_units (id, company_id, concern_id)
      on update restrict on delete restrict
      not valid;
  end if;
end $$;

comment on column public.org_units.company_id is
  'Model B tenant owner. Nullable during approved legacy mapping; never infer from labels.';
comment on column public.org_units.concern_id is
  'Model B Concern owner. Must belong to company_id; nullable only during mapping phase.';

-- Deliberately omitted from Stage B1:
-- * NOT NULL / CHECK validation (legacy rows are not mapped yet).
-- * Any default Company/Concern.
-- * Backfill from Zone names, codes, geography or current user.
-- * Parent unit-type / cycle trigger (separate reviewed stage).
-- * RLS policy or client write grants.
-- * user_scope_assignments changes.
-- * Distributor / Location / Depot changes.
-- * Any Primary Demand enablement.

-- Before committing this draft in a disposable test database, verify:
--   1. companies and concerns exist with UNIQUE (id, company_id).
--   2. org_units.id is the existing primary key.
--   3. the composite unique index is valid and referenced constraints are NOT VALID.
--   4. all existing org_units rows remain byte-for-byte unchanged except new NULL columns.
-- Roll back by default during initial review:
rollback;
