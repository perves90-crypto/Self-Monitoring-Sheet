-- Seed readiness for every active tenant, even before the first approved report.
-- This lets the system report which analysts are ready or blocked without
-- requiring a real employee to submit a report or creating synthetic data.
create or replace function public.ai_notification_run_scheduled()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  tenant_row record;
  item record;
  processed integer := 0;
  tenants_checked integer := 0;
  stock_source_ready boolean := to_regclass('public.sku_stock_documents') is not null;
  demand_source_ready boolean := to_regclass('public.supply_chain_demands') is not null
    and to_regclass('public.supply_chain_demand_lines') is not null
    and to_regclass('public.supply_chain_locations') is not null;
begin
  for tenant_row in
    select distinct m.company_id,m.concern_id
    from public.user_concern_memberships m
    join public.companies c on c.id=m.company_id and c.is_active
    join public.concerns n on n.id=m.concern_id and n.company_id=m.company_id and n.is_active
    where m.is_active
  loop
    insert into public.ai_analyst_source_status(
      company_id,concern_id,analyst_key,readiness,reason,checked_at
    ) values
      (tenant_row.company_id,tenant_row.concern_id,'ai_sales_analyst','ready',
        'Approved Sales/IMS and reporting-cycle source adapters are configured; alerts wait for sufficient valid data.',now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_field_force_coaching','ready',
        'SO assignments and approved report-history source adapters are configured; inactivity alerts require sufficient history.',now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_db_point_lifting_stock',
        case when stock_source_ready then 'blocked_schema_validation' else 'blocked_missing_source' end,
        case when stock_source_ready then 'A stock table is present, but its canonical schema, opening balance, transfers, returns and movement rules require validation.' else 'A verified central stock source is not yet configured.' end,now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_sku_movement_sales_gap','ready',
        'Approved SKU-level IMS and monthly target source adapters are configured; alerts require sufficient valid data.',now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_demand_stockout_supply_gap',
        case when demand_source_ready then 'blocked_schema_validation' else 'blocked_missing_source' end,
        case when demand_source_ready then 'Demand tables are present, but canonical workflow stages and stable order/supply/dispatch/receipt references require validation.' else 'Verified distributor demand, supply, dispatch, transit and receipt sources are not yet configured.' end,now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_management_performance','ready',
        'Approved IMS, reporting-cycle targets and organization hierarchy source adapters are configured; alerts require sufficient valid data.',now())
    on conflict(company_id,concern_id,analyst_key) do update
      set readiness=excluded.readiness,reason=excluded.reason,checked_at=excluded.checked_at;
    tenants_checked := tenants_checked+1;
  end loop;

  for item in
    select distinct on (r.db_point_unit_id) r.id
    from public.sales_entry_reports r
    where r.status='approved' and r.deleted_at is null and r.rolled_back_at is null
      and r.report_date >= current_date-interval '120 days'
      and r.db_point_unit_id is not null
    order by r.db_point_unit_id,r.report_date desc,r.updated_at desc
    limit 1000
  loop
    perform public.ai_notification_process_approved_report(item.id);
    processed := processed+1;
  end loop;

  perform public.ai_notification_process_stock_demand(null);

  return jsonb_build_object(
    'status','completed',
    'tenants_checked',tenants_checked,
    'db_points_processed',processed,
    'ran_at',now()
  );
end;
$$;
revoke all on function public.ai_notification_run_scheduled() from public,anon,authenticated;
grant execute on function public.ai_notification_run_scheduled() to postgres,service_role;

comment on function public.ai_notification_run_scheduled() is
'Seeds six analyst readiness states for all active tenants and automatically analyzes active approved reports. Safe to repeat; notification source keys prevent duplicates.';
