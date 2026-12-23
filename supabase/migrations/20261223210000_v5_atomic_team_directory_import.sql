-- Atomic V5 Team Directory + DB Point Master import.
-- The function validates all master-to-area references before any write.
create or replace function public.admin_import_team_directory_v5(
  p_rows jsonb,
  p_db_points jsonb
) returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  item jsonb;
  area_name text;
  point_name text;
  area_id uuid;
  area_matches integer;
  employee_count integer;
  point_count integer;
begin
  if not public.is_team_admin() then
    raise exception 'Admin permission required to import the team directory';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_typeof(p_db_points) <> 'array' then
    raise exception 'Employee rows and DB Point Master must both be JSON arrays';
  end if;
  if jsonb_array_length(p_rows) > 10000 or jsonb_array_length(p_db_points) > 5000 then
    raise exception 'V5 import exceeds the supported row limit';
  end if;

  select count(*) into employee_count
  from jsonb_array_elements(p_rows) e
  where nullif(btrim(e->>'employee_id'),'') is not null;
  if employee_count = 0 then
    raise exception 'V5 import contains no Employee IDs';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) e
    group by lower(btrim(e->>'employee_id')) having count(*) > 1
  ) then
    raise exception 'Duplicate Employee IDs are not allowed';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_db_points) d
    group by upper(btrim(d->>'name')) having count(*) > 1
  ) then
    raise exception 'Duplicate DB Point Master names are not allowed';
  end if;

  -- Validate every DB Point Master row and resolve its Area uniquely.
  for item in select value from jsonb_array_elements(p_db_points)
  loop
    point_name := upper(btrim(coalesce(item->>'name','')));
    area_name := upper(btrim(coalesce(item->>'area_reference','')));
    if point_name = '' or area_name = '' then
      raise exception 'DB Point Master rows require both name and area_reference';
    end if;

    select count(*), min(u.id::text)::uuid
      into area_matches, area_id
    from public.org_units u
    where u.unit_type = 'asm_area'
      and u.is_active
      and upper(btrim(u.name)) = area_name;

    if area_matches = 0 then
      raise exception 'DB Point Master Area Reference "%" does not match an existing active Area', area_name;
    elsif area_matches > 1 then
      raise exception 'DB Point Master Area Reference "%" matches multiple Areas; add a region-qualified mapping before importing', area_name;
    end if;
  end loop;

  -- Employee upsert and DB Point provisioning run in this same transaction.
  perform public.admin_upsert_team_directory(p_rows);

  for item in select value from jsonb_array_elements(p_db_points)
  loop
    point_name := upper(btrim(item->>'name'));
    area_name := upper(btrim(item->>'area_reference'));
    select u.id into area_id
    from public.org_units u
    where u.unit_type = 'asm_area'
      and u.is_active
      and upper(btrim(u.name)) = area_name
    limit 1;
    perform public.ensure_org_unit('db_point', point_name, area_id);
  end loop;

  select count(*) into point_count from jsonb_array_elements(p_db_points);
  return employee_count;
end;
$function$;

revoke all on function public.admin_import_team_directory_v5(jsonb,jsonb) from public;
grant execute on function public.admin_import_team_directory_v5(jsonb,jsonb) to authenticated;
