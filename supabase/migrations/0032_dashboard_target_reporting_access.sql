-- Allow the Dashboard's read-only target/achievement data request for roles
-- that can view Dashboard even when they do not have the separate Target & Achievement panel.
-- Hierarchy filtering remains enforced by can_access_org_unit() below.

create or replace function public.target_achievement_report(
  p_target_month date,
  p_report_date date
)
returns table (
  target_id uuid,
  target_month date,
  so_unit_id uuid,
  db_point_unit_id uuid,
  sku_id uuid,
  sku_code text,
  sku_name text,
  target_qty numeric,
  achieved_qty numeric,
  db_point_name text,
  so_employee_id text,
  so_name text,
  region_name text,
  area_name text
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  cycle_row public.reporting_cycles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- Dashboard uses this read-only result for its own KPI cards and rankings.
  -- Do not require the separate Target & Achievement menu permission here.
  if not (
    public.has_role_panel_access('Target & Achievement')
    or public.has_role_panel_access('Dashboard')
  ) then
    raise exception 'Permission denied: Dashboard / Target & Achievement data';
  end if;

  if p_target_month <> date_trunc('month',p_target_month)::date then
    raise exception 'Target Month must be the first day of the month';
  end if;

  insert into public.reporting_cycles(cycle_year,cycle_month)
  values(extract(year from p_target_month)::integer,extract(month from p_target_month)::integer)
  on conflict(cycle_year,cycle_month) do nothing;

  select * into cycle_row
  from public.reporting_cycles
  where cycle_year=extract(year from p_target_month)::integer
    and cycle_month=extract(month from p_target_month)::integer;

  if p_report_date < cycle_row.cycle_start or p_report_date > cycle_row.cycle_end then
    raise exception 'Report Date must be inside the selected reporting cycle';
  end if;

  return query
  select
    t.id,
    p_target_month,
    t.so_unit_id,
    t.db_point_unit_id,
    t.sku_id,
    s.sku_code,
    s.sku_name,
    t.target_qty,
    coalesce((
      select sum(l.ims_qty)
      from public.sales_entry_reports r
      join public.sales_entry_lines l on l.report_id=r.id
      where r.status='approved'
        and r.report_date between cycle_row.cycle_start and p_report_date
        and l.sku_id=t.sku_id
        and (
          (t.so_unit_id is not null and r.so_unit_id=t.so_unit_id)
          or
          (t.so_unit_id is null and r.db_point_unit_id=t.db_point_unit_id)
        )
    ),0)::numeric,
    db.name,
    so.code,
    so.name,
    region.name,
    area.name
  from public.monthly_targets t
  join public.sku_items s on s.id=t.sku_id
  join public.org_units db on db.id=t.db_point_unit_id
  left join public.org_units so on so.id=t.so_unit_id
  left join public.org_units area on area.id=t.area_unit_id
  left join public.org_units region on region.id=t.region_unit_id
  where t.cycle_id=cycle_row.id
    and t.deleted_at is null
    and (
      public.is_team_admin()
      or public.can_access_org_unit(coalesce(t.so_unit_id,t.db_point_unit_id))
    )
  order by region.name,area.name,db.name,so.code,s.sku_code;
end;
$$;

revoke all on function public.target_achievement_report(date,date) from public,anon,authenticated;
grant execute on function public.target_achievement_report(date,date) to authenticated;

comment on function public.target_achievement_report(date,date) is
  'Returns approved IMS achievement and central monthly targets for Dashboard or Target & Achievement viewers, limited to the signed-in user hierarchy.';
