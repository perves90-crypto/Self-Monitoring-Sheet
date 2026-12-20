-- Repair organization hierarchy provisioning when Team Directory contains
-- names that differ only by case/spacing and therefore generate identical codes.
-- Safe to run after migration 0011; keeps Zone -> Division -> Region ordering.

insert into public.org_units(unit_type, code, name, parent_id, is_active)
values ('zone', 'WEST', 'West', null, true)
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = null, is_active = true, updated_at = now();

insert into public.org_units(unit_type, code, name, parent_id, is_active)
select 'division', 'KHULNA', 'Khulna', z.id, true
from public.org_units z
where z.unit_type = 'zone' and z.code = 'WEST' and z.is_active
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id, is_active = true, updated_at = now();

insert into public.org_units(unit_type, code, name, parent_id, is_active)
select 'region', 'JASHORE', 'JASHORE', d.id, true
from public.org_units d
where d.unit_type = 'division' and d.code = 'KHULNA' and d.is_active
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id, is_active = true, updated_at = now();

with region_unit as (
  select id from public.org_units
  where unit_type = 'region' and code = 'JASHORE' and is_active
),
directory_areas as (
  select distinct on (lower(trim(td.area)))
    trim(td.area) as area_name
  from public.team_directory td
  where lower(trim(td.division)) = 'khulna'
    and lower(trim(td.zone)) = 'west'
    and lower(trim(td.region)) = 'jashore'
    and nullif(trim(td.area), '') is not null
  order by lower(trim(td.area)), trim(td.area)
),
area_rows as (
  select
    'JASHORE-' || upper(coalesce(nullif(regexp_replace(area_name, '[^A-Za-z0-9]+', '-', 'g'), ''), 'AREA')) || '-' || upper(substr(md5(lower(trim(area_name))), 1, 8)) as area_code,
    area_name
  from directory_areas
)
insert into public.org_units(unit_type, code, name, parent_id, is_active)
select 'asm_area', a.area_code, a.area_name, r.id, true
from area_rows a
cross join region_unit r
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id, is_active = true, updated_at = now();

with directory_db_points as (
  select distinct on (lower(trim(td.area)), lower(trim(td.db_point)))
    trim(td.area) as area_name,
    trim(td.db_point) as db_point_name
  from public.team_directory td
  where lower(trim(td.division)) = 'khulna'
    and lower(trim(td.zone)) = 'west'
    and lower(trim(td.region)) = 'jashore'
    and nullif(trim(td.area), '') is not null
    and nullif(trim(td.db_point), '') is not null
  order by lower(trim(td.area)), lower(trim(td.db_point)), trim(td.area), trim(td.db_point)
),
area_lookup as (
  select distinct on (lower(trim(u.name)))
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
  order by lower(trim(u.name)), u.code
),
db_rows as (
  select distinct on (a.area_code, lower(trim(d.db_point_name)))
    a.area_code || '-' || upper(coalesce(nullif(regexp_replace(d.db_point_name, '[^A-Za-z0-9]+', '-', 'g'), ''), 'DB')) || '-' || upper(substr(md5(lower(trim(d.db_point_name))), 1, 8)) as db_code,
    d.db_point_name,
    a.area_id
  from directory_db_points d
  join area_lookup a on lower(trim(a.area_name)) = lower(trim(d.area_name))
  order by a.area_code, lower(trim(d.db_point_name)), d.db_point_name
)
insert into public.org_units(unit_type, code, name, parent_id, is_active)
select 'db_point', db_code, db_point_name, area_id, true
from db_rows
on conflict (unit_type, code) do update
set name = excluded.name, parent_id = excluded.parent_id, is_active = true, updated_at = now();
