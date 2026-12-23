-- Regression check: a Sales Officer with Dashboard access but without
-- Target & Achievement panel access can read only their own target rows.
-- Runs in a transaction and rolls back all changes.

begin;

do $$
declare
  v_user_id uuid;
  v_so_unit_id uuid;
  v_rows integer;
  v_out_of_scope integer;
  v_month date := date_trunc('month', current_date)::date;
begin
  select a.user_id, a.org_unit_id
    into v_user_id, v_so_unit_id
  from public.user_scope_assignments a
  join public.user_profiles p on p.user_id=a.user_id and p.is_active
  join public.monthly_targets t on t.so_unit_id=a.org_unit_id and t.deleted_at is null
  join public.reporting_cycles c on c.id=t.cycle_id
    and c.cycle_year=extract(year from v_month)::integer
    and c.cycle_month=extract(month from v_month)::integer
  where a.role='so' and a.is_active and a.is_primary
    and not exists (
      select 1 from public.role_permissions rp
      where rp.role_key='sales_officer'
        and 'Target & Achievement'=any(rp.panel_access)
    )
  order by p.employee_code
  limit 1;

  if v_user_id is null then
    raise notice 'Skipped: no SO fixture with current-month targets and Dashboard-only access.';
    return;
  end if;

  perform set_config('request.jwt.claim.sub', v_user_id::text, true);

  if not public.has_role_panel_access('Dashboard') then
    raise exception 'Regression: selected SO does not have Dashboard access.';
  end if;
  if public.has_role_panel_access('Target & Achievement') then
    raise exception 'Regression fixture must not have Target & Achievement access.';
  end if;

  select count(*), count(*) filter (where report.so_unit_id is distinct from v_so_unit_id)
    into v_rows, v_out_of_scope
  from public.target_achievement_report(v_month, current_date) report;

  if v_rows = 0 then
    raise exception 'Regression: dashboard target report returned no rows for the selected SO.';
  end if;
  if v_out_of_scope <> 0 then
    raise exception 'Regression: dashboard target report exposed rows outside the SO assignment.';
  end if;
end;
$$;

rollback;
