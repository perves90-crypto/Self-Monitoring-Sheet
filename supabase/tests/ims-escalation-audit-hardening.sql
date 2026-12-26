-- Ensure immutable audit rows retain actor IDs and cannot be truncated by service_role.
do $test$
declare
  v_actor_fk boolean;
  v_truncate_granted boolean;
begin
  select exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'ims_device_alert_escalation_policy_audit'
      and c.contype = 'f'
      and c.conname = 'ims_device_alert_escalation_policy_audit_actor_user_id_fkey'
  ) into v_actor_fk;

  if v_actor_fk then
    raise exception 'Audit actor identity must not be nulled by auth-user deletion.';
  end if;

  select has_table_privilege(
    'service_role',
    'public.ims_device_alert_escalation_policy_audit',
    'TRUNCATE'
  ) into v_truncate_granted;

  if v_truncate_granted then
    raise exception 'service_role must not have TRUNCATE privilege on immutable audit history.';
  end if;
end;
$test$;
