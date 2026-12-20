-- Add Division as the root of the organization hierarchy and provision
-- the Jashore reporting path from the existing Central Team Directory.
-- Safe to re-run: stable codes + ON CONFLICT keep this migration idempotent.

alter table public.org_units drop constraint if exists org_units_unit_type_check;
alter table public.org_units add constraint org_units_unit_type_check
  check (unit_type in ('division','zone','region','asm_area','db_point','so'));

alter table public.org_units drop constraint if exists org_units_check;
alter table public.org_units add constraint org_units_root_parent_check
  check (
    (unit_type = 'division' and parent_id is null) or
    (unit_type <> 'division' and parent_id is not null)
  );

create or replace function public.validate_org_parent()
returns trigger language plpgsql as $$
declare parent_type text;
begin
  if new.parent_id is null then
    if new.unit_type <> 'division' then
      raise exception 'Only Division may be a root unit';
    end if;
    return new;
  end if;

  select unit_type into parent_type
  from public.org_units where id = new.parent_id;

  if parent_type is null then
    raise exception 'Parent organization unit not found';
  end if;

  if (new.unit_type = 'zone' and parent_type <> 'division')
     or (new.unit_type = 'region' and parent_type <> 'zone')
     or (new.unit_type = 'asm_area' and parent_type <> 'region')
     or (new.unit_type = 'db_point' and parent_type <> 'asm_area')
     or (new.unit_type = 'so' and parent_type <> 'db_point') then
    raise exception 'Invalid parent type for %', new.unit_type;
  end if;

  if new.id is not null then
    if new.parent_id = new.id then
      raise exception 'A unit cannot parent itself';
    end if;
    if exists (
      with recursive descendants(id) as (
        select new.id
        union all
        select child.id
        from public.org_units child
        join descendants d on child.parent_id = d.id
        where child.id <> new.id
      )
      select 1 from descendants where id = new.parent_id
    ) then
      raise exception 'Organization hierarchy cannot contain cycles';
    end if;
  end if;
  return new;
end;
$$;

-- Division and Zone values are the confirmed organizational values.
insert into public.org_units(unit_type, code, name, parent_id, is_active)
values ('division', 'KHULNA', 'Khulna', null, true)
on conflict (unit_type, code) do update
set name = excluded.name, is_active = true, updated_at = now();

insert into public.org_units(unit_type, code, name, parent_id, is_active)
select 'zone', 'WEST', 'West', d.id, true
from public.org_units d
where d.unit_type = 'division' and d.code = 'KHULNA'
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id,
    is_active = true, updated_at = now();

insert into public.org_units(unit_type, code, name, parent_id, is_active)
select 'region', 'JASHORE', 'JASHORE', z.id, true
from public.org_units z
where z.unit_type = 'zone' and z.code = 'WEST'
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id,
    is_active = true, updated_at = now();

-- Create only non-empty Area / DB Point nodes already present in the directory.
-- No Area or DB Point names are invented by this migration.
with region_unit as (
  select id from public.org_units
  where unit_type = 'region' and code = 'JASHORE' and is_active
),
directory_areas as (
  select distinct trim(td.area) as area_name
  from public.team_directory td
  where lower(trim(td.division)) = 'khulna'
    and lower(trim(td.zone)) = 'west'
    and lower(trim(td.region)) = 'jashore'
    and nullif(trim(td.area), '') is not null
),
area_rows as (
  select
    'JASHORE-' || upper(coalesce(nullif(regexp_replace(area_name, '[^A-Za-z0-9]+', '-', 'g'), ''), 'AREA')) || '-' || upper(substr(md5(lower(trim(area_name))), 1, 8)) as area_code,
    area_name
  from directory_areas
)
insert into public.org_units(unit_type, code, name, parent_id, is_active)
select 'asm_area', a.area_code, a.area_name, r.id, true
from area_rows a cross join region_unit r
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id,
    is_active = true, updated_at = now();

with directory_db_points as (
  select distinct
    trim(td.area) as area_name,
    trim(td.db_point) as db_point_name
  from public.team_directory td
  where lower(trim(td.division)) = 'khulna'
    and lower(trim(td.zone)) = 'west'
    and lower(trim(td.region)) = 'jashore'
    and nullif(trim(td.area), '') is not null
    and nullif(trim(td.db_point), '') is not null
),
area_lookup as (
  select
    u.id as area_id,
    u.name as area_name,
    u.code as area_code
  from public.org_units u
  where u.unit_type = 'asm_area'
    and u.parent_id = (
      select id from public.org_units
      where unit_type = 'region' and code = 'JASHORE' and is_active
    )
    and u.is_active
)
insert into public.org_units(unit_type, code, name, parent_id, is_active)
select
  'db_point',
  a.area_code || '-' || upper(coalesce(nullif(regexp_replace(d.db_point_name, '[^A-Za-z0-9]+', '-', 'g'), ''), 'DB')) || '-' || upper(substr(md5(lower(trim(d.db_point_name))), 1, 8)),
  d.db_point_name,
  a.area_id,
  true
from directory_db_points d
join area_lookup a on lower(trim(a.area_name)) = lower(trim(d.area_name))
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id,
    is_active = true, updated_at = now();

comment on constraint org_units_root_parent_check on public.org_units is
  'Division is the root; Zone → Region → ASM Area → DB Point → SO.';
