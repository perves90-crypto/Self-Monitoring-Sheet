-- Fix Sales Entry hierarchy snapshot to follow the confirmed organization tree:
-- Zone -> Division -> Region -> ASM Area -> DB Point -> SO.
-- The previous trigger incorrectly expected Region -> Zone and skipped Division.

create or replace function public.sales_entry_snapshot_hierarchy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  so_row public.org_units%rowtype;
  db_row public.org_units%rowtype;
  area_row public.org_units%rowtype;
  region_row public.org_units%rowtype;
  division_row public.org_units%rowtype;
  zone_row public.org_units%rowtype;
begin
  select * into so_row
  from public.org_units
  where id = new.so_unit_id
    and unit_type = 'so'
    and is_active;

  if not found then
    raise exception 'Selected owner must be an active SO';
  end if;

  select * into db_row
  from public.org_units
  where id = so_row.parent_id
    and unit_type = 'db_point'
    and is_active;

  select * into area_row
  from public.org_units
  where id = db_row.parent_id
    and unit_type = 'asm_area'
    and is_active;

  select * into region_row
  from public.org_units
  where id = area_row.parent_id
    and unit_type = 'region'
    and is_active;

  select * into division_row
  from public.org_units
  where id = region_row.parent_id
    and unit_type = 'division'
    and is_active;

  select * into zone_row
  from public.org_units
  where id = division_row.parent_id
    and unit_type = 'zone'
    and is_active;

  if db_row.id is null
     or area_row.id is null
     or region_row.id is null
     or division_row.id is null
     or zone_row.id is null then
    raise exception 'SO must have a complete Zone, Division, Region, Area and DB Point assignment';
  end if;

  new.db_point_unit_id := db_row.id;
  new.area_unit_id := area_row.id;
  new.region_unit_id := region_row.id;
  new.zone_unit_id := zone_row.id;

  return new;
end;
$$;

comment on function public.sales_entry_snapshot_hierarchy() is
  'Snapshots SO hierarchy using Zone -> Division -> Region -> ASM Area -> DB Point -> SO.';
