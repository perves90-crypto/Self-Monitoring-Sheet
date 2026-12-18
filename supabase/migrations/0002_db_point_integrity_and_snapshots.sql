-- Hardening migration: immutable DB Point mapping and write-time hierarchy snapshots.
-- Apply after 0001_initial_schema.sql on a fresh or existing project.

create or replace function public.prevent_db_point_reparent()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.unit_type = 'db_point' and new.parent_id is distinct from old.parent_id then
    raise exception 'DB Point Area mapping is permanent; use a separately reviewed administrative migration';
  end if;
  if old.unit_type = 'db_point' and new.unit_type is distinct from old.unit_type then
    raise exception 'DB Point identity/type cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_db_point_reparent on public.org_units;
create trigger trg_prevent_db_point_reparent
before update of parent_id, unit_type on public.org_units
for each row execute function public.prevent_db_point_reparent();

create or replace function public.fill_sales_hierarchy_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  so_row public.org_units%rowtype;
  db_row public.org_units%rowtype;
  area_row public.org_units%rowtype;
  region_row public.org_units%rowtype;
  zone_row public.org_units%rowtype;
begin
  select * into so_row from public.org_units where id = new.so_unit_id and unit_type = 'so';
  if not found then raise exception 'so_unit_id must reference an SO organization unit'; end if;
  select * into db_row from public.org_units where id = so_row.parent_id and unit_type = 'db_point';
  if not found then raise exception 'SO must belong to a DB Point'; end if;
  select * into area_row from public.org_units where id = db_row.parent_id and unit_type = 'asm_area';
  if not found then raise exception 'DB Point must belong to an ASM Area'; end if;
  select * into region_row from public.org_units where id = area_row.parent_id and unit_type = 'region';
  if not found then raise exception 'ASM Area must belong to a Region'; end if;
  select * into zone_row from public.org_units where id = region_row.parent_id and unit_type = 'zone';
  if not found then raise exception 'Region must belong to a Zone'; end if;

  if tg_table_name = 'daily_sales_entries' then
    -- On insert, take a trusted snapshot from the current SO chain.
    if tg_op = 'INSERT' then
      new.db_point_unit_id := db_row.id;
      new.area_unit_id := area_row.id;
      new.region_unit_id := region_row.id;
      new.zone_unit_id := zone_row.id;
    -- Capture on first submission only; later approval/edit must not rewrite history.
    elsif old.entry_status = 'draft' and new.entry_status in ('submitted','approved') then
      new.db_point_unit_id := db_row.id;
      new.area_unit_id := area_row.id;
      new.region_unit_id := region_row.id;
      new.zone_unit_id := zone_row.id;
    end if;
  elsif tg_table_name = 'monthly_targets' then
    new.db_point_unit_id := db_row.id;
    new.area_unit_id := area_row.id;
    new.region_unit_id := region_row.id;
    new.zone_unit_id := zone_row.id;
  elsif tg_table_name = 'work_calendar_days' then
    new.db_point_unit_id := db_row.id;
    new.area_unit_id := area_row.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sales_hierarchy_snapshot on public.daily_sales_entries;
create trigger trg_sales_hierarchy_snapshot
before insert or update of so_unit_id, entry_status on public.daily_sales_entries
for each row execute function public.fill_sales_hierarchy_snapshot();

drop trigger if exists trg_target_hierarchy_snapshot on public.monthly_targets;
create trigger trg_target_hierarchy_snapshot
before insert or update of so_unit_id on public.monthly_targets
for each row execute function public.fill_sales_hierarchy_snapshot();

drop trigger if exists trg_calendar_hierarchy_snapshot on public.work_calendar_days;
create trigger trg_calendar_hierarchy_snapshot
before insert or update of so_unit_id on public.work_calendar_days
for each row execute function public.fill_sales_hierarchy_snapshot();

comment on function public.prevent_db_point_reparent() is
  'Prevents ordinary updates from changing the permanent DB Point to ASM Area mapping.';
comment on function public.fill_sales_hierarchy_snapshot() is
  'Captures trusted hierarchy identifiers from the SO parent chain; submitted sales history remains stable after later SO transfers.';
