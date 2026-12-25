-- Set the Founder contact identity without changing the employee code, Auth UUID, or password.
do $$
declare
  v_rows integer;
begin
  if exists (
    select 1 from public.user_profiles p
    where p.phone = '01720333978'
      and p.user_id <> '97dce10f-3eea-4300-8d13-e849a5d9e3e0'::uuid
  ) then
    raise exception 'Founder mobile number is already assigned to another profile';
  end if;

  update public.user_profiles
     set phone = '01720333978', updated_at = now()
   where user_id = '97dce10f-3eea-4300-8d13-e849a5d9e3e0'::uuid
     and employee_code = '3308329'
     and is_active;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'Expected exactly one active Founder profile with employee code 3308329; updated % rows', v_rows;
  end if;
end;
$$;

-- Founder-only System Owner authorization.
-- This is intentionally bound to the verified Founder mobile identity, immutable Auth UUID, and active profile.
-- Other system_admin accounts retain only their assigned role permissions.
create or replace function public.is_founder_system_owner()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() = '97dce10f-3eea-4300-8d13-e849a5d9e3e0'::uuid
     and exists (
       select 1
       from public.user_profiles p
       where p.user_id = auth.uid()
         and p.phone = '01720333978'
         and p.is_active
     );
$$;

revoke all on function public.is_founder_system_owner() from public;
grant execute on function public.is_founder_system_owner() to authenticated;

-- Permit only the verified Founder to manage the central role-permission table.
create or replace function public.is_team_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.is_founder_system_owner()
      or exists (
        select 1
        from public.user_scope_assignments a
        where a.user_id = auth.uid()
          and a.is_active
          and a.is_primary
          and a.role = 'admin'
      );
$$;

-- Supply Chain access still requires an active membership in the selected tenant.
create or replace function public.supply_chain_actor_role()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when public.is_founder_system_owner()
      and exists (
        select 1 from public.user_concern_memberships m
        where m.user_id = auth.uid() and m.is_active
      )
      then 'system_owner'
    else (
      select a.role_key
      from public.supply_chain_role_assignments a
      where a.user_id = auth.uid() and a.is_active and a.is_primary
      order by a.created_at desc
      limit 1
    )
  end;
$$;

create or replace function public.supply_chain_actor_role(p_company_id uuid, p_concern_id uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when public.is_founder_system_owner()
      and public.supply_chain_has_active_concern_membership(auth.uid(), p_company_id, p_concern_id)
      then 'system_owner'
    else (
      select a.role_key
      from public.supply_chain_role_assignments a
      where a.user_id = auth.uid()
        and a.company_id = p_company_id
        and a.concern_id = p_concern_id
        and a.is_active and a.is_primary
        and public.supply_chain_has_active_concern_membership(auth.uid(), p_company_id, p_concern_id)
      order by a.created_at desc
      limit 1
    )
  end;
$$;

create or replace function public.supply_chain_has_active_primary_assignment(
  p_user_id uuid, p_company_id uuid, p_concern_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.supply_chain_has_active_concern_membership(p_user_id,p_company_id,p_concern_id)
     and (
       (p_user_id = auth.uid() and public.is_founder_system_owner())
       or exists (
         select 1 from public.supply_chain_role_assignments a
         where a.user_id=p_user_id
           and a.company_id=p_company_id
           and a.concern_id=p_concern_id
           and a.is_active and a.is_primary
       )
     );
$$;

create or replace function public.supply_chain_can_view_demand(p_demand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.supply_chain_demands d
    where d.id = p_demand_id
      and public.supply_chain_has_active_concern_membership(auth.uid(), d.company_id, d.concern_id)
      and (
        public.is_founder_system_owner()
        or d.submitted_by = auth.uid()
        or d.assigned_user_id = auth.uid()
        or exists (
          select 1 from public.supply_chain_role_assignments a
          where a.user_id=auth.uid()
            and a.company_id=d.company_id and a.concern_id=d.concern_id
            and a.is_active and a.is_primary
            and a.role_key in ('asm','rsm','admin_department','order_management','finance','distribution_manager')
            and (
              a.org_unit_id is null
              or exists (
                select 1 from public.supply_chain_locations l
                where l.id=d.distributor_location_id
                  and l.company_id=d.company_id and l.concern_id=d.concern_id
                  and l.org_unit_id is not null
                  and public.org_unit_is_descendant(l.org_unit_id,a.org_unit_id)
              )
            )
        )
      )
  );
$$;

create or replace function public.supply_chain_can_view_depot_inventory(p_depot_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.supply_chain_locations l
    where l.id=p_depot_location_id
      and l.location_type='depot'
      and public.supply_chain_has_active_concern_membership(auth.uid(),l.company_id,l.concern_id)
      and (
        public.is_founder_system_owner()
        or exists (
          select 1 from public.supply_chain_role_assignments a
          where a.user_id=auth.uid()
            and a.company_id=l.company_id and a.concern_id=l.concern_id
            and a.is_active and a.is_primary
            and (
              (a.role_key='depot' and a.location_id=l.id)
              or a.role_key in ('admin_department','distribution_manager')
            )
        )
      )
  );
$$;

-- Explicitly limit helper execution to authenticated sessions.
revoke all on function public.supply_chain_actor_role() from public;
revoke all on function public.supply_chain_actor_role(uuid, uuid) from public;
revoke all on function public.supply_chain_has_active_primary_assignment(uuid, uuid, uuid) from public;
revoke all on function public.supply_chain_can_view_demand(uuid) from public;
revoke all on function public.supply_chain_can_view_depot_inventory(uuid) from public;
grant execute on function public.supply_chain_actor_role() to authenticated;
grant execute on function public.supply_chain_actor_role(uuid, uuid) to authenticated;
grant execute on function public.supply_chain_has_active_primary_assignment(uuid, uuid, uuid) to authenticated;
grant execute on function public.supply_chain_can_view_demand(uuid) to authenticated;
grant execute on function public.supply_chain_can_view_depot_inventory(uuid) to authenticated;

-- Preserve the existing workbook validation logic, but allow only the verified Founder
-- to satisfy the Admin Department / Distribution Manager role gate.
do $$
declare
  v_definition text;
  v_old text := $q$if v_role is null or v_role not in ('admin_department','distribution_manager') then$q$;
  v_new text := $q$if not public.is_founder_system_owner()
     and (v_role is null or v_role not in ('admin_department','distribution_manager')) then$q$;
begin
  select pg_get_functiondef('public.supply_chain_master_import_preflight(uuid,uuid,jsonb)'::regprocedure)
    into v_definition;
  if position(v_old in v_definition) = 0 then
    raise exception 'Founder authorization patch could not locate Supply Chain master import role guard';
  end if;
  execute replace(v_definition, v_old, v_new);
end;
$$;
