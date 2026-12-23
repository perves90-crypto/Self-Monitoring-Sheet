-- Preserve a pre-existing Login ID when the incoming V5 workbook cell is blank.
-- Employee IDs remain the conflict key and are never regenerated.
create or replace function public.admin_upsert_team_directory(p_rows jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path = public
as $function$
declare affected integer;
begin
  if not public.is_team_admin() then
    raise exception 'Admin permission required to manage the team directory';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Input must be a JSON array';
  end if;
  if jsonb_array_length(p_rows) > 10000 then
    raise exception 'Import is limited to 10000 rows';
  end if;
  insert into public.team_directory(
    employee_id,full_name,designation,access_scope,joining_date,service_duration,
    login_id,mobile,email,zone,division,region,area,db_point,
    reporting_parent_type,reporting_parent_name,account_status,remarks,created_by,updated_by
  )
  select
    trim(x.employee_id),coalesce(nullif(trim(x.full_name),''),trim(x.employee_id)),
    coalesce(x.designation,''),coalesce(x.access_scope,''),
    nullif(x.joining_date,'')::date,coalesce(x.service_duration,''),
    coalesce(x.login_id,''),coalesce(x.mobile,''),coalesce(x.email,''),
    coalesce(x.zone,''),coalesce(x.division,''),coalesce(x.region,''),
    coalesce(x.area,''),coalesce(x.db_point,''),
    coalesce(x.reporting_parent_type,''),coalesce(x.reporting_parent_name,''),
    case when lower(coalesce(x.account_status,'active')) in ('inactive','disabled') then 'Inactive' else 'Active' end,
    coalesce(x.remarks,''),auth.uid(),auth.uid()
  from jsonb_to_recordset(p_rows) as x(
    employee_id text, full_name text, designation text, access_scope text,
    joining_date text, service_duration text, login_id text, mobile text, email text,
    zone text, division text, region text, area text, db_point text,
    reporting_parent_type text, reporting_parent_name text, account_status text, remarks text
  )
  where nullif(trim(x.employee_id),'') is not null
  on conflict (employee_id) do update set
    full_name=excluded.full_name, designation=excluded.designation,
    access_scope=excluded.access_scope, joining_date=excluded.joining_date,
    service_duration=excluded.service_duration,
    login_id=case when nullif(btrim(excluded.login_id),'') is null
                  then public.team_directory.login_id else excluded.login_id end,
    mobile=excluded.mobile, email=excluded.email, zone=excluded.zone,
    division=excluded.division, region=excluded.region, area=excluded.area,
    db_point=excluded.db_point, reporting_parent_type=excluded.reporting_parent_type,
    reporting_parent_name=excluded.reporting_parent_name,
    account_status=excluded.account_status, remarks=excluded.remarks,
    updated_by=auth.uid(), updated_at=now();
  get diagnostics affected = row_count;
  return affected;
end;
$function$;
