-- Preserve actor identifiers as immutable audit data even if an auth account is later deleted.
alter table public.ims_device_alert_escalation_policy_audit
  drop constraint if exists ims_device_alert_escalation_policy_audit_actor_user_id_fkey;

-- Audit snapshots are append-only; do not grant mutation or truncate privileges.
revoke all on public.ims_device_alert_escalation_policy_audit
  from public, anon, authenticated, service_role;
grant select, insert on public.ims_device_alert_escalation_policy_audit to service_role;
revoke truncate, update, delete, references, trigger
  on public.ims_device_alert_escalation_policy_audit
  from public, anon, authenticated, service_role;
