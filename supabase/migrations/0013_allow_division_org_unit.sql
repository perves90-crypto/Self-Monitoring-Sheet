-- Permit the confirmed Zone → Division → Region hierarchy.
-- Repairs databases where the earlier hierarchy migration did not complete.

alter table public.org_units
  drop constraint if exists org_units_unit_type_check;

alter table public.org_units
  add constraint org_units_unit_type_check
  check (unit_type in ('zone','division','region','asm_area','db_point','so'));

alter table public.org_units
  drop constraint if exists org_units_check;
alter table public.org_units
  drop constraint if exists org_units_root_parent_check;

alter table public.org_units
  add constraint org_units_root_parent_check
  check (
    (unit_type = 'zone' and parent_id is null) or
    (unit_type <> 'zone' and parent_id is not null)
  );

create or replace function public.validate_org_parent()
returns trigger
language plpgsql
as $$
declare
  parent_type text;
begin
  if new.parent_id is null then
    if new.unit_type <> 'zone' then
      raise exception 'Only Zone may be a root unit';
    end if;
    return new;
  end if;

  select unit_type into parent_type
  from public.org_units
  where id = new.parent_id;

  if parent_type is null then
    raise exception 'Parent organization unit not found';
  end if;

  if (new.unit_type = 'division' and parent_type <> 'zone')
     or (new.unit_type = 'region' and parent_type <> 'division')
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

comment on constraint org_units_root_parent_check on public.org_units is
  'Zone is the root; Zone → Division → Region → ASM Area → DB Point → SO.';
