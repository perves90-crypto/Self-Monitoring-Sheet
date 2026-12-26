-- IMS device management foundation.
-- This migration is committed to the isolated feature branch only; it is not applied to production.

create table if not exists public.ims_device_registry (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  installation_id uuid not null,
  installation_type text not null default 'native_android' check (installation_type in ('native_android','web_browser')),
  org_unit_id uuid references public.org_units(id) on delete restrict,
  role_snapshot text not null check (role_snapshot in ('so','asm','rsm','admin','system_admin','national_admin','mis','it','division_manager','zone_manager')),
  employee_code_snapshot text not null default '',
  employee_name_snapshot text not null default '',
  manufacturer text not null default '',
  device_model text not null default '',
  os_version text not null default '',
  app_version text not null default '',
  status text not null default 'pending_asm_review'
    check (status in ('pending_asm_review','pending_rsm_decision','pending_division_manager','pending_admin_exception','approved_active','rejected','revoked','inactive')),
  device_designation text not null default 'secondary'
    check (device_designation in ('primary','secondary')),
  registration_requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  activated_at timestamptz,
  revoked_at timestamptz,
  revocation_reason text not null default '',
  last_seen_at timestamptz,
  last_sync_at timestamptz,
  last_telemetry_at timestamptz,
  health_state text not null default 'unknown'
    check (health_state in ('healthy','warning','offline','stale','permission_blocked','unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((role_snapshot in ('so','asm','rsm','division_manager','zone_manager') and org_unit_id is not null)
      or (role_snapshot in ('admin','system_admin','national_admin','mis','it') and org_unit_id is null)),
  unique (owner_user_id, installation_id)
);

create index if not exists ims_device_registry_owner_idx on public.ims_device_registry(owner_user_id);
create index if not exists ims_device_registry_scope_status_idx on public.ims_device_registry(org_unit_id, status);
create index if not exists ims_device_registry_health_seen_idx on public.ims_device_registry(health_state, last_seen_at desc);

create table if not exists public.ims_device_approval_events (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ims_device_registry(id) on delete restrict,
  stage text not null check (stage in ('asm_recommendation','rsm_decision','division_manager_decision','admin_exception_decision')),
  action text not null check (action in ('recommended_approve','recommended_reject','forwarded','approved','rejected','exception_queued','override_approved','override_rejected')),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null default '',
  reason text not null default '',
  from_status text,
  to_status text not null,
  created_at timestamptz not null default now()
);
create index if not exists ims_device_approval_events_device_idx on public.ims_device_approval_events(device_id, created_at desc);

create table if not exists public.ims_device_telemetry (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ims_device_registry(id) on delete restrict,
  observed_at timestamptz not null,
  battery_percent smallint check (battery_percent between 0 and 100),
  is_charging boolean,
  network_type text not null default 'unknown',
  network_connected boolean,
  internet_reachable boolean,
  notification_permission boolean,
  exact_alarm_allowed boolean,
  background_restricted boolean,
  tts_available boolean,
  os_version text not null default '',
  app_version text not null default '',
  health_state text not null default 'unknown'
    check (health_state in ('healthy','warning','offline','stale','permission_blocked','unknown')),
  diagnostic jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ims_device_telemetry_device_time_idx on public.ims_device_telemetry(device_id, observed_at desc);

create table if not exists public.ims_device_role_permissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  capability_key text not null check (capability_key in (
    'ims_device_read_all_so','ims_device_manage_all','ims_device_admin_override',
    'ims_device_policy_manage','ims_device_audit_read'
  )),
  scope_unit_id uuid references public.org_units(id) on delete cascade,
  granted_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(user_id, capability_key, scope_unit_id)
);
create index if not exists ims_device_role_permissions_user_idx on public.ims_device_role_permissions(user_id, capability_key);
create unique index if not exists ims_device_role_permissions_global_unique on public.ims_device_role_permissions(user_id, capability_key) where scope_unit_id is null;

create table if not exists public.ims_reminder_policies (
  id uuid primary key default gen_random_uuid(),
  region_unit_id uuid not null references public.org_units(id) on delete restrict unique,
  reminder_interval_minutes smallint not null default 10 check (reminder_interval_minutes between 5 and 60 and reminder_interval_minutes % 5 = 0),
  is_enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.ims_reminder_jobs (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ims_device_registry(id) on delete restrict,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  reporting_date date not null,
  alert_type text not null check (alert_type in ('so_ims_reminder','asm_pending_so_voice','rsm_pending_approval_voice')),
  scheduled_for timestamptz not null,
  idempotency_key text not null unique,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'scheduled' check (status in ('scheduled','delivered','skipped','failed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ims_reminder_jobs_device_date_idx on public.ims_reminder_jobs(device_id, reporting_date, scheduled_for);

create table if not exists public.ims_alert_delivery_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.ims_reminder_jobs(id) on delete restrict,
  device_id uuid not null references public.ims_device_registry(id) on delete restrict,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  delivery_channel text not null check (delivery_channel in ('local_notification','local_tts')),
  result text not null check (result in ('attempted','delivered','failed','permission_blocked','device_offline','unknown')),
  reason text not null default '',
  attempted_at timestamptz not null default now()
);
create index if not exists ims_alert_delivery_device_time_idx on public.ims_alert_delivery_events(device_id, attempted_at desc);

create table if not exists public.ims_device_audit_events (
  id uuid primary key default gen_random_uuid(),
  device_id uuid references public.ims_device_registry(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text not null default '',
  action text not null,
  reason text not null default '',
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ims_device_audit_device_time_idx on public.ims_device_audit_events(device_id, created_at desc);

create table if not exists public.ims_device_alert_credentials (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ims_device_registry(id) on delete restrict unique,
  token_hash text not null unique,
  issued_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz
);

-- Scope-aware helper lives outside the exposed Data API schema. All writes remain restricted to trusted backend functions.
create schema if not exists private;
create or replace function private.ims_can_read_device(
  p_owner_user_id uuid,
  p_org_unit_id uuid,
  p_role_snapshot text
) returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select (select auth.uid()) is not null and (
    p_owner_user_id = auth.uid()
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id = auth.uid() and a.is_active
        and a.role in ('admin','system_admin','national_admin','mis','it')
    )
    or exists (
      select 1 from public.ims_device_role_permissions rp
      where rp.user_id = auth.uid()
        and rp.capability_key = 'ims_device_read_all_so'
        and p_role_snapshot = 'so'
        and (rp.scope_unit_id is null or public.org_unit_is_descendant(p_org_unit_id, rp.scope_unit_id))
    )
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id = auth.uid() and a.is_active and a.role = 'asm'
        and p_role_snapshot = 'so'
        and public.org_unit_is_descendant(p_org_unit_id, a.org_unit_id)
    )
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id = auth.uid() and a.is_active and a.role in ('rsm','region_manager')
        and p_role_snapshot in ('so','asm')
        and public.org_unit_is_descendant(p_org_unit_id, a.org_unit_id)
    )
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id = auth.uid() and a.is_active and a.role = 'division_manager'
        and p_role_snapshot = 'rsm'
        and public.org_unit_is_descendant(p_org_unit_id, a.org_unit_id)
    )
  );
$ims$;

revoke all on function private.ims_can_read_device(uuid,uuid,text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.ims_can_read_device(uuid,uuid,text) to authenticated;

alter table public.ims_device_registry enable row level security;
alter table public.ims_device_approval_events enable row level security;
alter table public.ims_device_telemetry enable row level security;
alter table public.ims_device_role_permissions enable row level security;
alter table public.ims_reminder_policies enable row level security;
alter table public.ims_reminder_jobs enable row level security;
alter table public.ims_alert_delivery_events enable row level security;
alter table public.ims_device_audit_events enable row level security;
alter table public.ims_device_alert_credentials enable row level security;

drop policy if exists ims_device_registry_scoped_read on public.ims_device_registry;
create policy ims_device_registry_scoped_read on public.ims_device_registry
for select to authenticated
using (private.ims_can_read_device(owner_user_id, org_unit_id, role_snapshot));

drop policy if exists ims_device_approval_events_scoped_read on public.ims_device_approval_events;
create policy ims_device_approval_events_scoped_read on public.ims_device_approval_events
for select to authenticated
using (exists (
  select 1 from public.ims_device_registry d
  where d.id = device_id
    and private.ims_can_read_device(d.owner_user_id, d.org_unit_id, d.role_snapshot)
));

drop policy if exists ims_device_telemetry_scoped_read on public.ims_device_telemetry;
create policy ims_device_telemetry_scoped_read on public.ims_device_telemetry
for select to authenticated
using (exists (
  select 1 from public.ims_device_registry d
  where d.id = device_id
    and private.ims_can_read_device(d.owner_user_id, d.org_unit_id, d.role_snapshot)
));

drop policy if exists ims_alert_delivery_events_scoped_read on public.ims_alert_delivery_events;
create policy ims_alert_delivery_events_scoped_read on public.ims_alert_delivery_events
for select to authenticated
using (private.ims_can_read_device(owner_user_id, (select org_unit_id from public.ims_device_registry d where d.id=device_id), (select role_snapshot from public.ims_device_registry d where d.id=device_id)));

drop policy if exists ims_device_audit_events_scoped_read on public.ims_device_audit_events;
create policy ims_device_audit_events_scoped_read on public.ims_device_audit_events
for select to authenticated
using (
  device_id is not null and exists (
    select 1 from public.ims_device_registry d
    where d.id = device_id
      and private.ims_can_read_device(d.owner_user_id, d.org_unit_id, d.role_snapshot)
  )
  or exists (
    select 1 from public.user_scope_assignments a
    where a.user_id = auth.uid() and a.is_active
      and a.role in ('admin','system_admin','national_admin')
  )
);

drop policy if exists ims_reminder_policies_scoped_read on public.ims_reminder_policies;
create policy ims_reminder_policies_scoped_read on public.ims_reminder_policies
for select to authenticated
using (
  exists (
    select 1 from public.user_scope_assignments a
    where a.user_id = auth.uid() and a.is_active
      and (
        (a.role in ('rsm','region_manager') and a.org_unit_id = region_unit_id)
        or a.role in ('admin','system_admin','national_admin','mis','it')
      )
  )
);

revoke all on public.ims_device_registry, public.ims_device_approval_events,
  public.ims_device_telemetry, public.ims_device_role_permissions,
  public.ims_reminder_policies, public.ims_reminder_jobs,
  public.ims_alert_delivery_events, public.ims_device_audit_events,
  public.ims_device_alert_credentials from anon, authenticated;

grant select on public.ims_device_registry, public.ims_device_approval_events,
  public.ims_device_telemetry, public.ims_alert_delivery_events,
  public.ims_device_audit_events, public.ims_reminder_policies
to authenticated;
grant all on public.ims_device_registry, public.ims_device_approval_events,
  public.ims_device_telemetry, public.ims_device_role_permissions,
  public.ims_reminder_policies, public.ims_reminder_jobs,
  public.ims_alert_delivery_events, public.ims_device_audit_events,
  public.ims_device_alert_credentials to service_role;

-- No direct authenticated INSERT/UPDATE/DELETE policies are created.
-- Registry changes, approvals, credentials, reminder jobs, and audit writes must use
-- authorization-checked Edge Functions / RPCs. The service role is never exposed to clients.
