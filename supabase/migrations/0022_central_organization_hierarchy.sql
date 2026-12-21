-- Central organization hierarchy: keep Team Directory aligned with org_units
-- and allow authenticated users to read only their assigned hierarchy rows.

create or replace function public.ensure_org_unit(
  p_unit_type text,
  p_name text,
  p_parent_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_name text := upper(btrim(coalesce(p_name, '')));
  found_id uuid;
  slug text;
  generated_code text;
begin
  if normalized_name = '' or (p_unit_type <> 'zone' and p_parent_id is null) then
    return null;
  end if;

  select u.id into found_id
  from public.org_units u
  where u.unit_type = p_unit_type
    and u.parent_id is not distinct from p_parent_id
    and upper(btrim(u.name)) = normalized_name
    and u.is_active
  order by u.code
  limit 1;

  if found_id is not null then
    update public.org_units
    set name = normalized_name, updated_at = now()
    where id = found_id and name is distinct from normalized_name;
    return found_id;
  end if;

  slug := left(coalesce(nullif(regexp_replace(normalized_name, '[^A-Z0-9]+', '-', 'g'), ''), 'UNIT'), 28);
  generated_code := upper(p_unit_type) || '-' || slug || '-' ||
    upper(substr(md5(coalesce(p_parent_id::text, 'ROOT') || ':' || normalized_name), 1, 8));

  insert into public.org_units(unit_type, code, name, parent_id, is_active)
  values (p_unit_type, generated_code, normalized_name, p_parent_id, true)
  on conflict do nothing
  returning id into found_id;

  if found_id is null then
    select u.id into found_id
    from public.org_units u
    where u.unit_type = p_unit_type
      and u.parent_id is not distinct from p_parent_id
      and upper(btrim(u.name)) = normalized_name
    order by u.is_active desc, u.code
    limit 1;
  end if;

  if found_id is null then
    raise exception 'Could not provision organization unit % / %', p_unit_type, normalized_name;
  end if;
  return found_id;
end;
$$;

create or replace function public.provision_team_directory_hierarchy(
  p_zone text,
  p_division text,
  p_region text,
  p_area text,
  p_db_point text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  zone_id uuid;
  division_id uuid;
  region_id uuid;
  area_id uuid;
begin
  if nullif(btrim(p_zone), '') is null then return; end if;
  zone_id := public.ensure_org_unit('zone', p_zone, null);

  if nullif(btrim(p_division), '') is null then return; end if;
  division_id := public.ensure_org_unit('division', p_division, zone_id);

  if nullif(btrim(p_region), '') is null then return; end if;
  region_id := public.ensure_org_unit('region', p_region, division_id);

  if nullif(btrim(p_area), '') is null then return; end if;
  area_id := public.ensure_org_unit('asm_area', p_area, region_id);

  if nullif(btrim(p_db_point), '') is null then return; end if;
  perform public.ensure_org_unit('db_point', p_db_point, area_id);
end;
$$;

create or replace function public.sync_team_directory_hierarchy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.zone := upper(btrim(coalesce(new.zone, '')));
  new.division := upper(btrim(coalesce(new.division, '')));
  new.region := upper(btrim(coalesce(new.region, '')));
  new.area := upper(btrim(coalesce(new.area, '')));
  new.db_point := upper(btrim(coalesce(new.db_point, '')));

  perform public.provision_team_directory_hierarchy(
    new.zone, new.division, new.region, new.area, new.db_point
  );
  return new;
end;
$$;

drop trigger if exists trg_sync_team_directory_hierarchy on public.team_directory;
create trigger trg_sync_team_directory_hierarchy
before insert or update of zone, division, region, area, db_point
on public.team_directory
for each row execute function public.sync_team_directory_hierarchy();

-- Backfill the organization tree from existing Central Team Directory rows.
do $$
declare
  r record;
begin
  for r in
    select distinct zone, division, region, area, db_point
    from public.team_directory
    where nullif(btrim(zone), '') is not null
    order by zone, division, region, area, db_point
  loop
    perform public.provision_team_directory_hierarchy(
      r.zone, r.division, r.region, r.area, r.db_point
    );
  end loop;
end;
$$;

create or replace function public.can_read_team_directory_row(
  p_employee_id text,
  p_zone text,
  p_division text,
  p_region text,
  p_area text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_team_admin()
    or public.is_global_admin()
    or exists (
      select 1
      from public.user_scope_assignments a
      join public.org_units assigned on assigned.id = a.org_unit_id and assigned.is_active
      left join public.org_units parent1 on parent1.id = assigned.parent_id
      left join public.org_units parent2 on parent2.id = parent1.parent_id
      left join public.org_units parent3 on parent3.id = parent2.parent_id
      where a.user_id = auth.uid()
        and a.is_active
        and a.is_primary
        and case a.role
          when 'so' then assigned.unit_type = 'so'
            and upper(btrim(coalesce(p_employee_id, ''))) = upper(btrim(assigned.code))
          when 'asm' then assigned.unit_type = 'asm_area'
            and upper(btrim(coalesce(p_area, ''))) = upper(btrim(assigned.name))
            and upper(btrim(coalesce(p_region, ''))) = upper(btrim(coalesce(parent1.name, '')))
            and upper(btrim(coalesce(p_division, ''))) = upper(btrim(coalesce(parent2.name, '')))
            and upper(btrim(coalesce(p_zone, ''))) = upper(btrim(coalesce(parent3.name, '')))
          when 'rsm' then assigned.unit_type = 'region'
            and upper(btrim(coalesce(p_region, ''))) = upper(btrim(assigned.name))
            and upper(btrim(coalesce(p_division, ''))) = upper(btrim(coalesce(parent1.name, '')))
            and upper(btrim(coalesce(p_zone, ''))) = upper(btrim(coalesce(parent2.name, '')))
          when 'division_manager' then assigned.unit_type = 'division'
            and upper(btrim(coalesce(p_division, ''))) = upper(btrim(assigned.name))
            and upper(btrim(coalesce(p_zone, ''))) = upper(btrim(coalesce(parent1.name, '')))
          when 'zone_manager' then assigned.unit_type = 'zone'
            and upper(btrim(coalesce(p_zone, ''))) = upper(btrim(assigned.name))
          else false
        end
    );
$$;

drop policy if exists "admin reads team directory" on public.team_directory;
create policy "users read assigned central team directory"
on public.team_directory
for select
to authenticated
using (
  public.can_read_team_directory_row(employee_id, zone, division, region, area)
);

revoke all on function public.ensure_org_unit(text,text,uuid) from public, anon, authenticated;
revoke all on function public.provision_team_directory_hierarchy(text,text,text,text,text) from public, anon, authenticated;
revoke all on function public.can_read_team_directory_row(text,text,text,text,text) from public, anon;
grant execute on function public.can_read_team_directory_row(text,text,text,text,text) to authenticated;

comment on function public.can_read_team_directory_row(text,text,text,text,text) is
  'RLS scope guard for Central Team Directory: Admin/global administrators see all; SO, ASM, RSM, Division Manager and Zone Manager see only rows in their assigned hierarchy.';
