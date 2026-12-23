-- Automatic, tenant-safe AI analyst producer.
-- Uses approved Sales/IMS + monthly targets only. Missing Stock/Supply sources
-- are recorded as unavailable; they are never interpreted as zero.
create table if not exists public.ai_analyst_source_status (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  concern_id uuid not null references public.concerns(id) on delete restrict,
  analyst_key text not null check (analyst_key in (
    'ai_sales_analyst','ai_field_force_coaching','ai_db_point_lifting_stock',
    'ai_sku_movement_sales_gap','ai_demand_stockout_supply_gap',
    'ai_management_performance'
  )),
  readiness text not null check (readiness in ('ready','blocked_missing_source','blocked_schema_validation')),
  reason text not null default '',
  checked_at timestamptz not null default now(),
  unique(company_id,concern_id,analyst_key)
);
alter table public.ai_analyst_source_status enable row level security;
revoke all on public.ai_analyst_source_status from public, anon, authenticated;
grant all on public.ai_analyst_source_status to service_role;

create index if not exists ai_notifications_source_category_idx
  on public.ai_notifications(concern_id,category,detected_at desc);

create or replace function public.ai_notification_dispatch_internal(p_notification_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_role text := current_setting('request.jwt.claim.role',true);
  recipient_count integer := 0;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  recipient_count := public.ai_notification_dispatch(p_notification_id);
  perform set_config('request.jwt.claim.role',coalesce(previous_role,''),true);
  return recipient_count;
end;
$$;
revoke all on function public.ai_notification_dispatch_internal(uuid) from public, anon, authenticated;
grant execute on function public.ai_notification_dispatch_internal(uuid) to postgres, service_role;

create or replace function public.ai_notification_process_approved_report(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  report_row public.sales_entry_reports%rowtype;
  tenant_row record;
  cycle_row public.reporting_cycles%rowtype;
  target_row record;
  scope_row record;
  notification_id uuid;
  recipients_added integer := 0;
  notifications_created integer := 0;
  total_workdays integer := 0;
  elapsed_workdays integer := 0;
  target_to_date numeric := 0;
  actual_total numeric := 0;
  target_total numeric := 0;
  inactive_workdays integer := 0;
  approved_report_days integer := 0;
  local_today date;
  inactive_threshold integer := 0;
  so_row record;
  stock_source_ready boolean := to_regclass('public.sku_stock_documents') is not null;
  demand_source_ready boolean := to_regclass('public.supply_chain_demands') is not null
    and to_regclass('public.supply_chain_demand_lines') is not null
    and to_regclass('public.supply_chain_locations') is not null;
begin
  select * into report_row
  from public.sales_entry_reports
  where id=p_report_id and status='approved' and deleted_at is null
    and rolled_back_at is null;
  if not found or report_row.db_point_unit_id is null then
    return jsonb_build_object('status','skipped','reason','Report is not an active approved DB Point report.');
  end if;

  for tenant_row in
    select distinct m.company_id,m.concern_id
    from public.user_scope_assignments a
    join public.user_concern_memberships m on m.user_id=a.user_id and m.is_active
    where a.org_unit_id=report_row.so_unit_id
      and a.role='so' and a.is_active
  loop
    local_today := timezone(
      coalesce((select c.time_zone from public.companies c where c.id=tenant_row.company_id),'UTC'),now()
    )::date;
    select * into cycle_row
    from public.reporting_cycles
    where local_today between cycle_start and cycle_end
    order by cycle_start desc limit 1;
    if not found then continue; end if;

    -- Count dates in the active tenant's local calendar. A day is excluded
    -- only when explicitly marked off; missing sales are never an off day.
    select
      count(*) filter (where d::date <= local_today)::integer,
      count(*)::integer
    into elapsed_workdays,total_workdays
    from generate_series(cycle_row.cycle_start::timestamp,cycle_row.cycle_end::timestamp,interval '1 day') d
    where not exists (
      select 1 from public.sales_work_calendar c
      where c.work_date=d::date
        and c.day_status in ('weekly_off','holiday','off_day')
    );
    if total_workdays <= 0 then continue; end if;
    elapsed_workdays := greatest(0,least(elapsed_workdays,total_workdays));
    select count(distinct r.report_date)::integer into approved_report_days
    from public.sales_entry_reports r
    where r.db_point_unit_id=report_row.db_point_unit_id
      and r.status='approved' and r.deleted_at is null and r.rolled_back_at is null
      and r.report_date between cycle_row.cycle_start and least(local_today,cycle_row.cycle_end);

    insert into public.ai_analyst_source_status(company_id,concern_id,analyst_key,readiness,reason,checked_at)
    values
      (tenant_row.company_id,tenant_row.concern_id,'ai_sales_analyst','ready','Approved Sales/IMS reports and monthly targets are available.',now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_field_force_coaching','ready','SO assignments and approved report history are available.',now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_db_point_lifting_stock',
        case when stock_source_ready then 'blocked_schema_validation' else 'blocked_missing_source' end,
        case when stock_source_ready then 'Stock table exists but its canonical schema and stock movement rules require validation.' else 'No verified central stock source is configured.' end,now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_sku_movement_sales_gap','ready','Approved SKU-level IMS and monthly targets are available.',now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_demand_stockout_supply_gap',
        case when demand_source_ready then 'blocked_schema_validation' else 'blocked_missing_source' end,
        case when demand_source_ready then 'Demand tables exist but canonical workflow stages and stable document references require validation.' else 'No verified central demand, supply, dispatch and receipt source is configured.' end,now()),
      (tenant_row.company_id,tenant_row.concern_id,'ai_management_performance','ready','Approved IMS and reporting-cycle targets are available.',now())
    on conflict(company_id,concern_id,analyst_key) do update
      set readiness=excluded.readiness,reason=excluded.reason,checked_at=excluded.checked_at;

    with recursive path as (
      select id,parent_id,unit_type,0 as depth
      from public.org_units where id=report_row.db_point_unit_id
      union all
      select parent.id,parent.parent_id,parent.unit_type,child.depth+1
      from public.org_units parent join path child on parent.id=child.parent_id
    )
    select
      (array_agg(id) filter(where unit_type='zone'))[1] as zone_id,
      (array_agg(id) filter(where unit_type='division'))[1] as division_id,
      (array_agg(id) filter(where unit_type='region'))[1] as region_id,
      (array_agg(id) filter(where unit_type='asm_area'))[1] as area_id
    into scope_row from path;

    for target_row in
      select mt.sku_id,
        sum(mt.target_qty)::numeric as target_qty,
        coalesce((
          select sum(l.ims_qty)::numeric
          from public.sales_entry_reports r
          join public.sales_entry_lines l on l.report_id=r.id
          where r.db_point_unit_id=report_row.db_point_unit_id
            and r.status='approved' and r.deleted_at is null
            and r.rolled_back_at is null
            and r.report_date between cycle_row.cycle_start and least(local_today,cycle_row.cycle_end)
            and l.sku_id=mt.sku_id
        ),0)::numeric as actual_qty
      from public.monthly_targets mt
      where mt.cycle_id=cycle_row.id and mt.db_point_unit_id=report_row.db_point_unit_id
        and mt.deleted_at is null and approved_report_days>=3
      group by mt.sku_id
      having sum(mt.target_qty)>0
    loop
      target_to_date := target_row.target_qty * elapsed_workdays::numeric / total_workdays::numeric;
      if target_to_date <= 0 or target_row.actual_qty >= target_to_date then continue; end if;
      insert into public.ai_notifications(
        company_id,concern_id,source_key,source_type,category,severity,title,body,
        observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,
        area_unit_id,db_point_unit_id,sku_id,occurred_at,dedupe_key
      ) values (
        tenant_row.company_id,tenant_row.concern_id,
        'sku-gap:'||report_row.db_point_unit_id::text||':'||target_row.sku_id::text||':'||cycle_row.id::text,
        'approved_sales_ims','sku_movement_sales_gap',
        case when target_row.actual_qty < target_to_date*0.8 then 'critical' else 'important' end,
        'SKU sales gap detected',
        'Approved IMS is below the expected target-to-date for this SKU. This is a data-based warning, not an automatic stockout claim.',
        jsonb_build_object(
          'sku_id',target_row.sku_id,'cycle_id',cycle_row.id,
          'cycle_start',cycle_row.cycle_start,'cycle_end',cycle_row.cycle_end,
          'working_days_elapsed',elapsed_workdays,'working_days_total',total_workdays,
          'monthly_target_qty',target_row.target_qty,'target_to_date_qty',round(target_to_date,3),
          'approved_ims_qty',target_row.actual_qty,
          'achievement_percent',round(target_row.actual_qty/target_to_date*100,2),
          'source_report_id',p_report_id,'measurement','Carton / source IMS unit'
        ),
        jsonb_build_object(
          'action','Review outlet coverage, order capture and SKU availability with the responsible SO/ASM.',
          'formula','Approved cumulative IMS / (monthly target × elapsed working days / total working days).',
          'guardrail','No stockout or supply shortage is asserted without verified stock/supply records.'
        ),
        scope_row.zone_id,scope_row.division_id,scope_row.region_id,scope_row.area_id,
        report_row.db_point_unit_id,target_row.sku_id,report_row.report_date::timestamptz,
        'sku-gap:'||report_row.db_point_unit_id::text||':'||target_row.sku_id::text||':'||cycle_row.id::text
      )
      on conflict(concern_id,source_key) do update set
        severity=excluded.severity,title=excluded.title,body=excluded.body,
        observation=excluded.observation,recommended_action=excluded.recommended_action,
        detected_at=now(),updated_at=now()
      returning id into notification_id;
      recipients_added := recipients_added + public.ai_notification_dispatch_internal(notification_id);
      notifications_created := notifications_created + 1;
    end loop;

    select coalesce(sum(mt.target_qty),0)::numeric,
      coalesce((
        select sum(l.ims_qty)::numeric
        from public.sales_entry_reports r
        join public.sales_entry_lines l on l.report_id=r.id
        where r.db_point_unit_id=report_row.db_point_unit_id
          and r.status='approved' and r.deleted_at is null and r.rolled_back_at is null
          and r.report_date between cycle_row.cycle_start and least(local_today,cycle_row.cycle_end)
      ),0)::numeric
    into target_total,actual_total
    from public.monthly_targets mt
    where mt.cycle_id=cycle_row.id and mt.db_point_unit_id=report_row.db_point_unit_id
      and mt.deleted_at is null;
    target_to_date := target_total * elapsed_workdays::numeric / total_workdays::numeric;

    if approved_report_days>=3 and target_to_date>0 and actual_total<target_to_date then
      insert into public.ai_notifications(
        company_id,concern_id,source_key,source_type,category,severity,title,body,
        observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,
        area_unit_id,db_point_unit_id,occurred_at,dedupe_key
      ) values (
        tenant_row.company_id,tenant_row.concern_id,
        'sales-pace:'||report_row.db_point_unit_id::text||':'||cycle_row.id::text,
        'approved_sales_ims','sales_performance',
        case when actual_total<target_to_date*0.8 then 'critical' else 'important' end,
        'DB Point sales pace below target',
        'Approved cumulative IMS is below the expected target-to-date. Review execution and reporting before taking action.',
        jsonb_build_object('cycle_id',cycle_row.id,'monthly_target_qty',target_total,
          'target_to_date_qty',round(target_to_date,3),'approved_ims_qty',actual_total,
          'achievement_percent',round(actual_total/target_to_date*100,2),
          'working_days_elapsed',elapsed_workdays,'working_days_total',total_workdays,
          'source_report_id',p_report_id),
        jsonb_build_object('action','Review DB Point coverage, pending order execution and SKU-level gaps.',
          'formula','Approved cumulative IMS / elapsed-working-day target-to-date.'),
        scope_row.zone_id,scope_row.division_id,scope_row.region_id,scope_row.area_id,
        report_row.db_point_unit_id,report_row.report_date::timestamptz,
        'sales-pace:'||report_row.db_point_unit_id::text||':'||cycle_row.id::text
      )
      on conflict(concern_id,source_key) do update set
        severity=excluded.severity,body=excluded.body,observation=excluded.observation,
        recommended_action=excluded.recommended_action,detected_at=now(),updated_at=now()
      returning id into notification_id;
      recipients_added := recipients_added + public.ai_notification_dispatch_internal(notification_id);
      notifications_created := notifications_created + 1;

      insert into public.ai_notifications(
        company_id,concern_id,source_key,source_type,category,severity,title,body,
        observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,
        area_unit_id,db_point_unit_id,occurred_at,dedupe_key
      ) values (
        tenant_row.company_id,tenant_row.concern_id,
        'management-pace:'||report_row.db_point_unit_id::text||':'||cycle_row.id::text,
        'approved_sales_ims','management_performance',
        case when actual_total<target_to_date*0.8 then 'critical' else 'important' end,
        'Management performance review required',
        'This DB Point is below its expected approved-IMS target pace. Management review is recommended.',
        jsonb_build_object('cycle_id',cycle_row.id,'monthly_target_qty',target_total,
          'target_to_date_qty',round(target_to_date,3),'approved_ims_qty',actual_total,
          'achievement_percent',round(actual_total/target_to_date*100,2),
          'working_days_elapsed',elapsed_workdays,'working_days_total',total_workdays),
        jsonb_build_object('action','Review accountable SO/ASM execution and resolve verified blockers.',
          'guardrail','AI recommendation only; no sales, stock or approval records are modified.'),
        scope_row.zone_id,scope_row.division_id,scope_row.region_id,scope_row.area_id,
        report_row.db_point_unit_id,report_row.report_date::timestamptz,
        'management-pace:'||report_row.db_point_unit_id::text||':'||cycle_row.id::text
      )
      on conflict(concern_id,source_key) do update set
        severity=excluded.severity,body=excluded.body,observation=excluded.observation,
        recommended_action=excluded.recommended_action,detected_at=now(),updated_at=now()
      returning id into notification_id;
      recipients_added := recipients_added + public.ai_notification_dispatch_internal(notification_id);
      notifications_created := notifications_created + 1;
    end if;

    for so_row in
      select a.user_id,a.org_unit_id as so_unit_id,up.employee_code,up.display_name,
        max(r.report_date) as last_report_date
      from public.user_scope_assignments a
      join public.user_profiles up on up.user_id=a.user_id and up.is_active
      left join public.sales_entry_reports r on r.so_unit_id=a.org_unit_id
        and r.status='approved' and r.deleted_at is null and r.rolled_back_at is null
        and r.report_date >= local_today-interval '30 days'
      where a.is_active and a.role='so'
        and public.org_unit_is_descendant(a.org_unit_id,report_row.db_point_unit_id)
      group by a.user_id,a.org_unit_id,up.employee_code,up.display_name
      having count(distinct r.report_date)>=3
    loop
      select count(*)::integer into inactive_workdays
      from generate_series((so_row.last_report_date+1)::timestamp,
        local_today::timestamp,
        interval '1 day') d
      where not exists (
        select 1 from public.sales_work_calendar c
        where c.work_date=d::date and c.day_status in ('weekly_off','holiday','off_day')
      );
      inactive_threshold := case when inactive_workdays>=10 then 10
        when inactive_workdays>=6 then 6 when inactive_workdays>=3 then 3 else 0 end;
      if inactive_threshold=0 then continue; end if;

      insert into public.ai_notifications(
        company_id,concern_id,source_key,source_type,category,severity,title,body,
        observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,
        area_unit_id,db_point_unit_id,occurred_at,dedupe_key
      ) values (
        tenant_row.company_id,tenant_row.concern_id,
        'so-activity:'||so_row.so_unit_id::text||':'||so_row.last_report_date::text||':'||inactive_threshold::text,
        'approved_sales_ims','field_force_coaching',
        case when inactive_threshold>=10 then 'critical' when inactive_threshold>=6 then 'important' else 'info' end,
        'SO reporting activity needs review',
        coalesce(so_row.display_name,so_row.employee_code,'Assigned SO')||
          ' has no approved Sales/IMS report recorded for '||inactive_workdays||
          ' explicitly working days. This does not assert that no market sales occurred.',
        jsonb_build_object('so_unit_id',so_row.so_unit_id,'employee_code',so_row.employee_code,
          'last_approved_report_date',so_row.last_report_date,'working_days_without_approved_report',inactive_workdays,
          'threshold',inactive_threshold),
        jsonb_build_object('action','Supervisor should verify field activity and reporting status with the SO.',
          'guardrail','Absence of a report is not treated as proof of zero sales or absence from market.'),
        scope_row.zone_id,scope_row.division_id,scope_row.region_id,scope_row.area_id,
        report_row.db_point_unit_id,so_row.last_report_date::timestamptz,
        'so-activity:'||so_row.so_unit_id::text||':'||so_row.last_report_date::text||':'||inactive_threshold::text
      )
      on conflict(concern_id,source_key) do update set
        severity=excluded.severity,body=excluded.body,observation=excluded.observation,
        recommended_action=excluded.recommended_action,detected_at=now(),updated_at=now()
      returning id into notification_id;
      recipients_added := recipients_added + public.ai_notification_dispatch_internal(notification_id);
      notifications_created := notifications_created + 1;
    end loop;
  end loop;

  return jsonb_build_object('status','processed','notifications_upserted',notifications_created,
    'recipients_added',recipients_added,'report_id',p_report_id);
end;
$$;
revoke all on function public.ai_notification_process_approved_report(uuid) from public,anon,authenticated;
grant execute on function public.ai_notification_process_approved_report(uuid) to postgres,service_role;

create or replace function public.ai_notification_run_scheduled()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  item record;
  processed integer := 0;
begin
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
  return jsonb_build_object('status','completed','db_points_processed',processed,'ran_at',now());
end;
$$;
revoke all on function public.ai_notification_run_scheduled() from public,anon,authenticated;
grant execute on function public.ai_notification_run_scheduled() to postgres,service_role;

create or replace function public.ai_notification_on_report_approved()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status='approved' and new.deleted_at is null and new.rolled_back_at is null then
    if tg_op='INSERT' then
      perform public.ai_notification_process_approved_report(new.id);
    elsif old.status is distinct from 'approved' then
      perform public.ai_notification_process_approved_report(new.id);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.ai_notification_on_report_approved() from public,anon,authenticated;
drop trigger if exists trg_ai_notification_on_report_approved on public.sales_entry_reports;
create trigger trg_ai_notification_on_report_approved
after insert or update of status on public.sales_entry_reports
for each row execute function public.ai_notification_on_report_approved();

create extension if not exists pg_cron with schema pg_catalog;
do $$
begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    if not exists(select 1 from cron.job where jobname='ai-notification-producer-15m') then
      perform cron.schedule('ai-notification-producer-15m','*/15 * * * *',
        'select public.ai_notification_run_scheduled();');
    end if;
  end if;
end;
$$;

comment on table public.ai_analyst_source_status is
'Readiness registry for six AI analysts. Missing Stock/Supply source adapters remain blocked and never produce guessed quantities.';
comment on function public.ai_notification_run_scheduled() is
'Runs tenant-scoped deterministic AI analyst checks from approved records. Safe to repeat; source_key prevents duplicate notifications.';
