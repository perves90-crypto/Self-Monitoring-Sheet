-- Central, Admin-managed role permissions shared across devices.
-- UI settings are configuration only; this table is protected by the existing
-- primary Head Office Admin identity (public.is_team_admin()).

create table if not exists public.role_permissions (
  role_key text primary key check (role_key in (
    'sales_officer','asm','rsm','zone_manager','division_manager',
    'national_admin','system_admin','mis'
  )),
  panel_access text[] not null default '{}',
  action_permissions jsonb not null default '{}'::jsonb
    check (jsonb_typeof(action_permissions) = 'object'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.role_permissions enable row level security;

drop policy if exists "Head Office Admin manages role permissions" on public.role_permissions;
create policy "Head Office Admin manages role permissions"
  on public.role_permissions
  for all
  to authenticated
  using (public.is_team_admin())
  with check (public.is_team_admin());

revoke all on public.role_permissions from anon, authenticated;
grant select, insert, update, delete on public.role_permissions to authenticated;

comment on table public.role_permissions is
  'Central role-level panel and action permission configuration. Only an active primary Head Office Admin may read or change it. Application and server-side actions must enforce these settings before being treated as security controls.';
