-- Version and preserve every Admin escalation-policy change as immutable audit history.
alter table public.ims_device_alert_escalation_settings
  add column if not exists policy_version bigint not null default 1;

create table if not exists public.ims_device_alert_escalation_policy_audit (
  id bigint generated always as identity primary key,
  policy_version bigint not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('baseline','updated')),
  before_data jsonb,
  after_data jsonb not null,
  created_at timestamptz not null default now(),
  check ((action = 'baseline' and before_data is null) or
         (action = 'updated' and before_data is not null))
);

alter table public.ims_device_alert_escalation_policy_audit enable row level security;
revoke all on public.ims_device_alert_escalation_policy_audit from public, anon, authenticated;
grant select, insert on public.ims_device_alert_escalation_policy_audit to service_role;

-- Preserve the current policy as the initial reference point when upgrading.
insert into public.ims_device_alert_escalation_policy_audit
  (policy_version, actor_user_id, action, before_data, after_data)
select policy_version, updated_by, 'baseline', null,
  jsonb_build_object(
    'rsm_after_minutes', rsm_after_minutes,
    'admin_after_minutes', admin_after_minutes,
    'repeat_admin_every_minutes', repeat_admin_every_minutes,
    'offline_after_minutes', offline_after_minutes,
    'health_check_interval_minutes', health_check_interval_minutes,
    'updated_by', updated_by,
    'updated_at', updated_at
  )
from public.ims_device_alert_escalation_settings
where id = true
  and not exists (select 1 from public.ims_device_alert_escalation_policy_audit);

create or replace function public.ims_version_escalation_policy_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $policy$
begin
  if row(new.rsm_after_minutes, new.admin_after_minutes,
         new.repeat_admin_every_minutes, new.offline_after_minutes,
         new.health_check_interval_minutes)
     is distinct from
     row(old.rsm_after_minutes, old.admin_after_minutes,
         old.repeat_admin_every_minutes, old.offline_after_minutes,
         old.health_check_interval_minutes) then
    new.policy_version := old.policy_version + 1;
  else
    new.policy_version := old.policy_version;
  end if;
  return new;
end;
$policy$;

create or replace function public.ims_audit_escalation_policy_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $policy$
begin
  if new.policy_version is distinct from old.policy_version then
    insert into public.ims_device_alert_escalation_policy_audit
      (policy_version, actor_user_id, action, before_data, after_data)
    values (
      new.policy_version,
      new.updated_by,
      'updated',
      jsonb_build_object(
        'rsm_after_minutes', old.rsm_after_minutes,
        'admin_after_minutes', old.admin_after_minutes,
        'repeat_admin_every_minutes', old.repeat_admin_every_minutes,
        'offline_after_minutes', old.offline_after_minutes,
        'health_check_interval_minutes', old.health_check_interval_minutes,
        'policy_version', old.policy_version,
        'updated_by', old.updated_by,
        'updated_at', old.updated_at
      ),
      jsonb_build_object(
        'rsm_after_minutes', new.rsm_after_minutes,
        'admin_after_minutes', new.admin_after_minutes,
        'repeat_admin_every_minutes', new.repeat_admin_every_minutes,
        'offline_after_minutes', new.offline_after_minutes,
        'health_check_interval_minutes', new.health_check_interval_minutes,
        'policy_version', new.policy_version,
        'updated_by', new.updated_by,
        'updated_at', new.updated_at
      )
    );
  end if;
  return new;
end;
$policy$;

drop trigger if exists ims_version_escalation_policy_update on public.ims_device_alert_escalation_settings;
create trigger ims_version_escalation_policy_update
before update on public.ims_device_alert_escalation_settings
for each row execute function public.ims_version_escalation_policy_update();

drop trigger if exists ims_audit_escalation_policy_update on public.ims_device_alert_escalation_settings;
create trigger ims_audit_escalation_policy_update
after update on public.ims_device_alert_escalation_settings
for each row execute function public.ims_audit_escalation_policy_update();

create or replace function public.ims_reject_escalation_policy_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $immutable$
begin
  raise exception 'IMS escalation policy audit history is immutable.';
end;
$immutable$;

drop trigger if exists ims_escalation_policy_audit_immutable on public.ims_device_alert_escalation_policy_audit;
create trigger ims_escalation_policy_audit_immutable
before update or delete on public.ims_device_alert_escalation_policy_audit
for each row execute function public.ims_reject_escalation_policy_audit_mutation();

revoke all on function public.ims_version_escalation_policy_update() from public, anon, authenticated;
revoke all on function public.ims_audit_escalation_policy_update() from public, anon, authenticated;
revoke all on function public.ims_reject_escalation_policy_audit_mutation() from public, anon, authenticated;
