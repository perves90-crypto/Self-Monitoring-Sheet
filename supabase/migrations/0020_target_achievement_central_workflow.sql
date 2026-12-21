-- Phase 2C: central Target & Achievement workflow.
-- Extend the existing monthly_targets table; do not create a parallel target store.

alter table public.monthly_targets
  alter column so_unit_id drop not null,
  add column if not exists division_unit_id uuid references public.org_units(id) on delete restrict,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id),
  add column if not exists delete_reason text;

alter table public.monthly_targets
  drop constraint if exists monthly_targets_cycle_id_so_unit_id_sku_id_key;

drop trigger if exists trg_target_hierarchy_snapshot on public.monthly_targets;

create unique index if not exists monthly_targets_active_owner_sku_idx
  on public.monthly_targets (
    cycle_id,
    db_point_unit_id,
    coalesce(so_unit_id, '00000000-0000-0000-0000-000000000000'::uuid),
    sku_id
  ) where deleted_at is null;

create index if not exists monthly_targets_active_cycle_db_idx
  on public.monthly_targets(cycle_id, db_point_unit_id)
  where deleted_at is null;

create or replace function public.target_achievement_snapshot_hierarchy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  db_row public.org_units%rowtype;
  area_row public.org_units%rowtype;
  region_row public.org_units%rowtype;
  division_row public.org_units%rowtype;
  zone_row public.org_units%rowtype;
  so_row public.org_units%rowtype;
begin
  select * into db_row
  from public.org_units
  where id = new.db_point_unit_id and unit_type = 'db_point' and is_active;
  if not found then raise exception 'Select an active DB Point'; end if;

  if new.so_unit_id is not null then
    select * into so_row
    from public.org_units
    where id = new.so_unit_id and unit_type = 'so' and is_active;
    if not found or so_row.parent_id is distinct from db_row.id then
      raise exception 'Selected SO must belong to the selected DB Point';
    end if;
  end if;

  select * into area_row from public.org_units
  where id = db_row.parent_id and unit_type = 'asm_area' and is_active;
  select * into region_row from public.org_units
  where id = area_row.parent_id and unit_type = 'region' and is_active;
  select * into division_row from public.org_units
  where id = region_row.parent_id and unit_type = 'division' and is_active;
  select * into zone_row from public.org_units
  where id = division_row.parent_id and unit_type = 'zone' and is_active;

  if area_row.id is null or region_row.id is null
     or division_row.id is null or zone_row.id is null then
    raise exception 'DB Point must have a complete Zone, Division, Region and Area assignment';
  end if;

  new.area_unit_id := area_row.id;
  new.region_unit_id := region_row.id;
  new.division_unit_id := division_row.id;
  new.zone_unit_id := zone_row.id;
  return new;
end;
$$;

create trigger trg_target_hierarchy_snapshot
before insert or update of so_unit_id, db_point_unit_id
on public.monthly_targets
for each row execute function public.target_achievement_snapshot_hierarchy();

create or replace function public.has_role_panel_access(p_module text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $target$
declare
  actor_role text;
  v_role_key text;
  saved_panels text[];
begin
  if auth.uid() is null then return false; end if;
  if public.is_team_admin() then return true; end if;
  actor_role := public.sales_entry_actor_role();
  v_role_key := case actor_role when 'so' then 'sales_officer' else actor_role end;
  if v_role_key is null then return false; end if;

  select rp.panel_access into saved_panels
  from public.role_permissions rp where rp.role_key=v_role_key;

  if found then return coalesce(p_module = any(saved_panels),false); end if;

  return case
    when v_role_key='sales_officer' then p_module in ('Dashboard','Daily Sales Report','Work Calendar','Self Monitoring Analysis','Lifting Entry')
    when v_role_key in ('asm','rsm','zone_manager','division_manager') then p_module in ('Dashboard','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','SKU & Stock','Lifting Entry','Team Management','Reports')
    when v_role_key in ('national_admin','mis') then p_module in ('Dashboard','Reports','Self Monitoring Analysis')
    when v_role_key='system_admin' then p_module in ('Team Management','Audit Trail','Settings')
    else false
  end;
end;
$target$;

revoke all on function public.has_role_panel_access(text) from public,anon;
grant execute on function public.has_role_panel_access(text) to authenticated;

drop policy if exists "scoped target read" on public.monthly_targets;
drop policy if exists "target achievement scoped read" on public.monthly_targets;
create policy "target achievement scoped read"
on public.monthly_targets
for select to authenticated
using (
  deleted_at is null
  and public.has_role_panel_access('Target & Achievement')
  and (
    public.is_team_admin()
    or public.can_access_org_unit(coalesce(so_unit_id, db_point_unit_id))
  )
);

revoke insert, update, delete on public.monthly_targets from anon, authenticated;
grant select on public.monthly_targets to authenticated;
grant execute on function public.has_role_permission(text,text) to authenticated;

create or replace function public.target_achievement_save(
  p_target_month date,
  p_db_point_unit_id uuid,
  p_so_unit_id uuid,
  p_lines jsonb,
  p_reason text default ''
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  cycle_value uuid;
  item jsonb;
  sku_value uuid;
  qty_value numeric;
  existing_id uuid;
  old_qty numeric;
  affected integer := 0;
  scope_unit_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_role_panel_access('Target & Achievement') then
    raise exception 'Permission denied: Target & Achievement panel access';
  end if;
  if p_target_month <> date_trunc('month', p_target_month)::date then
    raise exception 'Target Month must be the first day of the month';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'SKU targets must be a JSON array';
  end if;
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'At least one SKU target is required';
  end if;

  select id into cycle_value
  from public.reporting_cycles
  where cycle_year = extract(year from p_target_month)::integer
    and cycle_month = extract(month from p_target_month)::integer;
  if cycle_value is null then
    insert into public.reporting_cycles(cycle_year,cycle_month)
    values(extract(year from p_target_month)::integer,extract(month from p_target_month)::integer)
    on conflict(cycle_year,cycle_month) do update set cycle_month=excluded.cycle_month
    returning id into cycle_value;
  end if;

  scope_unit_id := coalesce(p_so_unit_id, p_db_point_unit_id);
  if not (public.is_team_admin() or public.can_access_org_unit(scope_unit_id)) then
    raise exception 'You are outside the selected SO / DB Point scope';
  end if;

  for item in select value from jsonb_array_elements(p_lines)
  loop
    sku_value := nullif(item->>'sku_id','')::uuid;
    qty_value := nullif(item->>'target_qty','')::numeric;
    if sku_value is null or qty_value is null or qty_value < 0 then
      raise exception 'Each SKU target needs a valid SKU and non-negative quantity';
    end if;
    if not exists (select 1 from public.sku_items where id = sku_value and is_active) then
      raise exception 'Selected SKU is inactive or unavailable';
    end if;

    select id,target_qty into existing_id,old_qty
    from public.monthly_targets
    where cycle_id = cycle_value
      and db_point_unit_id = p_db_point_unit_id
      and so_unit_id is not distinct from p_so_unit_id
      and sku_id = sku_value
      and deleted_at is null
    for update;

    if existing_id is null then
      if not public.has_role_permission('Target & Achievement','create') then
        raise exception 'Permission denied: Target & Achievement / Create';
      end if;
      insert into public.monthly_targets(
        cycle_id,db_point_unit_id,so_unit_id,sku_id,target_qty,target_value,created_by,updated_at
      ) values (
        cycle_value,p_db_point_unit_id,p_so_unit_id,sku_value,qty_value,0,auth.uid(),now()
      );
      insert into public.audit_log(actor_user_id,entity_table,entity_id,action,new_data)
      values(auth.uid(),'monthly_targets',
        cycle_value::text||':'||p_db_point_unit_id::text||':'||sku_value::text,
        'created',jsonb_build_object('db_point_unit_id',p_db_point_unit_id,
          'so_unit_id',p_so_unit_id,'sku_id',sku_value,'target_qty',qty_value,'reason',coalesce(p_reason,'')));
    else
      if not public.has_role_permission('Target & Achievement','edit') then
        raise exception 'Permission denied: Target & Achievement / Edit';
      end if;
      if nullif(trim(p_reason),'') is null then
        raise exception 'Edit reason is required';
      end if;
      update public.monthly_targets
      set target_qty = qty_value, updated_at = now()
      where id = existing_id;
      insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
      values(auth.uid(),'monthly_targets',existing_id::text,'updated',
        jsonb_build_object('target_qty',old_qty),
        jsonb_build_object('target_qty',qty_value,'reason',trim(p_reason)));
    end if;
    affected := affected + 1;
  end loop;
  return affected;
end;
$$;

create or replace function public.target_achievement_delete(
  p_target_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_row public.monthly_targets%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_role_panel_access('Target & Achievement') then
    raise exception 'Permission denied: Target & Achievement panel access';
  end if;
  if not public.has_role_permission('Target & Achievement','delete') then
    raise exception 'Permission denied: Target & Achievement / Delete';
  end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Delete reason is required'; end if;

  select * into target_row
  from public.monthly_targets
  where id = p_target_id and deleted_at is null
  for update;
  if not found then raise exception 'Target not found'; end if;

  if not (public.is_team_admin()
    or public.can_access_org_unit(coalesce(target_row.so_unit_id,target_row.db_point_unit_id))) then
    raise exception 'You are outside this target scope';
  end if;

  update public.monthly_targets
  set deleted_at = now(), deleted_by = auth.uid(), delete_reason = trim(p_reason),
      updated_at = now()
  where id = p_target_id;

  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(auth.uid(),'monthly_targets',p_target_id::text,'deleted',
    to_jsonb(target_row),
    jsonb_build_object('deleted_by',auth.uid(),'reason',trim(p_reason)));
end;
$$;

revoke all on function public.target_achievement_snapshot_hierarchy() from public,anon,authenticated;
revoke all on function public.target_achievement_save(date,uuid,uuid,jsonb,text) from public,anon,authenticated;
revoke all on function public.target_achievement_delete(uuid,text) from public,anon,authenticated;
grant execute on function public.target_achievement_save(date,uuid,uuid,jsonb,text) to authenticated;
grant execute on function public.target_achievement_delete(uuid,text) to authenticated;

comment on table public.monthly_targets is
  'Central monthly SKU targets for an SO within a DB Point or for the DB Point as a whole. Read scope and write actions are server-enforced by Phase 2C.';
comment on function public.target_achievement_save(date,uuid,uuid,jsonb,text) is
  'Creates or edits monthly SKU targets within assigned hierarchy scope, enforcing central Create/Edit permissions and audit logging.';
comment on function public.target_achievement_delete(uuid,text) is
  'Soft-deletes a monthly SKU target within assigned hierarchy scope, enforcing central Delete permission and recording the reason.';
