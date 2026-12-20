-- Central role and designation alignment for Head Office Admin-managed accounts.
-- Applies after 0011_division_zone_hierarchy.sql.

alter table public.user_scope_assignments drop constraint if exists user_scope_assignments_role_check;
alter table public.user_scope_assignments add constraint user_scope_assignments_role_check
  check (role in ('so','asm','rsm','zone_manager','division_manager','national_admin','system_admin','admin','mis','it'));

alter table public.user_scope_assignments drop constraint if exists user_scope_assignments_scope_check;
alter table public.user_scope_assignments add constraint user_scope_assignments_scope_check
  check (
    (role in ('system_admin','national_admin','admin','mis','it') and org_unit_id is null)
    or (role not in ('system_admin','national_admin','admin','mis','it') and org_unit_id is not null)
  );

create or replace function public.validate_user_scope_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
declare assigned_unit_type text; expected_unit_type text;
begin
  if new.role in ('system_admin','national_admin','admin','mis','it') then
    if new.org_unit_id is not null then raise exception 'Global roles must not have an organization unit'; end if;
    return new;
  end if;
  expected_unit_type := case new.role
    when 'so' then 'so'
    when 'asm' then 'asm_area'
    when 'rsm' then 'region'
    when 'zone_manager' then 'zone'
    when 'division_manager' then 'division'
    else null end;
  select unit_type into assigned_unit_type from public.org_units where id = new.org_unit_id and is_active;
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
    where a.user_id = auth.uid() and a.is_active and a.is_primary and a.role = 'admin'
  );
$$;

create or replace function public.can_access_org_unit(target_unit_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_scope_assignments a
    where a.user_id = auth.uid() and a.is_active
      and (
        a.role in ('system_admin','national_admin','admin','mis','it')
        or (target_unit_id is not null and a.org_unit_id is not null
            and public.org_unit_is_descendant(target_unit_id, a.org_unit_id))
      )
  );
$$;

comment on function public.is_team_admin() is
  'Only an active primary Head Office Admin role can manage the central employee directory and create employee accounts.';
comment on function public.can_access_org_unit(uuid) is
  'Enforces assigned hierarchy scope. National, MIS, IT and technical admin roles are global at the data-policy layer; app permissions still restrict MIS and IT capabilities.';
