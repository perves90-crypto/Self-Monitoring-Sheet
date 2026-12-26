-- Build one transaction-consistent snapshot statement from the approved table allowlist.
create or replace function public.ims_build_backup_snapshot()
returns jsonb
language plpgsql
security definer
set search_path=''
as $ims$
declare
  v_table text;
  v_tables text[] := array[
    'org_units','user_profiles','user_scope_assignments','approval_events','audit_log',
    'sku_items','reporting_cycles','monthly_targets','work_calendar_days','sales_work_calendar',
    'sales_entry_date_unlocks','daily_sales_entries','sales_entry_reports','sales_entry_lines',
    'sales_entry_workflow_events','sku_stock_documents','sku_stock_ledger',
    'ims_device_registry','ims_device_role_permissions','ims_device_approval_events',
    'ims_device_telemetry','ims_alert_delivery_events','ims_reminder_jobs','ims_device_audit_events',
    'ims_device_security_incidents','ims_device_reactivation_requests','ims_device_alerts',
    'ims_device_alert_escalation_events','ims_device_alert_escalation_settings',
    'ims_global_reminder_policy','ims_reminder_policies','ims_regional_reminder_policies'
  ];
  v_pairs text := '';
  v_sql text;
  v_snapshot jsonb;
begin
  foreach v_table in array v_tables loop
    if to_regclass('public.'||v_table) is not null then
      v_pairs := v_pairs || format(
        '%L, coalesce((select jsonb_agg(to_jsonb(t)) from public.%I t), ''[]''::jsonb),',
        v_table,v_table
      );
    end if;
  end loop;
  v_sql := 'select jsonb_build_object(''schemaVersion'',1,''createdAt'',now(),''timezone'',''Asia/Dhaka'',''tables'',jsonb_build_object('
    || rtrim(v_pairs,',') || '))';
  execute v_sql into v_snapshot;
  return v_snapshot;
end;
$ims$;
revoke all on function public.ims_build_backup_snapshot() from public,anon,authenticated;
grant execute on function public.ims_build_backup_snapshot() to service_role;
