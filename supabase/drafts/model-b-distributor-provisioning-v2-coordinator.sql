-- DRAFT ONLY — do not apply to any Supabase project.
-- Model B Distributor Provisioning v2: durable idempotency/recovery foundation.
-- No Auth users, Distributor rows, Location rows, memberships, scopes, or finance records are created.
-- Live schema must be re-verified before converting this draft into a migration.

begin;

create table if not exists public.distributor_provisioning_requests_v2 (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  company_id uuid not null,
  concern_id uuid not null,
  idempotency_key text not null,
  payload_sha256 text not null,
  state text not null default 'requested',
  reserved_login_code text,
  auth_user_id uuid references auth.users(id) on delete restrict,
  distributor_id uuid,
  attempt_count integer not null default 0,
  state_version bigint not null default 0,
  audit_correlation_id uuid not null default gen_random_uuid(),
  error_category text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint distributor_provisioning_requests_v2_tenant_fk
    foreign key (concern_id, company_id)
    references public.concerns(id, company_id) on delete restrict,
  constraint distributor_provisioning_requests_v2_key_check
    check (length(idempotency_key) between 16 and 160),
  constraint distributor_provisioning_requests_v2_hash_check
    check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  constraint distributor_provisioning_requests_v2_state_check
    check (state in ('requested','code_reserved','auth_creation_pending','auth_outcome_unknown','auth_created','db_provisioning_pending','db_failed_retryable','completed','manual_review')),
  constraint distributor_provisioning_requests_v2_code_check
    check (reserved_login_code is null or reserved_login_code ~ '^[0-9]{6,30}$'),
  constraint distributor_provisioning_requests_v2_attempts_check
    check (attempt_count >= 0),
  constraint distributor_provisioning_requests_v2_version_check
    check (state_version >= 0),
  constraint distributor_provisioning_requests_v2_completion_check
    check (
      (state = 'completed' and auth_user_id is not null and distributor_id is not null and completed_at is not null)
      or (state <> 'completed' and completed_at is null)
    ),
  constraint distributor_provisioning_requests_v2_actor_tenant_key
    unique (actor_user_id, company_id, concern_id, idempotency_key),
  constraint distributor_provisioning_requests_v2_reserved_code_key
    unique (reserved_login_code),
  constraint distributor_provisioning_requests_v2_auth_user_key
    unique (auth_user_id)
);

create index if not exists distributor_provisioning_requests_v2_tenant_state_idx
  on public.distributor_provisioning_requests_v2(company_id, concern_id, state, created_at desc);
create index if not exists distributor_provisioning_requests_v2_actor_idx
  on public.distributor_provisioning_requests_v2(actor_user_id, created_at desc);

alter table public.distributor_provisioning_requests_v2 enable row level security;
revoke all on public.distributor_provisioning_requests_v2 from public, anon, authenticated;
grant select, insert, update, delete on public.distributor_provisioning_requests_v2 to service_role;
comment on table public.distributor_provisioning_requests_v2 is
  'DRAFT v2 coordinator ledger. Service-role server only; state_version is for compare-and-set transitions and audit_correlation_id links redacted recovery events. No direct table writes are permitted in the final design; all state changes must use secured RPCs. Not active until reviewed migration and secured RPC state machine are approved.';

rollback;