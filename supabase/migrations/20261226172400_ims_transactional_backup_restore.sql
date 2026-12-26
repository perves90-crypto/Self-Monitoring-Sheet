-- Transactional Admin restore for the approved IMS snapshot allowlist.
-- Device registrations are restored as INACTIVE with rotated installation IDs;
-- private Keystore proof secrets are never exported and all existing secrets are revoked.
create or replace function public.ims_restore_backup_snapshot(
  p_snapshot jsonb,
  p_actor_user_id uuid,
  p_confirm boolean
) returns jsonb
language plpgsql
security definer
set search_path=''
as $ims$
declare
  v_table text;
  v_rows jsonb;
  v_pk_columns text;
  v_columns text;
  v_updates text;
  v_sql text;
  v_count bigint;
  v_result jsonb := '{}'::jsonb;
  v_append_only text[] := array[
    'approval_events','audit_log','sales_entry_workflow_events','sku_stock_ledger',
    'ims_device_approval_events','ims_device_telemetry','ims_alert_delivery_events','ims_device_audit_events',
    'ims_device_alert_escalation_events'
  ];
  v_do_nothing text[] := array['org_units','user_profiles','user_scope_assignments','sku_items','reporting_cycles','monthly_targets','work_calendar_days','sales_entry_date_unlocks','daily_sales_entries','sales_entry_reports','sales_entry_lines','ims_device_role_permissions','ims_reminder_jobs','ims_device_alerts','ims_reminder_policies','ims_regional_reminder_policies'];
  v_order text[] := array[
    'org_units','user_profiles','user_scope_assignments','ims_device_role_permissions','sku_items','reporting_cycles',
    'monthly_targets','work_calendar_days','sales_work_calendar','sales_entry_date_unlocks',
    'daily_sales_entries','sales_entry_reports','sales_entry_lines','sales_entry_workflow_events',
    'sku_stock_documents','sku_stock_ledger','ims_device_registry','ims_device_registration_requests',
    'ims_device_approval_events','ims_device_telemetry','ims_reminder_jobs','ims_alert_delivery_events','ims_device_audit_events',
    'ims_device_security_incidents','ims_device_reactivation_requests','ims_device_alerts','ims_device_alert_escalation_events','ims_device_alert_escalation_settings',
    'ims_global_reminder_policy','ims_reminder_policies','ims_regional_reminder_policies','approval_events','audit_log'
  ];
begin
  if p_confirm is distinct from true then raise exception 'Explicit Admin restore confirmation is required.'; end if;
  if p_actor_user_id is null or not exists (
    select 1 from public.user_scope_assignments
    where user_id=p_actor_user_id and is_active and is_primary
      and role in ('admin','system_admin','national_admin')
  ) then raise exception 'Only an active Admin can restore IMS backups.'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) is distinct from 'object'
     or jsonb_typeof(p_snapshot->'tables') is distinct from 'object'
     or coalesce((p_snapshot->>'schemaVersion')::integer,0) <> 1 then
    raise exception 'Backup snapshot schema is invalid or unsupported.';
  end if;

  -- A restored device must never inherit an old installation proof or active authorization.
  if to_regclass('private.ims_device_secrets') is not null then
    update private.ims_device_secrets set revoked_at=coalesce(revoked_at,now()) where revoked_at is null;
  end if;
  if to_regclass('public.ims_device_registry') is not null then
    update public.ims_device_registry
      set status='inactive',installation_id=gen_random_uuid(),
          revoked_at=coalesce(revoked_at,now()),updated_at=now();
  end if;

  foreach v_table in array v_order loop
    if to_regclass('public.'||v_table) is null then continue; end if;
    v_rows := p_snapshot->'tables'->v_table;
    if v_rows is null or jsonb_typeof(v_rows) <> 'array' then continue; end if;
    if jsonb_array_length(v_rows)=0 then continue; end if;

    if v_table='ims_device_registry' then
      select coalesce(jsonb_agg(
        jsonb_set(
          jsonb_set(
            jsonb_set(row_value,'{status}',to_jsonb('inactive'::text),true),
            '{installation_id}',to_jsonb(gen_random_uuid()),true
          ),
          '{revoked_at}',to_jsonb(now()),true
        )
      ),'[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) row_value;
    end if;

    select string_agg(quote_ident(a.attname),',' order by a.attnum)
      into v_columns
    from pg_attribute a
    where a.attrelid=to_regclass('public.'||v_table)
      and a.attnum>0 and not a.attisdropped and a.attgenerated='';
    if v_columns is null then continue; end if;

    select string_agg(quote_ident(a.attname),',' order by k.ordinality)
      into v_pk_columns
    from pg_index i
    join unnest(i.indkey) with ordinality as k(attnum,ordinality) on true
    join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.attnum
    where i.indrelid=to_regclass('public.'||v_table) and i.indisprimary;

    if v_table='sales_entry_reports' then
      v_sql := format(
        'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) r where not exists (select 1 from public.sales_entry_reports existing where existing.so_unit_id=r.so_unit_id and existing.report_date=r.report_date) on conflict do nothing',
        v_table,v_columns,v_columns,v_table
      );
    elsif v_table='daily_sales_entries' then
      v_sql := format(
        'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) r where not exists (select 1 from public.daily_sales_entries existing where existing.so_unit_id=r.so_unit_id and existing.sku_id=r.sku_id and existing.sales_date=r.sales_date) on conflict do nothing',
        v_table,v_columns,v_columns,v_table
      );
    elsif v_table='sales_entry_lines' then
      v_sql := format(
        'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) r where exists (select 1 from public.sales_entry_reports parent where parent.id=r.report_id) and not exists (select 1 from public.sales_entry_lines existing where existing.report_id=r.report_id and existing.sku_id=r.sku_id) on conflict do nothing',
        v_table,v_columns,v_columns,v_table
      );
    elsif v_table='sales_entry_workflow_events' then
      v_sql := format(
        'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) r where exists (select 1 from public.sales_entry_reports parent where parent.id=r.report_id) on conflict do nothing',
        v_table,v_columns,v_columns,v_table
      );
    elsif v_table=any(v_append_only) or v_table=any(v_do_nothing) or v_pk_columns is null then
      v_sql := format(
        'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',
        v_table,v_columns,v_columns,v_table
      );
    else
      select string_agg(format('%I=excluded.%I',a.attname,a.attname),',')
        into v_updates
      from pg_attribute a
      where a.attrelid=to_regclass('public.'||v_table)
        and a.attnum>0 and not a.attisdropped and a.attgenerated=''
        and not exists (
          select 1 from pg_index pi
          join unnest(pi.indkey) as pk(attnum) on true
          where pi.indrelid=to_regclass('public.'||v_table) and pi.indisprimary
            and pk.attnum=a.attnum
        );
      if v_updates is null then
        v_sql := format(
          'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',
          v_table,v_columns,v_columns,v_table
        );
      else
        v_sql := format(
          'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) on conflict (%s) do update set %s',
          v_table,v_columns,v_columns,v_table,v_pk_columns,v_updates
        );
      end if;
    end if;
    execute v_sql using v_rows;
    get diagnostics v_count = row_count;
    v_result := v_result || jsonb_build_object(v_table,v_count);
  end loop;

  return jsonb_build_object(
    'restored',true,
    'restored_rows',v_result,
    'device_authorization','all restored devices are inactive and must be re-registered',
    'duplicate_ims_protection','existing sales entries/reports/lines are not duplicated'
  );
end;
$ims$;
revoke all on function public.ims_restore_backup_snapshot(jsonb,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ims_restore_backup_snapshot(jsonb,uuid,boolean) to service_role;
