-- Founder read access to Depot Inventory, restricted to active Company + Concern membership.
-- This is read-only; all stock mutation RPCs remain out of scope.
-- Requires the separately reviewed Founder identity migration to be applied first.

create or replace function public.supply_chain_can_view_depot_inventory(
  p_depot_location_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select auth.uid() is not null
    and exists (
      select 1
      from public.supply_chain_locations l
      where l.id = p_depot_location_id
        and l.location_type = 'depot'
        and public.supply_chain_has_active_concern_membership(
          auth.uid(), l.company_id, l.concern_id
        )
        and (
          public.is_founder_system_owner()
          or exists (
            select 1
            from public.supply_chain_role_assignments a
            where a.user_id = auth.uid()
              and a.company_id = l.company_id
              and a.concern_id = l.concern_id
              and a.is_active
              and a.is_primary
              and (
                (a.role_key = 'depot' and a.location_id = l.id)
                or a.role_key in ('admin_department', 'distribution_manager')
              )
          )
        )
    );
$function$;

revoke all on function public.supply_chain_can_view_depot_inventory(uuid)
  from public, anon;
grant execute on function public.supply_chain_can_view_depot_inventory(uuid)
  to authenticated;

comment on function public.supply_chain_can_view_depot_inventory(uuid) is
  'Allows active tenant members with a matching Depot/management assignment to read Depot inventory; verified Founder may read only within an active Company + Concern membership. Does not grant stock mutation rights.';
