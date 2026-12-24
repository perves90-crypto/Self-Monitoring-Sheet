-- Phase 31C: tenant-bound Supply Chain demand workflow RPCs.
-- All demand mutations validate the exact demand company/concern membership.
-- Submission requires an explicit tenant pair; it is never inferred from a user's primary membership.
-- UI write paths remain disabled until a separately reviewed integration phase.

begin;

-- Do not leave the legacy tenant-unaware helper APIs callable by clients.
revoke all on function public.supply_chain_actor_role() from public, anon, authenticated;
revoke all on function public.supply_chain_has_role(uuid,text) from public, anon, authenticated;
revoke all on function public.supply_chain_has_role(uuid,text,uuid,uuid) from public, anon, authenticated;
revoke all on function public.supply_chain_has_active_concern_membership(uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.supply_chain_write_event(uuid,text,text,text,text,uuid,uuid,text,jsonb,jsonb) from public, anon, authenticated;

-- The actor-role helper is safe to expose: it can return only the caller's role in the
-- explicitly requested tenant and returns NULL without exact active membership.
revoke all on function public.supply_chain_actor_role(uuid,uuid) from public, anon;
grant execute on function public.supply_chain_actor_role(uuid,uuid) to authenticated, service_role;
grant execute on function public.supply_chain_has_active_concern_membership(uuid,uuid,uuid) to service_role;
grant execute on function public.supply_chain_has_role(uuid,text,uuid,uuid) to service_role;
grant execute on function public.supply_chain_write_event(uuid,text,text,text,text,uuid,uuid,text,jsonb,jsonb) to service_role;

-- New signature: the submitter must explicitly select the tenant context.
create or replace function public.supply_chain_demand_submit(
  p_distributor_location_id uuid,
  p_depot_location_id uuid,
  p_initial_asm_user_id uuid,
  p_bank_name text,
  p_bank_branch text,
  p_deposit_date date,
  p_deposit_amount numeric,
  p_deposit_reference text,
  p_deposit_proof_path text,
  p_remarks text,
  p_lines jsonb,
  p_idempotency_key text,
  p_company_id uuid,
  p_concern_id uuid
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_role text;
  v_actor_assignment public.supply_chain_role_assignments%rowtype;
  v_distributor public.supply_chain_locations%rowtype;
  v_depot public.supply_chain_locations%rowtype;
  v_asm public.supply_chain_role_assignments%rowtype;
  v_demand_id uuid;
  v_demand_number text;
  v_item jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_company_id is null or p_concern_id is null then
    raise exception 'Company and Concern are required';
  end if;
  if not public.supply_chain_has_active_concern_membership(auth.uid(),p_company_id,p_concern_id) then
    raise exception 'Active membership in the selected Company and Concern is required';
  end if;

  select * into v_actor_assignment
  from public.supply_chain_role_assignments a
  where a.user_id=auth.uid() and a.company_id=p_company_id and a.concern_id=p_concern_id
    and a.is_active and a.is_primary
  for share;
  if not found then raise exception 'Supply Chain role assignment is required in this Concern'; end if;
  v_actor_role:=v_actor_assignment.role_key;
  if v_actor_role not in ('primary','distributor') then
    raise exception 'Only Primary or Distributor can submit a demand';
  end if;

  select * into v_distributor
  from public.supply_chain_locations l
  where l.id=p_distributor_location_id and l.location_type='distributor'
    and l.company_id=p_company_id and l.concern_id=p_concern_id and l.is_active;
  if not found then raise exception 'Select a valid active Distributor in this Concern'; end if;

  select * into v_depot
  from public.supply_chain_locations l
  where l.id=p_depot_location_id and l.location_type='depot'
    and l.company_id=p_company_id and l.concern_id=p_concern_id and l.is_active;
  if not found then raise exception 'Select a valid active Depot in this Concern'; end if;

  if v_actor_role='distributor' and v_actor_assignment.location_id<>p_distributor_location_id then
    raise exception 'Distributor account can submit demand only for its assigned Distributor Point';
  end if;
  if v_actor_role='primary' and v_actor_assignment.org_unit_id is not null
    and (v_distributor.org_unit_id is null
      or not public.org_unit_is_descendant(v_distributor.org_unit_id,v_actor_assignment.org_unit_id)) then
    raise exception 'Selected Distributor is outside your assigned Primary scope';
  end if;

  select * into v_asm
  from public.supply_chain_role_assignments a
  where a.user_id=p_initial_asm_user_id and a.role_key='asm'
    and a.company_id=p_company_id and a.concern_id=p_concern_id
    and a.is_active and a.is_primary
    and public.supply_chain_has_active_concern_membership(a.user_id,p_company_id,p_concern_id)
    and (a.org_unit_id is null or (v_distributor.org_unit_id is not null
      and public.org_unit_is_descendant(v_distributor.org_unit_id,a.org_unit_id)))
  order by a.created_at desc limit 1;
  if not found then raise exception 'A valid same-Concern assigned ASM is required'; end if;

  if nullif(btrim(coalesce(p_idempotency_key,'')),'') is null then
    raise exception 'Submission key is required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_idempotency_key,0));
  select d.id into v_demand_id
  from public.supply_chain_demands d
  where d.submitted_by=auth.uid() and d.idempotency_key=p_idempotency_key;
  if v_demand_id is not null then
    if not exists(select 1 from public.supply_chain_demands d where d.id=v_demand_id
      and d.company_id=p_company_id and d.concern_id=p_concern_id) then
      raise exception 'Idempotency key was already used in a different Concern';
    end if;
    return v_demand_id;
  end if;

  if nullif(btrim(coalesce(p_bank_name,'')),'') is null
    or nullif(btrim(coalesce(p_bank_branch,'')),'') is null
    or nullif(btrim(coalesce(p_deposit_reference,'')),'') is null
    or p_deposit_date is null or coalesce(p_deposit_amount,0)<=0 then
    raise exception 'Complete all required bank deposit details';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 then
    raise exception 'At least one SKU line is required';
  end if;

  v_demand_number:='DM-'||to_char(now() at time zone 'Asia/Dhaka','YYMM')||'-'
    ||lpad(nextval('public.supply_chain_demand_number_seq')::text,7,'0');
  insert into public.supply_chain_demands(
    company_id,concern_id,demand_number,idempotency_key,distributor_location_id,depot_location_id,
    submitted_by,submitted_as_role,assigned_role,assigned_user_id,workflow_status,current_stage_rank,
    bank_name,bank_branch,deposit_date,deposit_amount,deposit_reference,deposit_proof_path,remarks
  ) values (
    p_company_id,p_concern_id,v_demand_number,p_idempotency_key,p_distributor_location_id,p_depot_location_id,
    auth.uid(),v_actor_role,'asm',p_initial_asm_user_id,'pending_asm',1,
    btrim(p_bank_name),btrim(p_bank_branch),p_deposit_date,p_deposit_amount,btrim(p_deposit_reference),
    nullif(btrim(coalesce(p_deposit_proof_path,'')),''),coalesce(p_remarks,'')
  ) returning id into v_demand_id;

  for v_item in select value from jsonb_array_elements(p_lines) loop
    if not exists(select 1 from public.sku_items s
      where s.id=(v_item->>'sku_id')::uuid and s.is_active) then
      raise exception 'Invalid or inactive SKU';
    end if;
    insert into public.supply_chain_demand_lines(demand_id,sku_id,requested_cartons,line_remarks)
    values(v_demand_id,(v_item->>'sku_id')::uuid,(v_item->>'requested_cartons')::numeric,
      coalesce(v_item->>'line_remarks',''));
  end loop;

  perform public.supply_chain_write_event(v_demand_id,'submitted',v_actor_role,null,'pending_asm',
    null,p_initial_asm_user_id,'Demand submitted',null,
    jsonb_build_object('demand_number',v_demand_number,'line_count',jsonb_array_length(p_lines)));
  return v_demand_id;
end;
$$;

-- Existing signature retained. Tenant context is read from the locked demand row.
create or replace function public.supply_chain_demand_edit(
  p_demand_id uuid,p_bank_name text,p_bank_branch text,p_deposit_date date,
  p_deposit_amount numeric,p_deposit_reference text,p_deposit_proof_path text,
  p_remarks text,p_lines jsonb,p_reason text
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_d public.supply_chain_demands%rowtype;
  v_actor_role text;
  v_before jsonb;
  v_item jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'Edit reason is required'; end if;
  select * into v_d from public.supply_chain_demands where id=p_demand_id for update;
  if not found then raise exception 'Demand not found'; end if;
  if not public.supply_chain_has_active_concern_membership(auth.uid(),v_d.company_id,v_d.concern_id) then
    raise exception 'Active membership in the demand Concern is required';
  end if;
  v_actor_role:=public.supply_chain_actor_role(v_d.company_id,v_d.concern_id);
  if v_d.workflow_status in ('delivery_pending','cancelled') then
    raise exception 'Demand editing is closed after approval handoff';
  end if;
  if v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role then
    raise exception 'Only the currently assigned reviewer in this Concern can edit this demand';
  end if;
  if nullif(btrim(coalesce(p_bank_name,'')),'') is null
    or nullif(btrim(coalesce(p_bank_branch,'')),'') is null
    or nullif(btrim(coalesce(p_deposit_reference,'')),'') is null
    or p_deposit_date is null or coalesce(p_deposit_amount,0)<=0 then
    raise exception 'Complete all required bank deposit details';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 then
    raise exception 'At least one SKU line is required';
  end if;

  select jsonb_build_object(
    'bank_name',v_d.bank_name,'bank_branch',v_d.bank_branch,'deposit_date',v_d.deposit_date,
    'deposit_amount',v_d.deposit_amount,'deposit_reference',v_d.deposit_reference,
    'deposit_proof_path',v_d.deposit_proof_path,'remarks',v_d.remarks,
    'lines',(select coalesce(jsonb_agg(jsonb_build_object('sku_id',l.sku_id,
      'requested_cartons',l.requested_cartons,'line_remarks',l.line_remarks)),'[]'::jsonb)
      from public.supply_chain_demand_lines l where l.demand_id=v_d.id)
  ) into v_before;

  update public.supply_chain_demands set bank_name=btrim(p_bank_name),
    bank_branch=btrim(p_bank_branch),deposit_date=p_deposit_date,deposit_amount=p_deposit_amount,
    deposit_reference=btrim(p_deposit_reference),
    deposit_proof_path=nullif(btrim(coalesce(p_deposit_proof_path,'')),''),
    remarks=coalesce(p_remarks,''),finance_verified_by=null,finance_verified_at=null,updated_at=now()
  where id=p_demand_id;

  delete from public.supply_chain_demand_lines where demand_id=p_demand_id;
  for v_item in select value from jsonb_array_elements(p_lines) loop
    if not exists(select 1 from public.sku_items s
      where s.id=(v_item->>'sku_id')::uuid and s.is_active) then
      raise exception 'Invalid or inactive SKU';
    end if;
    insert into public.supply_chain_demand_lines(demand_id,sku_id,requested_cartons,line_remarks)
    values(p_demand_id,(v_item->>'sku_id')::uuid,(v_item->>'requested_cartons')::numeric,
      coalesce(v_item->>'line_remarks',''));
  end loop;

  perform public.supply_chain_write_event(p_demand_id,'edited',v_actor_role,v_d.workflow_status,
    v_d.workflow_status,auth.uid(),auth.uid(),p_reason,v_before,
    jsonb_build_object('bank_name',p_bank_name,'bank_branch',p_bank_branch,
      'deposit_date',p_deposit_date,'deposit_amount',p_deposit_amount,
      'deposit_reference',p_deposit_reference,'line_count',jsonb_array_length(p_lines),
      'finance_reverification_required',true));
end;
$$;

create or replace function public.supply_chain_demand_forward(
  p_demand_id uuid,p_next_assignee_user_id uuid,p_reason text default ''
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_d public.supply_chain_demands%rowtype;
  v_actor_role text;
  v_next_role text;
  v_next_status text;
  v_next_rank smallint;
  v_recipient public.supply_chain_role_assignments%rowtype;
  v_distributor_org uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_d from public.supply_chain_demands where id=p_demand_id for update;
  if not found then raise exception 'Demand not found'; end if;
  if not public.supply_chain_has_active_concern_membership(auth.uid(),v_d.company_id,v_d.concern_id) then
    raise exception 'Active membership in the demand Concern is required';
  end if;
  v_actor_role:=public.supply_chain_actor_role(v_d.company_id,v_d.concern_id);
  if v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role then
    raise exception 'This demand is not assigned to you in this Concern';
  end if;
  if v_d.workflow_status in ('delivery_pending','cancelled') then
    raise exception 'This demand is already closed for approval';
  end if;
  if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'Forward note is required'; end if;

  v_next_role:=case v_d.current_stage_rank
    when 1 then 'rsm' when 2 then 'admin_department' when 3 then 'order_management'
    when 4 then 'finance' when 5 then 'distribution_manager' when 6 then 'depot' else null end;
  v_next_status:=case v_d.current_stage_rank
    when 1 then 'pending_rsm' when 2 then 'pending_admin' when 3 then 'pending_order_management'
    when 4 then 'pending_finance' when 5 then 'pending_distribution_manager'
    when 6 then 'delivery_pending' else null end;
  v_next_rank:=v_d.current_stage_rank+1;
  if v_next_role is null then raise exception 'No further approval stage is available'; end if;

  select * into v_recipient from public.supply_chain_role_assignments a
  where a.user_id=p_next_assignee_user_id and a.role_key=v_next_role
    and a.company_id=v_d.company_id and a.concern_id=v_d.concern_id
    and a.is_active and a.is_primary
    and public.supply_chain_has_active_concern_membership(a.user_id,v_d.company_id,v_d.concern_id)
  order by a.created_at desc limit 1;
  if not found then raise exception 'Selected recipient lacks the required active role in this Concern'; end if;

  select l.org_unit_id into v_distributor_org
  from public.supply_chain_locations l
  where l.id=v_d.distributor_location_id and l.company_id=v_d.company_id
    and l.concern_id=v_d.concern_id and l.location_type='distributor' and l.is_active;
  if not found then raise exception 'Demand Distributor is not valid in its Concern'; end if;

  if v_next_role<>'depot' and v_recipient.org_unit_id is not null
    and (v_distributor_org is null
      or not public.org_unit_is_descendant(v_distributor_org,v_recipient.org_unit_id)) then
    raise exception 'Selected next-stage user is outside this Distributor scope';
  end if;
  if v_next_role='depot' then
    if v_d.depot_location_id is null then raise exception 'Demand must have an assigned Depot before final approval'; end if;
    if v_recipient.location_id<>v_d.depot_location_id
      or not exists(select 1 from public.supply_chain_locations l
        where l.id=v_d.depot_location_id and l.location_type='depot' and l.is_active
          and l.company_id=v_d.company_id and l.concern_id=v_d.concern_id) then
      raise exception 'Selected Depot user is not assigned to this demand Depot and Concern';
    end if;
  end if;

  if v_actor_role='finance' then
    update public.supply_chain_demands set finance_verified_by=auth.uid(),finance_verified_at=now()
    where id=p_demand_id;
  end if;
  update public.supply_chain_demands set assigned_role=v_next_role,assigned_user_id=p_next_assignee_user_id,
    workflow_status=v_next_status,current_stage_rank=v_next_rank,updated_at=now()
  where id=p_demand_id;
  perform public.supply_chain_write_event(p_demand_id,
    case when v_actor_role='finance' then 'finance_verified' else 'forwarded' end,
    v_actor_role,v_d.workflow_status,v_next_status,auth.uid(),p_next_assignee_user_id,p_reason,
    jsonb_build_object('assigned_role',v_d.assigned_role,'assigned_user_id',v_d.assigned_user_id),
    jsonb_build_object('assigned_role',v_next_role,'assigned_user_id',p_next_assignee_user_id));
end;
$$;

create or replace function public.supply_chain_demand_rollback(
  p_demand_id uuid,p_recipient_user_id uuid,p_reason text
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_d public.supply_chain_demands%rowtype;
  v_actor_role text;
  v_recipient_role text;
  v_recipient_rank integer;
  v_recipient public.supply_chain_role_assignments%rowtype;
  v_distributor_org uuid;
  v_status text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'Rollback reason is required'; end if;
  select * into v_d from public.supply_chain_demands where id=p_demand_id for update;
  if not found then raise exception 'Demand not found'; end if;
  if not public.supply_chain_has_active_concern_membership(auth.uid(),v_d.company_id,v_d.concern_id) then
    raise exception 'Active membership in the demand Concern is required';
  end if;
  v_actor_role:=public.supply_chain_actor_role(v_d.company_id,v_d.concern_id);
  if v_d.assigned_user_id<>auth.uid() or v_d.assigned_role<>v_actor_role then
    raise exception 'This demand is not assigned to you in this Concern';
  end if;
  if v_d.workflow_status in ('delivery_pending','cancelled') then
    raise exception 'Rollback is closed after final approval handoff';
  end if;

  select * into v_recipient from public.supply_chain_role_assignments a
  where a.user_id=p_recipient_user_id and a.company_id=v_d.company_id
    and a.concern_id=v_d.concern_id and a.is_active and a.is_primary
    and a.role_key in ('asm','rsm','admin_department','order_management','finance','distribution_manager')
    and public.supply_chain_has_active_concern_membership(a.user_id,v_d.company_id,v_d.concern_id)
  order by a.created_at desc limit 1;
  if not found then raise exception 'Rollback recipient must have an active earlier-stage role in this Concern'; end if;
  v_recipient_role:=v_recipient.role_key;
  v_recipient_rank:=case v_recipient_role when 'asm' then 1 when 'rsm' then 2
    when 'admin_department' then 3 when 'order_management' then 4
    when 'finance' then 5 when 'distribution_manager' then 6 else 0 end;
  if v_recipient_rank<1 or v_recipient_rank>=v_d.current_stage_rank then
    raise exception 'Rollback recipient must be an earlier approval role, not below ASM and never Distributor/DB';
  end if;

  select l.org_unit_id into v_distributor_org
  from public.supply_chain_locations l
  where l.id=v_d.distributor_location_id and l.company_id=v_d.company_id
    and l.concern_id=v_d.concern_id and l.location_type='distributor' and l.is_active;
  if not found then raise exception 'Demand Distributor is not valid in its Concern'; end if;
  if v_recipient.org_unit_id is not null
    and (v_distributor_org is null
      or not public.org_unit_is_descendant(v_distributor_org,v_recipient.org_unit_id)) then
    raise exception 'Rollback recipient is outside this Distributor scope';
  end if;

  v_status:=case v_recipient_rank when 1 then 'pending_asm' when 2 then 'pending_rsm'
    when 3 then 'pending_admin' when 4 then 'pending_order_management'
    when 5 then 'pending_finance' else 'pending_distribution_manager' end;
  update public.supply_chain_demands set assigned_role=v_recipient_role,
    assigned_user_id=p_recipient_user_id,workflow_status=v_status,current_stage_rank=v_recipient_rank,
    finance_verified_by=null,finance_verified_at=null,updated_at=now()
  where id=p_demand_id;
  perform public.supply_chain_write_event(p_demand_id,'rolled_back',v_actor_role,
    v_d.workflow_status,v_status,auth.uid(),p_recipient_user_id,p_reason,
    jsonb_build_object('assigned_role',v_d.assigned_role,'assigned_user_id',v_d.assigned_user_id),
    jsonb_build_object('assigned_role',v_recipient_role,'assigned_user_id',p_recipient_user_id));
end;
$$;

create or replace function public.supply_chain_list_demand_recipients(
  p_demand_id uuid,p_target_role text
) returns table(user_id uuid,display_name text,employee_code text,role_key text)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_d public.supply_chain_demands%rowtype;
  v_actor_role text;
  v_allowed boolean;
  v_distributor_org uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_d from public.supply_chain_demands where id=p_demand_id;
  if not found or v_d.assigned_user_id<>auth.uid() then
    raise exception 'Demand is not assigned to you';
  end if;
  if v_d.workflow_status in ('delivery_pending','cancelled') then
    raise exception 'Recipient lookup is closed after final approval handoff';
  end if;
  if not public.supply_chain_has_active_concern_membership(auth.uid(),v_d.company_id,v_d.concern_id) then
    raise exception 'Active membership in the demand Concern is required';
  end if;
  v_actor_role:=public.supply_chain_actor_role(v_d.company_id,v_d.concern_id);
  if v_actor_role<>v_d.assigned_role then
    raise exception 'Your active role does not match this demand stage';
  end if;
  v_allowed:=case
    when p_target_role=case v_d.current_stage_rank
      when 1 then 'rsm' when 2 then 'admin_department' when 3 then 'order_management'
      when 4 then 'finance' when 5 then 'distribution_manager' when 6 then 'depot' else '' end
      then true
    when v_d.current_stage_rank>1 and p_target_role in (
      case when v_d.current_stage_rank>1 then 'asm' else '' end,
      case when v_d.current_stage_rank>2 then 'rsm' else '' end,
      case when v_d.current_stage_rank>3 then 'admin_department' else '' end,
      case when v_d.current_stage_rank>4 then 'order_management' else '' end,
      case when v_d.current_stage_rank>5 then 'finance' else '' end,
      case when v_d.current_stage_rank>6 then 'distribution_manager' else '' end
    ) then true else false end;
  if not v_allowed then raise exception 'Recipient role is not valid for this workflow stage'; end if;

  select l.org_unit_id into v_distributor_org from public.supply_chain_locations l
  where l.id=v_d.distributor_location_id and l.company_id=v_d.company_id
    and l.concern_id=v_d.concern_id and l.location_type='distributor' and l.is_active;
  if not found then raise exception 'Demand Distributor is not valid in its Concern'; end if;

  return query
  select a.user_id,coalesce(p.display_name,'Employee'),p.employee_code,a.role_key
  from public.supply_chain_role_assignments a
  join public.user_concern_memberships m
    on m.user_id=a.user_id and m.company_id=v_d.company_id
    and m.concern_id=v_d.concern_id and m.is_active
  join public.companies c on c.id=m.company_id and c.is_active
  join public.concerns n on n.id=m.concern_id and n.company_id=m.company_id and n.is_active
  left join public.user_profiles p on p.user_id=a.user_id
  where a.company_id=v_d.company_id and a.concern_id=v_d.concern_id
    and a.role_key=p_target_role and a.is_active and a.is_primary
    and (
      (p_target_role='depot' and a.location_id=v_d.depot_location_id
        and exists(select 1 from public.supply_chain_locations l
          where l.id=v_d.depot_location_id and l.location_type='depot'
            and l.company_id=v_d.company_id and l.concern_id=v_d.concern_id and l.is_active))
      or (p_target_role<>'depot' and (a.org_unit_id is null
        or (v_distributor_org is not null
          and public.org_unit_is_descendant(v_distributor_org,a.org_unit_id))))
    )
  order by p.display_name;
end;
$$;

-- New tenant-explicit submit signature only. Legacy 12-argument submit stays disabled.
revoke all on function public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text)
  from public, anon, authenticated;
revoke all on function public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text,uuid,uuid)
  from public, anon;
grant execute on function public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text,uuid,uuid)
  to authenticated, service_role;

-- Re-enable only the now tenant-aware demand mutation and recipient RPCs.
revoke all on function public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text)
  from public, anon;
revoke all on function public.supply_chain_demand_forward(uuid,uuid,text)
  from public, anon;
revoke all on function public.supply_chain_demand_rollback(uuid,uuid,text)
  from public, anon;
revoke all on function public.supply_chain_list_demand_recipients(uuid,text)
  from public, anon;
grant execute on function public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text)
  to authenticated, service_role;
grant execute on function public.supply_chain_demand_forward(uuid,uuid,text)
  to authenticated, service_role;
grant execute on function public.supply_chain_demand_rollback(uuid,uuid,text)
  to authenticated, service_role;
grant execute on function public.supply_chain_list_demand_recipients(uuid,text)
  to authenticated, service_role;

commit;
