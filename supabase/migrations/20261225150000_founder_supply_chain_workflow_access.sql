-- Founder-only Supply Chain workflow access.
-- The Founder may operate demand workflows only inside an actively selected Company + Concern.
-- All workflow-state, recipient, distributor/depot, financial, and audit validations remain in force.
-- This migration is intentionally separate from the Founder identity migration.

do $$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  -- Tenant-bound Demand Submit: allow the verified Founder without a Supply Chain role
  -- assignment, but retain active Concern membership and all location/ASM validations.
  v_definition := pg_get_functiondef(
    'public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text,uuid,uuid)'::regprocedure
  );
  v_old := $old$if not found then raise exception 'Supply Chain role assignment is required in this Concern'; end if;$old$;
  v_new := $new$if not found and not public.is_founder_system_owner() then raise exception 'Supply Chain role assignment is required in this Concern'; end if;$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate tenant-bound Demand Submit assignment guard';
  end if;
  v_definition := replace(v_definition,v_old,v_new);

  v_old := $old$v_actor_role:=v_actor_assignment.role_key;$old$;
  v_new := $new$v_actor_role:=case when public.is_founder_system_owner() then 'system_owner' else v_actor_assignment.role_key end;$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate tenant-bound Demand Submit actor role';
  end if;
  v_definition := replace(v_definition,v_old,v_new);

  v_old := $old$if v_actor_role not in ('primary','distributor') then$old$;
  v_new := $new$if not public.is_founder_system_owner() and v_actor_role not in ('primary','distributor') then$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate tenant-bound Demand Submit role allow-list';
  end if;
  execute replace(v_definition,v_old,v_new);

  -- Demand-entry location lookup: Founder may list all active Distributor points
  -- inside the selected Company + Concern. Depot lookup remains tied to the selected
  -- Distributor's active default Depot. Non-Founder assignment scope is unchanged.
  v_definition := pg_get_functiondef(
    'public.supply_chain_list_demand_entry_locations(uuid,uuid,text,uuid)'::regprocedure
  );
  v_old := $old$if not found or v_assignment.role_key not in ('primary','distributor') then
    raise exception 'Only Primary or Distributor can access demand entry locations';
  end if;$old$;
  v_new := $new$if not public.is_founder_system_owner() and (not found or v_assignment.role_key not in ('primary','distributor')) then
    raise exception 'Only Primary or Distributor can access demand entry locations';
  end if;$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Demand Entry Location role guard';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := $old$(
      (v_assignment.role_key='distributor' and l.id=v_assignment.location_id)
      or (v_assignment.role_key='primary' and (
        v_assignment.org_unit_id is null
        or (l.org_unit_id is not null
          and public.org_unit_is_descendant(l.org_unit_id,v_assignment.org_unit_id))
      ))
    )$old$;
  v_new := $new$(
      public.is_founder_system_owner()
      or (v_assignment.role_key='distributor' and l.id=v_assignment.location_id)
      or (v_assignment.role_key='primary' and (
        v_assignment.org_unit_id is null
        or (l.org_unit_id is not null
          and public.org_unit_is_descendant(l.org_unit_id,v_assignment.org_unit_id))
      ))
    )$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Distributor list scope predicate';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;

  -- Initial ASM lookup: return only active ASM assignments in the same tenant.
  -- Founder may see all active ASM recipients in that Concern; other users retain
  -- their existing Distributor/Primary scope restriction.
  v_definition := pg_get_functiondef(
    'public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid)'::regprocedure
  );
  v_old := $old$if not found or v_assignment.role_key not in ('primary','distributor') then
    raise exception 'Only Primary or Distributor can select an initial ASM';
  end if;$old$;
  v_new := $new$if not public.is_founder_system_owner() and (not found or v_assignment.role_key not in ('primary','distributor')) then
    raise exception 'Only Primary or Distributor can select an initial ASM';
  end if;$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Initial ASM role guard';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := $old$(a.org_unit_id is null or (v_distributor.org_unit_id is not null
      and public.org_unit_is_descendant(v_distributor.org_unit_id,a.org_unit_id)))$old$;
  v_new := $new$(public.is_founder_system_owner() or a.org_unit_id is null or (v_distributor.org_unit_id is not null
      and public.org_unit_is_descendant(v_distributor.org_unit_id,a.org_unit_id)))$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Initial ASM tenant-scope predicate';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;

  -- A Founder can inspect valid workflow recipients for a demand in the active
  -- tenant even when the demand is assigned to another reviewer. Stage and role
  -- allow-list validation remains unchanged.
  v_definition := pg_get_functiondef(
    'public.supply_chain_list_demand_recipients(uuid,text)'::regprocedure
  );
  v_old := $old$if not found or v_d.assigned_user_id<>auth.uid() then
    raise exception 'Demand is not assigned to you';
  end if;$old$;
  v_new := $new$if not found or (v_d.assigned_user_id<>auth.uid() and not public.is_founder_system_owner()) then
    raise exception 'Demand is not assigned to you';
  end if;$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Demand Recipient ownership guard';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := $old$if v_actor_role<>v_d.assigned_role then
    raise exception 'Your active role does not match this demand stage';
  end if;$old$;
  v_new := $new$if v_actor_role<>v_d.assigned_role and not public.is_founder_system_owner() then
    raise exception 'Your active role does not match this demand stage';
  end if;$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Demand Recipient stage-role guard';
  end if;
  execute replace(v_definition,v_old,v_new);

  -- Demand edit/forward/rollback: bypass only the assigned-user/role gate for the
  -- verified Founder. Membership, workflow status, reasons, recipient validation,
  -- scope checks, atomic updates, and audit events are preserved.
  v_definition := pg_get_functiondef(
    'public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text)'::regprocedure
  );
  v_old := $old$if v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role then$old$;
  v_new := $new$if not public.is_founder_system_owner() and (v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role) then$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Demand Edit assignment guard';
  end if;
  execute replace(v_definition,v_old,v_new);

  v_definition := pg_get_functiondef(
    'public.supply_chain_demand_forward(uuid,uuid,text)'::regprocedure
  );
  v_old := $old$if v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role then$old$;
  v_new := $new$if not public.is_founder_system_owner() and (v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role) then$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Demand Forward assignment guard';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  -- If Founder forwards a demand while it is at the Finance stage, preserve the
  -- same finance verification marker and finance_verified audit event.
  v_old := $old$if v_actor_role='finance' then$old$;
  v_new := $new$if v_actor_role='finance' or (v_actor_role='system_owner' and v_d.current_stage_rank=4) then$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Finance verification write';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := $old$case when v_actor_role='finance' then 'finance_verified' else 'forwarded' end$old$;
  v_new := $new$case when v_actor_role='finance' or (v_actor_role='system_owner' and v_d.current_stage_rank=4) then 'finance_verified' else 'forwarded' end$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Finance verification audit event';
  end if;
  execute replace(v_definition,v_old,v_new);

  v_definition := pg_get_functiondef(
    'public.supply_chain_demand_rollback(uuid,uuid,text)'::regprocedure
  );
  v_old := $old$if v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role then$old$;
  v_new := $new$if not public.is_founder_system_owner() and (v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role) then$new$;
  if position(v_old in v_definition)=0 then
    raise exception 'Founder patch could not locate Demand Rollback assignment guard';
  end if;
  execute replace(v_definition,v_old,v_new);
end;
$$;

-- Proof upload: keep uploader ownership and active tenant membership mandatory.
-- Founder is allowed for a valid active Distributor in that tenant; all other users
-- must still satisfy their active Primary/Distributor assignment and scope.
create or replace function public.supply_chain_can_upload_demand_proof(
  p_company_id uuid,
  p_concern_id uuid,
  p_distributor_location_id uuid,
  p_file_owner uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and p_file_owner=auth.uid()
    and public.supply_chain_has_active_concern_membership(auth.uid(),p_company_id,p_concern_id)
    and exists (
      select 1
      from public.supply_chain_locations l
      where l.id=p_distributor_location_id
        and l.company_id=p_company_id
        and l.concern_id=p_concern_id
        and l.location_type='distributor'
        and l.is_active
        and (
          public.is_founder_system_owner()
          or exists (
            select 1
            from public.supply_chain_role_assignments a
            where a.user_id=auth.uid()
              and a.company_id=p_company_id
              and a.concern_id=p_concern_id
              and a.is_active
              and a.is_primary
              and (
                (a.role_key='distributor' and a.location_id=l.id)
                or (a.role_key='primary' and (
                  a.org_unit_id is null
                  or (l.org_unit_id is not null and public.org_unit_is_descendant(l.org_unit_id,a.org_unit_id))
                ))
              )
          )
        )
    );
$$;

revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated;

comment on function public.is_founder_system_owner() is
  'True only for the verified Founder Auth UUID with matching Founder mobile identity and active profile.';
