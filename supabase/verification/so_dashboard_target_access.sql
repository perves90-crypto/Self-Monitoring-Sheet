-- End-to-end RLS regression check for a Sales Officer who has Dashboard access
-- but not the separate Target & Achievement panel. All operational reads below
-- run as the authenticated role, and the transaction is rolled back.

begin;

select set_config(
  'sms.dashboard_test_user_id',
  (
    select a.user_id::text
    from public.user_scope_assignments a
    join public.user_profiles p on p.user_id=a.user_id and p.is_active
    join public.monthly_targets t on t.so_unit_id=a.org_unit_id and t.deleted_at is null
    join public.reporting_cycles c on c.id=t.cycle_id
      and c.cycle_year=extract(year from current_date)::integer
      and c.cycle_month=extract(month from current_date)::integer
    where a.role='so' and a.is_active and a.is_primary
      and not exists (
        select 1 from public.role_permissions rp
        where rp.role_key='sales_officer'
          and 'Target & Achievement'=any(rp.panel_access)
      )
    order by p.employee_code
    limit 1
  ),
  true
);

select set_config(
  'sms.dashboard_test_so_unit_id',
  (
    select a.org_unit_id::text
    from public.user_scope_assignments a
    where a.user_id=current_setting('sms.dashboard_test_user_id')::uuid
      and a.role='so' and a.is_active and a.is_primary
    limit 1
  ),
  true
);

set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub',current_setting('sms.dashboard_test_user_id'),true);

do $$
declare
  v_so_unit_id uuid := current_setting('sms.dashboard_test_so_unit_id')::uuid;
  v_rows integer;
  v_out_of_scope integer;
  v_sales_rows integer;
  v_directory_rows integer;
  v_org_rows integer;
begin
  if v_so_unit_id is null then
    raise exception 'Regression: no SO fixture with current-month targets and Dashboard-only access.';
  end if;

  if not public.has_role_panel_access('Dashboard') then
    raise exception 'Regression: selected SO does not have Dashboard access.';
  end if;
  if public.has_role_panel_access('Target & Achievement') then
    raise exception 'Regression fixture must not have Target & Achievement access.';
  end if;

  select count(*) into v_sales_rows
  from public.sales_entry_reports r
  where r.so_unit_id=v_so_unit_id and r.status='approved';
  if v_sales_rows=0 then
    raise exception 'Regression: SO cannot read their approved central Sales Entry report.';
  end if;

  select count(*) into v_directory_rows
  from public.team_directory d
  join public.org_units so on so.code=d.employee_id
  where so.id=v_so_unit_id;
  if v_directory_rows=0 then
    raise exception 'Regression: SO cannot read their own central Team Directory row.';
  end if;

  select count(*) into v_org_rows
  from public.org_units where id=v_so_unit_id;
  if v_org_rows<>1 then
    raise exception 'Regression: SO cannot read their own organization unit.';
  end if;

  select count(*), count(*) filter (where report.so_unit_id is distinct from v_so_unit_id)
    into v_rows, v_out_of_scope
  from public.target_achievement_report(date_trunc('month',current_date)::date,current_date) report;

  if v_rows=0 then
    raise exception 'Regression: dashboard target report returned no rows for the selected SO.';
  end if;
  if v_out_of_scope<>0 then
    raise exception 'Regression: dashboard target report exposed rows outside the SO assignment.';
  end if;
end;
$$;

rollback;
