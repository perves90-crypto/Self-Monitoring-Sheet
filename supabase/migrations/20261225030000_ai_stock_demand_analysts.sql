-- Connect the two remaining analyst domains to the verified central Stock and Demand modules.
-- This migration reads only central, scoped source records and never changes them.
alter table public.ai_analyst_source_status
  drop constraint if exists ai_analyst_source_status_readiness_check;
alter table public.ai_analyst_source_status
  add constraint ai_analyst_source_status_readiness_check
  check (readiness in ('ready','partial','blocked_missing_source','blocked_schema_validation'));

create or replace function public.ai_analyst_source_status_normalize()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.analyst_key='ai_db_point_lifting_stock'
     and to_regclass('public.sku_stock_documents') is not null
     and to_regclass('public.sku_stock_ledger') is not null then
    new.readiness := 'ready';
    new.reason := 'Central DB stock snapshots, SKU reorder levels and append-only stock ledger are connected. Alerts wait for populated DB stock snapshots.';
  elsif new.analyst_key='ai_demand_stockout_supply_gap'
     and to_regclass('public.supply_chain_demands') is not null
     and to_regclass('public.supply_chain_demand_lines') is not null
     and to_regclass('public.supply_chain_locations') is not null
     and to_regclass('public.sku_stock_documents') is not null then
    new.readiness := 'partial';
    new.reason := 'Distributor demand vs recorded DB stock and delayed depot handoff checks are connected. Depot stock, dispatch and receipt confirmations are not yet source modules, so no depot supply shortage is inferred.';
  end if;
  return new;
end;
$$;
revoke all on function public.ai_analyst_source_status_normalize() from public,anon,authenticated;
drop trigger if exists trg_ai_analyst_source_status_normalize on public.ai_analyst_source_status;
create trigger trg_ai_analyst_source_status_normalize
before insert or update of analyst_key,readiness,reason
on public.ai_analyst_source_status
for each row execute function public.ai_analyst_source_status_normalize();

update public.ai_analyst_source_status
set readiness='ready',
    reason='Central DB stock snapshots, SKU reorder levels and append-only stock ledger are connected. Alerts wait for populated DB stock snapshots.',
    checked_at=now()
where analyst_key='ai_db_point_lifting_stock'
  and to_regclass('public.sku_stock_documents') is not null
  and to_regclass('public.sku_stock_ledger') is not null;

update public.ai_analyst_source_status
set readiness='partial',
    reason='Distributor demand vs recorded DB stock and delayed depot handoff checks are connected. Depot stock, dispatch and receipt confirmations are not yet source modules, so no depot supply shortage is inferred.',
    checked_at=now()
where analyst_key='ai_demand_stockout_supply_gap'
  and to_regclass('public.supply_chain_demands') is not null
  and to_regclass('public.supply_chain_demand_lines') is not null
  and to_regclass('public.supply_chain_locations') is not null
  and to_regclass('public.sku_stock_documents') is not null;

create or replace function public.ai_notification_process_stock_demand(p_db_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  stock_doc record;
  db_row record;
  tenant_row record;
  scope_row record;
  stock_line jsonb;
  sku_row record;
  ledger_row record;
  demand_row record;
  notification_id uuid;
  recipients_added integer := 0;
  notifications_created integer := 0;
  sku_code_value text;
  quantity_text text;
  available_text text;
  available_qty numeric;
  current_qty numeric;
  reorder_qty numeric;
  gap_qty numeric;
  pending_days integer;
begin
  -- DB Point stock balance and lifting/transfer risk.
  for stock_doc in
    select d.*
    from public.sku_stock_documents d
    where d.document_type='db_stock'
      and nullif(btrim(d.scope_db_code),'') is not null
      and (p_db_code is null or upper(btrim(d.scope_db_code))=upper(btrim(p_db_code)))
  loop
    select u.id,u.code,u.name into db_row
    from public.org_units u
    where u.unit_type='db_point' and u.is_active
      and (upper(btrim(u.code))=upper(btrim(stock_doc.scope_db_code))
        or upper(btrim(u.name))=upper(btrim(stock_doc.scope_db_code)))
    order by u.code limit 1;
    if not found then continue; end if;

    for tenant_row in
      select distinct m.company_id,m.concern_id
      from public.user_scope_assignments a
      join public.user_concern_memberships m on m.user_id=a.user_id and m.is_active
      where a.is_active and a.role='so'
        and public.org_unit_is_descendant(a.org_unit_id,db_row.id)
    loop
      with recursive path as (
        select id,parent_id,unit_type,0 as depth from public.org_units where id=db_row.id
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

      for stock_line in
        select value from jsonb_array_elements(
          case when jsonb_typeof(stock_doc.payload)='array' then stock_doc.payload else '[]'::jsonb end
        )
      loop
        sku_code_value := upper(btrim(coalesce(stock_line->>'skuCode','')));
        quantity_text := nullif(btrim(coalesce(stock_line->>'quantity','')),'');
        if sku_code_value='' or quantity_text !~ '^-?[0-9]+([.][0-9]+)?$' then continue; end if;
        current_qty := quantity_text::numeric;

        select s.id,s.sku_name,coalesce(s.reorder_level,0)::numeric as reorder_level
          into sku_row
        from public.sku_items s
        where upper(btrim(s.sku_code))=sku_code_value and s.is_active
        order by s.updated_at desc limit 1;
        if not found then continue; end if;
        reorder_qty := sku_row.reorder_level;
        if not (current_qty<0 or (reorder_qty>0 and current_qty<=reorder_qty)) then continue; end if;

        select l.transaction_type,l.occurred_at,l.source,l.quantity_delta
          into ledger_row
        from public.sku_stock_ledger l
        where upper(btrim(l.db_code))=upper(btrim(stock_doc.scope_db_code))
          and upper(btrim(l.sku_code))=sku_code_value
        order by l.occurred_at desc limit 1;

        insert into public.ai_notifications(
          company_id,concern_id,source_key,source_type,category,severity,title,body,
          observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,
          area_unit_id,db_point_unit_id,sku_id,occurred_at,dedupe_key
        ) values (
          tenant_row.company_id,tenant_row.concern_id,
          'stock-risk:'||db_row.id::text||':'||sku_row.id::text,
          'central_stock_snapshot','db_point_lifting_stock',
          case when current_qty<0 then 'critical' else 'important' end,
          case when current_qty<0 then 'Negative DB Point stock balance' else 'DB Point stock at or below reorder level' end,
          'Central DB Point stock records show '||
            case when current_qty<0 then 'a negative balance' else 'stock at or below the configured reorder level' end||
            ' for '||sku_row.sku_name||'. Verify stock movement and approved IMS before action.',
          jsonb_build_object(
            'db_point_unit_id',db_row.id,'db_point_code',db_row.code,'sku_id',sku_row.id,
            'sku_code',sku_code_value,'sku_name',sku_row.sku_name,
            'current_stock_qty',current_qty,'reorder_level',reorder_qty,
            'negative_balance',current_qty<0,'stock_document_updated_at',stock_doc.updated_at,
            'last_ledger_transaction_type',ledger_row.transaction_type,
            'last_ledger_occurred_at',ledger_row.occurred_at,
            'last_ledger_source',ledger_row.source,'last_ledger_quantity_delta',ledger_row.quantity_delta
          ),
          jsonb_build_object(
            'action','Review DB Stock Ledger, opening balance, lifting, transfers and approved IMS reconciliation.',
            'guardrail','AI recommendation only. It does not change stock balances or create a stock transaction.'
          ),
          scope_row.zone_id,scope_row.division_id,scope_row.region_id,scope_row.area_id,
          db_row.id,sku_row.id,stock_doc.updated_at,
          'stock-risk:'||db_row.id::text||':'||sku_row.id::text
        )
        on conflict(concern_id,source_key) do update set
          severity=excluded.severity,title=excluded.title,body=excluded.body,
          observation=excluded.observation,recommended_action=excluded.recommended_action,
          detected_at=now(),updated_at=now()
        returning id into notification_id;
        recipients_added := recipients_added + public.ai_notification_dispatch_internal(notification_id);
        notifications_created := notifications_created+1;
      end loop;
    end loop;
  end loop;

  -- Distributor demand versus its current recorded DB Point stock.
  for demand_row in
    select d.id as demand_id,d.demand_number,d.workflow_status,d.created_at as demand_created_at,
      d.updated_at as demand_updated_at,d.depot_location_id,
      l.id as demand_line_id,l.sku_id,l.requested_cartons,
      s.sku_code,s.sku_name,
      db.id as db_point_id,db.code as db_code,db.name as db_name,
      dist.location_name as distributor_name,
      depot.location_name as depot_name,
      stock.payload as stock_payload,stock.updated_at as stock_updated_at
    from public.supply_chain_demands d
    join public.supply_chain_demand_lines l on l.demand_id=d.id
    join public.sku_items s on s.id=l.sku_id and s.is_active
    join public.supply_chain_locations dist on dist.id=d.distributor_location_id and dist.is_active
    join public.org_units db on db.id=dist.org_unit_id and db.unit_type='db_point' and db.is_active
    left join public.supply_chain_locations depot on depot.id=d.depot_location_id
    left join lateral (
      select stock.payload,stock.updated_at
      from public.sku_stock_documents stock
      where stock.document_type='db_stock'
        and (upper(btrim(stock.scope_db_code))=upper(btrim(coalesce(db.code,db.name)))
          or upper(btrim(stock.scope_db_code))=upper(btrim(db.name)))
      order by stock.updated_at desc limit 1
    ) stock on true
    where d.workflow_status<>'cancelled'
      and (p_db_code is null or upper(btrim(coalesce(db.code,db.name)))=upper(btrim(p_db_code))
        or upper(btrim(db.name))=upper(btrim(p_db_code)))
  loop
    if demand_row.stock_payload is null or jsonb_typeof(demand_row.stock_payload)<>'array' then continue; end if;
    available_qty := null;
    select case
        when coalesce(value->>'quantity','') ~ '^-?[0-9]+([.][0-9]+)?$'
          then (value->>'quantity')::numeric else null end
      into available_qty
    from jsonb_array_elements(demand_row.stock_payload)
    where upper(btrim(coalesce(value->>'skuCode','')))=upper(btrim(demand_row.sku_code))
    limit 1;
    if available_qty is null or demand_row.requested_cartons<=available_qty then continue; end if;
    gap_qty := demand_row.requested_cartons-available_qty;

    for tenant_row in
      select distinct m.company_id,m.concern_id
      from public.user_scope_assignments a
      join public.user_concern_memberships m on m.user_id=a.user_id and m.is_active
      where a.is_active and a.role='so'
        and public.org_unit_is_descendant(a.org_unit_id,demand_row.db_point_id)
    loop

    with recursive path as (
      select id,parent_id,unit_type,0 as depth from public.org_units where id=demand_row.db_point_id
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

    insert into public.ai_notifications(
      company_id,concern_id,source_key,source_type,category,severity,title,body,
      observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,
      area_unit_id,db_point_unit_id,sku_id,occurred_at,dedupe_key
    ) values (
      tenant_row.company_id,tenant_row.concern_id,
      'demand-stock-gap:'||demand_row.demand_id::text||':'||demand_row.demand_line_id::text,
      'supply_chain_demand','demand_stockout_supply_gap',
      case when available_qty<=0 or demand_row.requested_cartons>available_qty*2 then 'critical' else 'important' end,
      'Distributor demand exceeds recorded DB stock',
      'Demand '||demand_row.demand_number||' requests '||demand_row.requested_cartons||
        ' cartons of '||demand_row.sku_name||', while the latest DB stock snapshot records '||
        available_qty||' cartons. This is a demand-versus-DB-stock pressure signal, not proof of a depot supply shortage.',
      jsonb_build_object(
        'demand_id',demand_row.demand_id,'demand_number',demand_row.demand_number,
        'workflow_status',demand_row.workflow_status,'demand_line_id',demand_row.demand_line_id,
        'db_point_unit_id',demand_row.db_point_id,'db_point_code',demand_row.db_code,
        'distributor',demand_row.distributor_name,'depot',demand_row.depot_name,
        'sku_id',demand_row.sku_id,'sku_code',demand_row.sku_code,'sku_name',demand_row.sku_name,
        'requested_cartons',demand_row.requested_cartons,'recorded_db_stock_cartons',available_qty,
        'gap_cartons',gap_qty,'stock_snapshot_updated_at',demand_row.stock_updated_at
      ),
      jsonb_build_object(
        'action','Verify the current DB balance and check depot availability, allocation and dispatch plan.',
        'guardrail','No depot shortage, dispatch delay or delivery failure is asserted without verified depot inventory and dispatch/receipt records.'
      ),
      scope_row.zone_id,scope_row.division_id,scope_row.region_id,scope_row.area_id,
      demand_row.db_point_id,demand_row.sku_id,demand_row.demand_created_at,
      'demand-stock-gap:'||demand_row.demand_id::text||':'||demand_row.demand_line_id::text
    )
    on conflict(concern_id,source_key) do update set
      severity=excluded.severity,title=excluded.title,body=excluded.body,
      observation=excluded.observation,recommended_action=excluded.recommended_action,
      detected_at=now(),updated_at=now()
    returning id into notification_id;
    recipients_added := recipients_added + public.ai_notification_dispatch_internal(notification_id);
    notifications_created := notifications_created+1;
    end loop;
  end loop;

  -- Final approved handoff to Depot that has not been updated for 3+ days.
  for demand_row in
    select d.id as demand_id,d.demand_number,d.workflow_status,d.updated_at as demand_updated_at,
      d.depot_location_id,dist.location_name as distributor_name,
      db.id as db_point_id,db.code as db_code,depot.location_name as depot_name
    from public.supply_chain_demands d
    join public.supply_chain_locations dist on dist.id=d.distributor_location_id and dist.is_active
    join public.org_units db on db.id=dist.org_unit_id and db.unit_type='db_point' and db.is_active
    left join public.supply_chain_locations depot on depot.id=d.depot_location_id
    where d.workflow_status='delivery_pending'
      and d.updated_at<=now()-interval '3 days'
      and (p_db_code is null or upper(btrim(coalesce(db.code,db.name)))=upper(btrim(p_db_code))
        or upper(btrim(db.name))=upper(btrim(p_db_code)))
  loop
    pending_days := greatest(0,floor(extract(epoch from (now()-demand_row.demand_updated_at))/86400)::integer);
    for tenant_row in
      select distinct m.company_id,m.concern_id
      from public.user_scope_assignments a
      join public.user_concern_memberships m on m.user_id=a.user_id and m.is_active
      where a.is_active and a.role='so'
        and public.org_unit_is_descendant(a.org_unit_id,demand_row.db_point_id)
    loop

    with recursive path as (
      select id,parent_id,unit_type,0 as depth from public.org_units where id=demand_row.db_point_id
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

    insert into public.ai_notifications(
      company_id,concern_id,source_key,source_type,category,severity,title,body,
      observation,recommended_action,zone_unit_id,division_unit_id,region_unit_id,
      area_unit_id,db_point_unit_id,occurred_at,dedupe_key
    ) values (
      tenant_row.company_id,tenant_row.concern_id,
      'demand-handoff:'||demand_row.demand_id::text,
      'supply_chain_demand','demand_stockout_supply_gap',
      case when pending_days>=7 then 'critical' else 'important' end,
      'Approved demand is awaiting Depot handoff update',
      'Demand '||demand_row.demand_number||' has remained in the Depot handoff stage for '||
        pending_days||' days. Verify the latest depot and dispatch status; no dispatch or delivery failure is inferred.',
      jsonb_build_object('demand_id',demand_row.demand_id,'demand_number',demand_row.demand_number,
        'workflow_status',demand_row.workflow_status,'distributor',demand_row.distributor_name,
        'depot',demand_row.depot_name,'handoff_updated_at',demand_row.demand_updated_at,
        'days_in_handoff',pending_days),
      jsonb_build_object(
        'action','Confirm depot allocation, dispatch reference and receipt confirmation in the authorized supply workflow.',
        'guardrail','Current Demand workflow does not yet contain verified dispatch and receipt events.'
      ),
      scope_row.zone_id,scope_row.division_id,scope_row.region_id,scope_row.area_id,
      demand_row.db_point_id,null,demand_row.demand_updated_at,
      'demand-handoff:'||demand_row.demand_id::text
    )
    on conflict(concern_id,source_key) do update set
      severity=excluded.severity,title=excluded.title,body=excluded.body,
      observation=excluded.observation,recommended_action=excluded.recommended_action,
      detected_at=now(),updated_at=now()
    returning id into notification_id;
    recipients_added := recipients_added + public.ai_notification_dispatch_internal(notification_id);
    notifications_created := notifications_created+1;
    end loop;
  end loop;

  return jsonb_build_object(
    'status','completed','notifications_upserted',notifications_created,
    'recipients_added',recipients_added,'db_code_filter',p_db_code,'ran_at',now()
  );
end;
$$;
revoke all on function public.ai_notification_process_stock_demand(text) from public,anon,authenticated;
grant execute on function public.ai_notification_process_stock_demand(text) to postgres,service_role;

create or replace function public.ai_notification_stock_demand_source_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name='sku_stock_documents' then
    perform public.ai_notification_process_stock_demand(new.scope_db_code);
    return new;
  elsif tg_op='DELETE' then
    perform public.ai_notification_process_stock_demand(null);
    return old;
  else
    perform public.ai_notification_process_stock_demand(null);
    return new;
  end if;
end;
$$;
revoke all on function public.ai_notification_stock_demand_source_changed() from public,anon,authenticated;

drop trigger if exists trg_ai_notification_stock_snapshot_changed on public.sku_stock_documents;
create trigger trg_ai_notification_stock_snapshot_changed
after insert or update of payload,updated_at on public.sku_stock_documents
for each row
when (new.document_type='db_stock')
execute function public.ai_notification_stock_demand_source_changed();

drop trigger if exists trg_ai_notification_demand_changed on public.supply_chain_demands;
create trigger trg_ai_notification_demand_changed
after insert or update of workflow_status,updated_at on public.supply_chain_demands
for each row execute function public.ai_notification_stock_demand_source_changed();

drop trigger if exists trg_ai_notification_demand_line_changed on public.supply_chain_demand_lines;
create trigger trg_ai_notification_demand_line_changed
after insert or update or delete on public.supply_chain_demand_lines
for each row execute function public.ai_notification_stock_demand_source_changed();

comment on function public.ai_notification_process_stock_demand(text) is
'Analyzes central DB stock snapshots, SKU reorder levels, distributor demand versus recorded DB stock, and aged Depot handoffs. Does not infer depot shortage or delivery failure without verified depot inventory and dispatch/receipt records.';
