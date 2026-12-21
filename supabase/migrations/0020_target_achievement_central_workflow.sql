-- Phase 2C: central Target & Achievement storage and server-enforced actions.
-- Keep the legacy monthly_targets table untouched; this table supports both
-- SO-specific targets and DB Point-only targets used by the current UI.

create table if not exists public.target_achievement_targets (
  id uuid primary key default gen_random_uuid(),
  target_month date not null check (target_month = date_trunc('month', target_month)::date),
  db_point_unit_id uuid not null references public.org_units(id) on delete restrict,
  so_unit_id uuid references public.org_units(id) on delete restrict,
  area_unit_id uuid references public.org_units(id) on delete restrict,
  region_unit_id uuid references public.org_units(id) on delete restrict,
  division_unit_id uuid references public.org_units(id) on delete restrict,
  zone_unit_id uuid references public.org_units(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  target_qty numeric(18,3) not null check (target_qty >= 0),
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id),
  delete_reason text,
  constraint target_achievement_owner_type_check check (so_unit_id is null or so_unit_id is not null)
);

create unique index if not exists target_achievement_active_unique_idx
  on public.target_achievement_targets (
    target_month,
    db_point_unit_id,
    coalesce(so_unit_id, '00000000-0000-0000-0000-000000000000'::uuid),
    sku_id
  ) where deleted_at is null;
create index if not exists target_achievement_month_db_idx
  on public.target_achievement_targets(target_month, db_point_unit_id)
  where deleted_at is null;
create index if not exists target_achievement_month_so_idx
  on public.target_achievement_targets(target_month, so_unit_id)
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

drop trigger if exists trg_target_achievement_snapshot_hierarchy
on public.target_achievement_targets;
create trigger trg_target_achievement_snapshot_hierarchy
before insert or update of db_point_unit_id, so_unit_id
on public.target_achievement_targets
for each row execute function public.target_achievement_snapshot_hierarchy();

alter table public.target_achievement_targets enable row level security;
drop policy if exists "target achievement scoped read" on public.target_achievement_targets;
create policy "target achievement scoped read"
on public.target_achievement_targets
for select to authenticated
using (
  deleted_at is null
  and public.has_role_permission('Target & Achievement','view')
  and (
    public.is_team_admin()
    or public.can_access_org_unit(coalesce(so_unit_id, db_point_unit_id))
  )
);

revoke all on public.target_achievement_targets from anon, authenticated;
grant select on public.target_achievement_targets to authenticated;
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
  item jsonb;
  sku_value uuid;
  qty_value numeric;
  existing_id uuid;
  affected integer := 0;
  scope_unit_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_target_month <> date_trunc('month', p_target_month)::date then
    raise exception 'Target Month must be the first day of the month';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'At least one SKU target is required';
  end if;

  scope_unit_id := coalesce(p_so_unit_id, p_db_point_unit_id);
  if not (public.is_team_admin() or public.can_access_org_unit(scope_unit_id)) then
    raise exception 'You are outside the selected SO / DB Point scope';
  end if;

  -- Trigger validates DB Point, SO relationship and trusted hierarchy snapshot.
  perform 1 from public.org_units
  where id = p_db_point_unit_id and unit_type = 'db_point' and is_active;
  if not found then raise exception 'Select an active DB Point'; end if;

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

    select id into existing_id
    from public.target_achievement_targets
    where target_month = p_target_month
      and db_point_unit_id = p_db_point_unit_id
      and so_unit_id is not distinct from p_so_unit_id
      and sku_id = sku_value
      and deleted_at is null
    for update;

    if existing_id is null then
      if not public.has_role_permission('Target & Achievement','create') then
        raise exception 'Permission denied: Target & Achievement / Create';
      end if;
      insert into public.target_achievement_targets(
        target_month,db_point_unit_id,so_unit_id,sku_id,target_qty,created_by,updated_by
      ) values (
        p_target_month,p_db_point_unit_id,p_so_unit_id,sku_value,qty_value,auth.uid(),auth.uid()
      );
      insert into public.audit_log(actor_user_id,entity_table,entity_id,action,new_data)
      values(auth.uid(),'target_achievement_targets',
        p_target_month::text||':'||p_db_point_unit_id::text||':'||sku_value::text,
        'created',jsonb_build_object('db_point_unit_id',p_db_point_unit_id,
          'so_unit_id',p_so_unit_id,'sku_id',sku_value,'target_qty',qty_value,'reason',coalesce(p_reason,'')));
    else
      if not public.has_role_permission('Target & Achievement','edit') then
        raise exception 'Permission denied: Target & Achievement / Edit';
      end if;
      if nullif(trim(p_reason),'') is null then
        raise exception 'Edit reason is required';
      end if;
      update public.target_achievement_targets
      set target_qty = qty_value, updated_by = auth.uid(), updated_at = now()
      where id = existing_id;
      insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
      select auth.uid(),'target_achievement_targets',existing_id::text,'updated',
        jsonb_build_object('target_qty',t.target_qty),
        jsonb_build_object('target_qty',qty_value,'reason',trim(p_reason))
      from public.target_achievement_targets t where t.id = existing_id;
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
  target_row public.target_achievement_targets%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_role_permission('Target & Achievement','delete') then
    raise exception 'Permission denied: Target & Achievement / Delete';
  end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Delete reason is required'; end if;

  select * into target_row
  from public.target_achievement_targets
  where id = p_target_id and deleted_at is null
  for update;
  if not found then raise exception 'Target not found'; end if;

  if not (public.is_team_admin()
    or public.can_access_org_unit(coalesce(target_row.so_unit_id,target_row.db_point_unit_id))) then
    raise exception 'You are outside this target scope';
  end if;

  update public.target_achievement_targets
  set deleted_at = now(), deleted_by = auth.uid(), delete_reason = trim(p_reason),
      updated_by = auth.uid(), updated_at = now()
  where id = p_target_id;

  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(auth.uid(),'target_achievement_targets',p_target_id::text,'deleted',
    to_jsonb(target_row),
    jsonb_build_object('deleted_by',auth.uid(),'reason',trim(p_reason)));
end;
$$;

revoke all on function public.target_achievement_snapshot_hierarchy() from public,anon,authenticated;
revoke all on function public.target_achievement_save(date,uuid,uuid,jsonb,text) from public,anon,authenticated;
revoke all on function public.target_achievement_delete(uuid,text) from public,anon,authenticated;
grant execute on function public.target_achievement_save(date,uuid,uuid,jsonb,text) to authenticated;
grant execute on function public.target_achievement_delete(uuid,text) to authenticated;

comment on table public.target_achievement_targets is
  'Central monthly SKU targets for an SO within a DB Point or for the DB Point as a whole. Read scope and write actions are server-enforced.';
comment on function public.target_achievement_save(date,uuid,uuid,jsonb,text) is
  'Creates or edits monthly SKU targets within assigned hierarchy scope, enforcing central Create/Edit permissions and audit logging.';
comment on function public.target_achievement_delete(uuid,text) is
  'Soft-deletes a monthly SKU target within assigned hierarchy scope, enforcing central Delete permission and recording the reason.';
