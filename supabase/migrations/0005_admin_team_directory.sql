-- Central Team Directory and Admin-only management.
-- Apply after 0004_role_scope_alignment.sql.

alter table public.user_scope_assignments
  drop constraint if exists user_scope_assignments_role_check;
alter table public.user_scope_assignments
  add constraint user_scope_assignments_role_check
  check (role in ('so','asm','rsm','zone_manager','national_admin','system_admin','admin'));

alter table public.user_scope_assignments
  drop constraint if exists user_scope_assignments_scope_check;
alter table public.user_scope_assignments
  add constraint user_scope_assignments_scope_check
  check (
    (role in ('system_admin','national_admin','admin') and org_unit_id is null)
    or (role not in ('system_admin','national_admin','admin') and org_unit_id is not null)
  );

create or replace function public.validate_user_scope_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
declare assigned_unit_type text; expected_unit_type text;
begin
  if new.role in ('system_admin','national_admin','admin') then
    if new.org_unit_id is not null then raise exception 'Global roles must not have an organization unit'; end if;
    return new;
  end if;
  expected_unit_type := case new.role
    when 'so' then 'so' when 'asm' then 'asm_area'
    when 'rsm' then 'region' when 'zone_manager' then 'zone' else null end;
  select unit_type into assigned_unit_type from public.org_units
    where id = new.org_unit_id and is_active;
  if assigned_unit_type is null or assigned_unit_type <> expected_unit_type then
    raise exception 'Role % must be assigned to an active % organization unit', new.role, expected_unit_type;
  end if;
  return new;
end;
$$;

create or replace function public.is_team_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_scope_assignments a
    where a.user_id = auth.uid() and a.is_active and a.role = 'admin'
  );
$$;

create table if not exists public.team_directory (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null unique,
  full_name text not null,
  designation text not null default '',
  access_scope text not null default '',
  joining_date date,
  service_duration text not null default '',
  login_id text not null default '',
  mobile text not null default '',
  email text not null default '',
  zone text not null default '',
  division text not null default '',
  region text not null default '',
  area text not null default '',
  db_point text not null default '',
  reporting_parent_type text not null default '',
  reporting_parent_name text not null default '',
  account_status text not null default 'Active' check (account_status in ('Active','Inactive')),
  remarks text not null default '',
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists team_directory_designation_idx on public.team_directory(designation);
create index if not exists team_directory_region_area_idx on public.team_directory(region, area);
create index if not exists team_directory_zone_division_idx on public.team_directory(zone, division);
create index if not exists team_directory_name_search_idx on public.team_directory using gin (to_tsvector('simple', full_name));

alter table public.team_directory enable row level security;
drop policy if exists "admin reads team directory" on public.team_directory;
create policy "admin reads team directory" on public.team_directory
  for select to authenticated using (public.is_team_admin());
drop policy if exists "admin writes team directory" on public.team_directory;
create policy "admin writes team directory" on public.team_directory
  for all to authenticated using (public.is_team_admin()) with check (public.is_team_admin());

create or replace function public.audit_team_directory_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log(actor_user_id,entity_table,entity_id,action,new_data)
    values(auth.uid(),'team_directory',new.id::text,'created',to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
    values(auth.uid(),'team_directory',new.id::text,'updated',to_jsonb(old),to_jsonb(new));
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data)
    values(auth.uid(),'team_directory',old.id::text,'deleted',to_jsonb(old));
    return old;
  end if;
  return null;
end;
$$;
drop trigger if exists trg_audit_team_directory on public.team_directory;
create trigger trg_audit_team_directory
after insert or update or delete on public.team_directory
for each row execute function public.audit_team_directory_change();

create or replace function public.admin_upsert_team_directory(p_rows jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare affected integer;
begin
  if not public.is_team_admin() then raise exception 'Admin permission required to manage the team directory'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Input must be a JSON array'; end if;
  if jsonb_array_length(p_rows) > 10000 then raise exception 'Import is limited to 10000 rows'; end if;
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
    service_duration=excluded.service_duration, login_id=excluded.login_id,
    mobile=excluded.mobile, email=excluded.email, zone=excluded.zone,
    division=excluded.division, region=excluded.region, area=excluded.area,
    db_point=excluded.db_point, reporting_parent_type=excluded.reporting_parent_type,
    reporting_parent_name=excluded.reporting_parent_name,
    account_status=excluded.account_status, remarks=excluded.remarks,
    updated_by=auth.uid(), updated_at=now();
  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.admin_upsert_team_directory(jsonb) from public, anon;
grant execute on function public.admin_upsert_team_directory(jsonb) to authenticated;
comment on table public.team_directory is 'Central employee directory. Access and mutations are restricted to explicitly assigned Admin users.';
comment on function public.is_team_admin() is 'True only for users explicitly assigned the admin role; MIS and IT roles do not inherit Admin access.';
