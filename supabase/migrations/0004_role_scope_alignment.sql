-- Align database role names and hierarchy access with the application.
-- Apply after 0003_scope_and_history_hardening.sql.

-- The frontend uses the canonical role key "rsm" (not "region_manager").
alter table public.user_scope_assignments
  drop constraint if exists user_scope_assignments_role_check;

alter table public.user_scope_assignments
  add constraint user_scope_assignments_role_check
  check (role in ('so','asm','rsm','zone_manager','national_admin','system_admin'));

-- National Admin and System Admin have global scope and therefore no org unit.
alter table public.user_scope_assignments
  drop constraint if exists user_scope_assignments_check;

alter table public.user_scope_assignments
  add constraint user_scope_assignments_scope_check
  check (
    (role in ('system_admin','national_admin') and org_unit_id is null)
    or
    (role not in ('system_admin','national_admin') and org_unit_id is not null)
  );

-- A user's active primary role must be unique.
create unique index if not exists user_scope_one_active_primary_idx
  on public.user_scope_assignments(user_id)
  where is_active and is_primary;

-- Validate that scoped roles are assigned to the correct hierarchy level.
create or replace function public.validate_user_scope_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_unit_type text;
  expected_unit_type text;
begin
  if new.role in ('system_admin','national_admin') then
    if new.org_unit_id is not null then
      raise exception 'Global roles must not have an organization unit';
    end if;
    return new;
  end if;

  expected_unit_type := case new.role
    when 'so' then 'so'
    when 'asm' then 'asm_area'
    when 'rsm' then 'region'
    when 'zone_manager' then 'zone'
    else null
  end;

  select unit_type into assigned_unit_type
  from public.org_units
  where id = new.org_unit_id and is_active;

  if assigned_unit_type is null or assigned_unit_type <> expected_unit_type then
    raise exception 'Role % must be assigned to an active % organization unit',
      new.role, expected_unit_type;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_user_scope_assignment on public.user_scope_assignments;
create trigger trg_validate_user_scope_assignment
before insert or update of role, org_unit_id, is_active
on public.user_scope_assignments
for each row execute function public.validate_user_scope_assignment();

-- National Admin and System Admin are global; other roles only see their assigned subtree.
create or replace function public.can_access_org_unit(target_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_scope_assignments a
    where a.user_id = auth.uid()
      and a.is_active
      and (
        a.role in ('system_admin','national_admin')
        or (
          target_unit_id is not null
          and a.org_unit_id is not null
          and public.org_unit_is_descendant(target_unit_id, a.org_unit_id)
        )
      )
  );
$$;

-- Restrict hierarchy reads to the user's own scope rather than exposing all active units.
drop policy if exists "active organization readable to authenticated users" on public.org_units;
create policy "users read organization units in assigned scope"
on public.org_units for select to authenticated
using (is_active and public.can_access_org_unit(id));

-- Let managers read profiles and assignments for users within their authorized subtree.
drop policy if exists "users read own profile or system admin" on public.user_profiles;
create policy "users read own profile or authorized team profiles"
on public.user_profiles for select to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1
    from public.user_scope_assignments a
    where a.user_id = user_profiles.user_id
      and a.is_active
      and public.can_access_org_unit(a.org_unit_id)
  )
);

drop policy if exists "users read own assignments" on public.user_scope_assignments;
create policy "users read own or authorized team assignments"
on public.user_scope_assignments for select to authenticated
using (
  user_id = auth.uid()
  or (org_unit_id is not null and public.can_access_org_unit(org_unit_id))
  or (
    role in ('system_admin','national_admin')
    and exists (
      select 1 from public.user_scope_assignments mine
      where mine.user_id = auth.uid()
        and mine.is_active
        and mine.role in ('system_admin','national_admin')
    )
  )
);

comment on function public.validate_user_scope_assignment() is
  'Enforces SO, ASM, RSM and Zone Manager assignment to the matching hierarchy level; global admin roles have no unit.';
comment on function public.can_access_org_unit(uuid) is
  'RLS scope helper: National Admin and System Admin are global; SO, ASM, RSM and Zone Manager are restricted to their assigned subtree.';
