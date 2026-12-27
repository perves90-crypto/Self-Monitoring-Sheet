-- NON-EXECUTABLE REVIEW DRAFT — Primary Permission Registry
-- This is a design artifact, NOT a migration. Do not apply to any database.
-- No grants are seeded. No role aliases are assumed. All client access is denied.
begin;

create table if not exists public.primary_permission_definitions (
  permission_key text primary key,
  description text not null,
  is_sensitive boolean not null default false,
  requires_explicit_owner_approval boolean not null default true,
  created_at timestamptz not null default now(),
  constraint primary_permission_key_namespace_ck
    check (permission_key like 'primary.%' and length(permission_key) between 9 and 120)
);

create table if not exists public.primary_permission_grants (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  permission_key text not null references public.primary_permission_definitions(permission_key) on delete restrict,
  subject_kind text not null check (subject_kind in ('user','operational_role','distributor_user')),
  subject_user_id uuid references auth.users(id) on delete restrict,
  subject_role_key text,
  scope_kind text not null check (scope_kind in ('tenant','region','area','db_point','distributor')),
  scope_org_unit_id uuid,
  scope_distributor_id uuid references public.supply_chain_distributors(id) on delete restrict,
  is_active boolean not null default false,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  granted_by uuid references auth.users(id) on delete restrict,
  grant_reason text,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint primary_permission_grants_tenant_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint primary_permission_grants_subject_shape_ck check (
    (subject_kind = 'user' and subject_user_id is not null and subject_role_key is null)
    or (subject_kind = 'operational_role' and subject_user_id is null
        and subject_role_key is not null and length(btrim(subject_role_key)) > 0)
    or (subject_kind = 'distributor_user' and subject_user_id is not null and subject_role_key is null)
  ),
  constraint primary_permission_grants_scope_shape_ck check (
    (scope_kind in ('tenant','region','area','db_point') and scope_distributor_id is null)
    or (scope_kind = 'distributor' and scope_distributor_id is not null
        and scope_org_unit_id is null)
  ),
  constraint primary_permission_grants_validity_ck check (
    valid_until is null or valid_until > valid_from
  ),
  constraint primary_permission_grants_revocation_ck check (
    (revoked_at is null and revoked_by is null)
    or (revoked_at is not null and revoked_by is not null and is_active = false)
  )
);

create index if not exists primary_permission_grants_lookup_idx
  on public.primary_permission_grants
  (company_id, concern_id, permission_key, subject_kind, is_active, valid_from, valid_until);

create index if not exists primary_permission_grants_user_idx
  on public.primary_permission_grants
  (company_id, concern_id, subject_user_id, permission_key)
  where subject_user_id is not null;

create index if not exists primary_permission_grants_role_idx
  on public.primary_permission_grants
  (company_id, concern_id, subject_role_key, permission_key)
  where subject_role_key is not null;

create table if not exists public.primary_permission_grant_events (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid not null references public.primary_permission_grants(id) on delete restrict,
  event_key text not null check (event_key in ('created','activated','revoked','expired')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null check (length(btrim(reason)) between 5 and 1000),
  event_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object')
);

create index if not exists primary_permission_grant_events_history_idx
  on public.primary_permission_grant_events(grant_id, event_at);

alter table public.primary_permission_definitions enable row level security;
alter table public.primary_permission_grants enable row level security;
alter table public.primary_permission_grant_events enable row level security;

revoke all on public.primary_permission_definitions,
  public.primary_permission_grants,
  public.primary_permission_grant_events
  from public, anon, authenticated;

comment on table public.primary_permission_definitions is
  'Primary-only permission catalogue. Permission keys are not role grants.';
comment on table public.primary_permission_grants is
  'Tenant-bound Primary grants. No rows are seeded; no access until reviewed server RPCs and policies exist.';
comment on table public.primary_permission_grant_events is
  'Append-only audit trail for future Primary permission grant lifecycle events.';

commit;

-- REVIEW GATES:
-- A. Verify live Company/Concern, membership, user_scope_assignments and Distributor DDL.
-- B. Normalize actual SO/ASM/RSM aliases from deployed data; never guess aliases.
-- C. Resolve active tenant membership for Distributor users and fix provisioning first.
-- D. Define exact scope ancestry join against deployed org_units schema.
-- E. Add SECURITY DEFINER helpers only after A-D; auth.uid() is the sole actor source.
-- F. Helpers must reject inactive/ambiguous memberships, multiple conflicting active
--    assignments, cross-tenant scope, stale assignments and client-supplied actor/role.
-- G. No generic Admin bypass. Admin grants must reference verified existing permissions
--    and an explicit Primary permission key.
-- H. Only primary.order.submit is approved for RSM/ASM/SO/Distributor. Do not seed
--    grants until identity and tenant provisioning checks pass.
-- I. All other permission keys remain ungranted pending explicit user decisions.
-- J. Do not deploy or apply this draft without a separate explicit approval.
