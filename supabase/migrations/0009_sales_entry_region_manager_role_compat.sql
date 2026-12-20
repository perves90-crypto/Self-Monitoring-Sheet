-- Align the central Sales Entry workflow with the repository's canonical role name.
-- The original schema stores RSM as "region_manager"; normalize it to "rsm"
-- for workflow decisions while preserving the stored role and all assignments.

create or replace function public.sales_entry_actor_role()
returns text language sql stable security definer set search_path=public as $$
  select case when a.role='region_manager' then 'rsm' else a.role end
  from public.user_scope_assignments a
  where a.user_id=auth.uid() and a.is_active and a.is_primary
  order by a.created_at desc limit 1;
$$;

create or replace function public.sales_entry_can_act_for_so(p_so_unit_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.user_scope_assignments a
    where a.user_id=auth.uid() and a.is_active and a.is_primary
      and (
        (a.role='so' and a.org_unit_id=p_so_unit_id)
        or (a.role='asm' and public.org_unit_is_descendant(p_so_unit_id,a.org_unit_id))
        or (a.role in ('rsm','region_manager') and public.org_unit_is_descendant(p_so_unit_id,a.org_unit_id))
      )
  );
$$;

revoke all on function public.sales_entry_actor_role() from public,anon,authenticated;
revoke all on function public.sales_entry_can_act_for_so(uuid) from public,anon;
grant execute on function public.sales_entry_can_act_for_so(uuid) to authenticated;
