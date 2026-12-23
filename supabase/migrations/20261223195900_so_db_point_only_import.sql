-- Restrict the Jackson/SO master import to updating DB Point on existing Sales Officers only.
create or replace function public.admin_update_so_db_points(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_input_count integer;
  v_distinct_count integer;
  v_invalid_count integer;
  v_updated_count integer;
begin
  if auth.uid() is null or not public.is_team_admin() then
    raise exception 'Admin permission required to update Sales Officer DB Points';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Input must be a JSON array';
  end if;
  v_input_count := jsonb_array_length(p_rows);
  if v_input_count = 0 or v_input_count > 1000 then
    raise exception 'DB Point import must contain between 1 and 1000 rows';
  end if;

  select count(distinct lower(btrim(x.employee_id)))
    into v_distinct_count
  from jsonb_to_recordset(p_rows) as x(employee_id text, db_point text);
  if v_distinct_count <> v_input_count then
    raise exception 'Duplicate or blank SO ID found; no rows were changed';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as x(employee_id text, db_point text)
    where nullif(btrim(x.employee_id), '') is null
       or nullif(btrim(x.db_point), '') is null
  ) then
    raise exception 'Every mapping must include SO ID and DB Point; no rows were changed';
  end if;

  select count(*) into v_invalid_count
  from jsonb_to_recordset(p_rows) as x(employee_id text, db_point text)
  left join public.team_directory td
    on lower(btrim(td.employee_id)) = lower(btrim(x.employee_id))
  where td.id is null
     or upper(btrim(td.designation)) not in ('SO', 'SALES OFFICER');
  if v_invalid_count > 0 then
    raise exception 'One or more SO IDs do not match an existing Sales Officer; no rows were changed';
  end if;

  update public.team_directory td
     set db_point = btrim(x.db_point),
         updated_by = auth.uid(),
         updated_at = now()
    from jsonb_to_recordset(p_rows) as x(employee_id text, db_point text)
   where lower(btrim(td.employee_id)) = lower(btrim(x.employee_id))
     and upper(btrim(td.designation)) in ('SO', 'SALES OFFICER');
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> v_input_count then
    raise exception 'Expected to update % Sales Officers but updated %; transaction rolled back', v_input_count, v_updated_count;
  end if;
  return v_updated_count;
end;
$function$;

revoke all on function public.admin_update_so_db_points(jsonb) from public;
revoke all on function public.admin_update_so_db_points(jsonb) from anon;
grant execute on function public.admin_update_so_db_points(jsonb) to authenticated;
