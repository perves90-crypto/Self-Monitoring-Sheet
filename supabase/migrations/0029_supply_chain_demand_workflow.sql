-- Supply Chain Demand workflow: role-scoped demand approval, editing and rollback.
-- This migration is additive. It does not alter existing sales reporting or stock snapshots.
-- Apply only after review, staging validation and an approved database backup.

create sequence if not exists public.supply_chain_demand_number_seq;

create table if not exists public.supply_chain_locations (
  id uuid primary key default gen_random_uuid(),
  location_type text not null check (location_type in ('distributor','depot','factory')),
  location_code text not null,
  location_name text not null,
  org_unit_id uuid references public.org_units(id) on delete restrict,
  parent_location_id uuid references public.supply_chain_locations(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(location_type, location_code),
  check (parent_location_id is null or parent_location_id <> id)
);

create index if not exists supply_chain_locations_type_active_idx
  on public.supply_chain_locations(location_type, is_active);

create table if not exists public.supply_chain_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role_key text not null check (role_key in (
    'primary','distributor','asm','rsm','admin_department',
    'order_management','finance','distribution_manager','depot'
  )),
  org_unit_id uuid references public.org_units(id) on delete restrict,
  location_id uuid references public.supply_chain_locations(id) on delete restrict,
  is_primary boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (role_key = 'distributor' and location_id is not null and org_unit_id is null)
    or (role_key = 'depot' and location_id is not null)
    or (role_key not in ('distributor','depot') and location_id is null)
  )
);

create index if not exists supply_chain_role_user_active_idx
  on public.supply_chain_role_assignments(user_id, is_active, is_primary);
create index if not exists supply_chain_role_scope_idx
  on public.supply_chain_role_assignments(role_key, org_unit_id, is_active);

create unique index if not exists supply_chain_role_one_primary_idx
  on public.supply_chain_role_assignments(user_id)
  where is_active and is_primary;

create table if not exists public.supply_chain_demands (
  id uuid primary key default gen_random_uuid(),
  demand_number text not null unique,
  idempotency_key text not null,
  distributor_location_id uuid not null references public.supply_chain_locations(id) on delete restrict,
  depot_location_id uuid references public.supply_chain_locations(id) on delete restrict,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  submitted_as_role text not null check (submitted_as_role in ('primary','distributor')),
  assigned_role text not null check (assigned_role in (
    'asm','rsm','admin_department','order_management','finance',
    'distribution_manager','depot'
  )),
  assigned_user_id uuid not null references auth.users(id) on delete restrict,
  workflow_status text not null default 'pending_asm' check (workflow_status in (
    'pending_asm','pending_rsm','pending_admin','pending_order_management',
    'pending_finance','pending_distribution_manager','delivery_pending',
    'cancelled'
  )),
  current_stage_rank smallint not null default 1 check (current_stage_rank between 1 and 7),
  bank_name text not null,
  bank_branch text not null,
  deposit_date date not null,
  deposit_amount numeric(18,2) not null check (deposit_amount > 0),
  deposit_reference text not null,
  deposit_proof_path text,
  remarks text not null default '',
  finance_verified_by uuid references auth.users(id) on delete restrict,
  finance_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(submitted_by, idempotency_key),
  check ((workflow_status = 'delivery_pending' and current_stage_rank = 7)
      or workflow_status <> 'delivery_pending')
);

create index if not exists supply_chain_demands_assignee_idx
  on public.supply_chain_demands(assigned_user_id, workflow_status, created_at desc);
create index if not exists supply_chain_demands_distributor_idx
  on public.supply_chain_demands(distributor_location_id, created_at desc);
create index if not exists supply_chain_demands_status_idx
  on public.supply_chain_demands(workflow_status, created_at desc);

create table if not exists public.supply_chain_demand_lines (
  id uuid primary key default gen_random_uuid(),
  demand_id uuid not null references public.supply_chain_demands(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  requested_cartons numeric(18,3) not null check (requested_cartons > 0),
  line_remarks text not null default '',
  created_at timestamptz not null default now(),
  unique(demand_id, sku_id)
);

create index if not exists supply_chain_demand_lines_demand_idx
  on public.supply_chain_demand_lines(demand_id);

create table if not exists public.supply_chain_demand_events (
  id uuid primary key default gen_random_uuid(),
  demand_id uuid not null references public.supply_chain_demands(id) on delete restrict,
  action text not null check (action in (
    'submitted','edited','forwarded','rolled_back','finance_verified',
    'approved_for_delivery','cancelled'
  )),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null,
  from_status text,
  to_status text not null,
  from_assignee uuid references auth.users(id) on delete restrict,
  to_assignee uuid references auth.users(id) on delete restrict,
  reason text not null default '',
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists supply_chain_demand_events_history_idx
  on public.supply_chain_demand_events(demand_id, created_at desc);

create or replace function public.supply_chain_actor_role()
returns text
language sql stable security definer set search_path=public as $$
  select a.role_key
  from public.supply_chain_role_assignments a
  where a.user_id=auth.uid() and a.is_active and a.is_primary
  order by a.created_at desc
  limit 1;
$$;

create or replace function public.supply_chain_has_role(p_user_id uuid,p_role text)
returns boolean
language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.supply_chain_role_assignments a
    where a.user_id=p_user_id and a.role_key=p_role and a.is_active and a.is_primary
  );
$$;

create or replace function public.supply_chain_can_view_demand(p_demand_id uuid)
returns boolean
language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.supply_chain_demands d
    where d.id=p_demand_id
      and (
        d.submitted_by=auth.uid()
        or d.assigned_user_id=auth.uid()
        or exists (
          select 1 from public.supply_chain_role_assignments a
          where a.user_id=auth.uid() and a.is_active
            and a.role_key in ('asm','rsm','admin_department','order_management','finance','distribution_manager')
            and (
              a.org_unit_id is null
              or (
                select l.org_unit_id from public.supply_chain_locations l
                where l.id=d.distributor_location_id
              ) is not null and public.org_unit_is_descendant(
                (select l.org_unit_id from public.supply_chain_locations l where l.id=d.distributor_location_id),
                a.org_unit_id
              )
            )
        )
      )
  );
$$;

create or replace function public.supply_chain_write_event(
  p_demand_id uuid,p_action text,p_actor_role text,p_from_status text,p_to_status text,
  p_from_assignee uuid,p_to_assignee uuid,p_reason text,p_before jsonb,p_after jsonb
) returns void
language plpgsql security definer set search_path=public as $$
begin
  insert into public.supply_chain_demand_events(
    demand_id,action,actor_user_id,actor_role,from_status,to_status,
    from_assignee,to_assignee,reason,before_data,after_data
  ) values (
    p_demand_id,p_action,auth.uid(),p_actor_role,p_from_status,p_to_status,
    p_from_assignee,p_to_assignee,coalesce(p_reason,''),p_before,p_after
  );
  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(auth.uid(),'supply_chain_demands',p_demand_id::text,p_action,p_before,
    jsonb_build_object('reason',coalesce(p_reason,''),'after',p_after));
end;
$$;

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
  p_idempotency_key text
) returns uuid
language plpgsql security definer set search_path=public as $$
declare
  actor_role text;
  actor_assignment public.supply_chain_role_assignments%rowtype;
  distributor_row public.supply_chain_locations%rowtype;
  depot_row public.supply_chain_locations%rowtype;
  asm_assignment public.supply_chain_role_assignments%rowtype;
  demand_id uuid;
  demand_no text;
  item jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into actor_assignment from public.supply_chain_role_assignments
    where user_id=auth.uid() and is_active and is_primary for share;
  if not found then raise exception 'Supply Chain role assignment is required'; end if;
  actor_role:=actor_assignment.role_key;
  if actor_role not in ('primary','distributor') then raise exception 'Only Primary or Distributor can submit a demand'; end if;
  select * into distributor_row from public.supply_chain_locations
    where id=p_distributor_location_id and location_type='distributor' and is_active;
  if not found then raise exception 'Select a valid active Distributor'; end if;
  select * into depot_row from public.supply_chain_locations
    where id=p_depot_location_id and location_type='depot' and is_active;
  if not found then raise exception 'Select a valid active Distribution Depot'; end if;
  if actor_role='distributor' and actor_assignment.location_id<>p_distributor_location_id then
    raise exception 'Distributor account can submit demand only for its assigned Distributor Point';
  end if;
  if actor_role='primary' and actor_assignment.org_unit_id is not null
    and (distributor_row.org_unit_id is null or not public.org_unit_is_descendant(distributor_row.org_unit_id,actor_assignment.org_unit_id)) then
    raise exception 'Selected Distributor is outside your assigned Primary scope';
  end if;
  select * into asm_assignment from public.supply_chain_role_assignments
    where user_id=p_initial_asm_user_id and role_key='asm' and is_active
      and (org_unit_id is null or (distributor_row.org_unit_id is not null
        and public.org_unit_is_descendant(distributor_row.org_unit_id,org_unit_id)))
    order by is_primary desc,created_at desc limit 1;
  if not found then raise exception 'A valid assigned ASM is required'; end if;
  if nullif(btrim(coalesce(p_idempotency_key,'')),'') is null then raise exception 'Submission key is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_idempotency_key,0));
  if nullif(btrim(coalesce(p_bank_name,'')),'') is null
    or nullif(btrim(coalesce(p_bank_branch,'')),'') is null
    or nullif(btrim(coalesce(p_deposit_reference,'')),'') is null
    or p_deposit_date is null or coalesce(p_deposit_amount,0)<=0 then
    raise exception 'Complete all required bank deposit details';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 then
    raise exception 'At least one SKU line is required';
  end if;
  select id into demand_id from public.supply_chain_demands
    where submitted_by=auth.uid() and idempotency_key=p_idempotency_key;
  if demand_id is not null then return demand_id; end if;
  demand_no:='DM-'||to_char(now() at time zone 'Asia/Dhaka','YYMM')||'-'||lpad(nextval('public.supply_chain_demand_number_seq')::text,7,'0');
  insert into public.supply_chain_demands(
    demand_number,idempotency_key,distributor_location_id,depot_location_id,submitted_by,submitted_as_role,
    assigned_role,assigned_user_id,workflow_status,current_stage_rank,
    bank_name,bank_branch,deposit_date,deposit_amount,deposit_reference,deposit_proof_path,remarks
  ) values (
    demand_no,p_idempotency_key,p_distributor_location_id,p_depot_location_id,auth.uid(),actor_role,
    'asm',p_initial_asm_user_id,'pending_asm',1,
    btrim(p_bank_name),btrim(p_bank_branch),p_deposit_date,p_deposit_amount,
    btrim(p_deposit_reference),nullif(btrim(coalesce(p_deposit_proof_path,'')),''),coalesce(p_remarks,'')
  ) returning id into demand_id;
  for item in select value from jsonb_array_elements(p_lines) loop
    if not exists(select 1 from public.sku_items s where s.id=(item->>'sku_id')::uuid and s.is_active) then
      raise exception 'Invalid or inactive SKU';
    end if;
    insert into public.supply_chain_demand_lines(demand_id,sku_id,requested_cartons,line_remarks)
    values(demand_id,(item->>'sku_id')::uuid,(item->>'requested_cartons')::numeric,coalesce(item->>'line_remarks',''));
  end loop;
  perform public.supply_chain_write_event(demand_id,'submitted',actor_role,null,'pending_asm',null,
    p_initial_asm_user_id,'Demand submitted',null,jsonb_build_object('demand_number',demand_no,'line_count',jsonb_array_length(p_lines)));
  return demand_id;
end;
$$;

create or replace function public.supply_chain_demand_edit(
  p_demand_id uuid,p_bank_name text,p_bank_branch text,p_deposit_date date,
  p_deposit_amount numeric,p_deposit_reference text,p_deposit_proof_path text,
  p_remarks text,p_lines jsonb,p_reason text
) returns void
language plpgsql security definer set search_path=public as $$
declare d public.supply_chain_demands%rowtype; actor_role text; before_data jsonb; item jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'Edit reason is required'; end if;
  select * into d from public.supply_chain_demands where id=p_demand_id for update;
  if not found then raise exception 'Demand not found'; end if;
  actor_role:=public.supply_chain_actor_role();
  if d.workflow_status in ('delivery_pending','cancelled') then raise exception 'Demand editing is closed after approval handoff'; end if;
  if d.assigned_user_id<>auth.uid() or d.assigned_role<>actor_role then
    raise exception 'Only the currently assigned reviewer can edit this demand';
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
    'bank_name',d.bank_name,'bank_branch',d.bank_branch,'deposit_date',d.deposit_date,
    'deposit_amount',d.deposit_amount,'deposit_reference',d.deposit_reference,
    'deposit_proof_path',d.deposit_proof_path,'remarks',d.remarks,
    'lines',(select coalesce(jsonb_agg(jsonb_build_object('sku_id',l.sku_id,'requested_cartons',l.requested_cartons,'line_remarks',l.line_remarks)),'[]'::jsonb)
      from public.supply_chain_demand_lines l where l.demand_id=d.id)
  ) into before_data;
  update public.supply_chain_demands set
    bank_name=btrim(p_bank_name),bank_branch=btrim(p_bank_branch),deposit_date=p_deposit_date,
    deposit_amount=p_deposit_amount,deposit_reference=btrim(p_deposit_reference),
    deposit_proof_path=nullif(btrim(coalesce(p_deposit_proof_path,'')),''),remarks=coalesce(p_remarks,''),
    finance_verified_by=null,finance_verified_at=null,updated_at=now()
  where id=p_demand_id;
  delete from public.supply_chain_demand_lines where demand_id=p_demand_id;
  for item in select value from jsonb_array_elements(p_lines) loop
    if not exists(select 1 from public.sku_items s where s.id=(item->>'sku_id')::uuid and s.is_active) then raise exception 'Invalid or inactive SKU'; end if;
    insert into public.supply_chain_demand_lines(demand_id,sku_id,requested_cartons,line_remarks)
    values(p_demand_id,(item->>'sku_id')::uuid,(item->>'requested_cartons')::numeric,coalesce(item->>'line_remarks',''));
  end loop;
  perform public.supply_chain_write_event(p_demand_id,'edited',actor_role,d.workflow_status,d.workflow_status,
    auth.uid(),auth.uid(),p_reason,before_data,jsonb_build_object('bank_name',p_bank_name,'bank_branch',p_bank_branch,
    'deposit_date',p_deposit_date,'deposit_amount',p_deposit_amount,'deposit_reference',p_deposit_reference,
    'line_count',jsonb_array_length(p_lines),'finance_reverification_required',true));
end;
$$;

create or replace function public.supply_chain_demand_forward(
  p_demand_id uuid,p_next_assignee_user_id uuid,p_reason text default ''
) returns void
language plpgsql security definer set search_path=public as $$
declare d public.supply_chain_demands%rowtype; actor_role text; next_role text; next_status text; next_rank smallint;
begin
  select * into d from public.supply_chain_demands where id=p_demand_id for update;
  if not found then raise exception 'Demand not found'; end if;
  actor_role:=public.supply_chain_actor_role();
  if d.assigned_user_id<>auth.uid() or d.assigned_role<>actor_role then raise exception 'This demand is not assigned to you'; end if;
  if d.workflow_status in ('delivery_pending','cancelled') then raise exception 'This demand is already closed for approval'; end if;
  if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'Forward note is required'; end if;
  next_role:=case d.current_stage_rank
    when 1 then 'rsm' when 2 then 'admin_department' when 3 then 'order_management'
    when 4 then 'finance' when 5 then 'distribution_manager' when 6 then 'depot'
    else null end;
  next_status:=case d.current_stage_rank
    when 1 then 'pending_rsm' when 2 then 'pending_admin' when 3 then 'pending_order_management'
    when 4 then 'pending_finance' when 5 then 'pending_distribution_manager'
    when 6 then 'delivery_pending' else null end;
  next_rank:=d.current_stage_rank+1;
  if next_role is null then raise exception 'No further approval stage is available'; end if;
  if not public.supply_chain_has_role(p_next_assignee_user_id,next_role) then
    raise exception 'Selected recipient does not have the required next-stage role';
  end if;
  if next_role<>'depot' and not exists (
    select 1 from public.supply_chain_role_assignments a
    where a.user_id=p_next_assignee_user_id and a.role_key=next_role and a.is_active and a.is_primary
      and (a.org_unit_id is null or (
        (select l.org_unit_id from public.supply_chain_locations l where l.id=d.distributor_location_id) is not null
        and public.org_unit_is_descendant(
          (select l.org_unit_id from public.supply_chain_locations l where l.id=d.distributor_location_id),a.org_unit_id
        )
      ))
  ) then raise exception 'Selected next-stage user is outside this Distributor scope'; end if;
  if next_role='depot' and d.depot_location_id is null then raise exception 'Demand must have an assigned Depot before final approval'; end if;
  if next_role='depot' and not exists (
    select 1 from public.supply_chain_role_assignments a
    where a.user_id=p_next_assignee_user_id and a.role_key='depot' and a.is_active
      and a.location_id=d.depot_location_id
  ) then raise exception 'Selected Depot user is not assigned to this demand Depot'; end if;
  if actor_role='finance' then
    update public.supply_chain_demands set finance_verified_by=auth.uid(),finance_verified_at=now() where id=p_demand_id;
  end if;
  update public.supply_chain_demands set assigned_role=next_role,assigned_user_id=p_next_assignee_user_id,
    workflow_status=next_status,current_stage_rank=next_rank,updated_at=now() where id=p_demand_id;
  perform public.supply_chain_write_event(p_demand_id,
    case when actor_role='finance' then 'finance_verified' else 'forwarded' end,
    actor_role,d.workflow_status,next_status,auth.uid(),p_next_assignee_user_id,p_reason,
    jsonb_build_object('assigned_role',d.assigned_role,'assigned_user_id',d.assigned_user_id),
    jsonb_build_object('assigned_role',next_role,'assigned_user_id',p_next_assignee_user_id));
end;
$$;

create or replace function public.supply_chain_demand_rollback(
  p_demand_id uuid,p_recipient_user_id uuid,p_reason text
) returns void
language plpgsql security definer set search_path=public as $$
declare d public.supply_chain_demands%rowtype; actor_role text; recipient_role text; recipient_rank integer;
begin
  if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'Rollback reason is required'; end if;
  select * into d from public.supply_chain_demands where id=p_demand_id for update;
  if not found then raise exception 'Demand not found'; end if;
  actor_role:=public.supply_chain_actor_role();
  if d.assigned_user_id<>auth.uid() or d.assigned_role<>actor_role then raise exception 'This demand is not assigned to you'; end if;
  if d.workflow_status in ('delivery_pending','cancelled') then raise exception 'Rollback is closed after final approval handoff'; end if;
  select a.role_key into recipient_role from public.supply_chain_role_assignments a
    where a.user_id=p_recipient_user_id and a.is_active and a.is_primary
    order by a.created_at desc limit 1;
  recipient_rank:=case recipient_role
    when 'asm' then 1 when 'rsm' then 2 when 'admin_department' then 3
    when 'order_management' then 4 when 'finance' then 5
    when 'distribution_manager' then 6 else 0 end;
  if recipient_rank<1 or recipient_rank>=d.current_stage_rank then
    raise exception 'Rollback recipient must be an earlier approval role, not below ASM and never Distributor/DB';
  end if;
  if not exists (
    select 1 from public.supply_chain_role_assignments a
    where a.user_id=p_recipient_user_id and a.role_key=recipient_role and a.is_active and a.is_primary
      and (a.org_unit_id is null or (
        (select l.org_unit_id from public.supply_chain_locations l where l.id=d.distributor_location_id) is not null
        and public.org_unit_is_descendant(
          (select l.org_unit_id from public.supply_chain_locations l where l.id=d.distributor_location_id),a.org_unit_id
        )
      ))
  ) then raise exception 'Rollback recipient is outside this Distributor scope'; end if;
  update public.supply_chain_demands set assigned_role=recipient_role,assigned_user_id=p_recipient_user_id,
    workflow_status=case recipient_rank when 1 then 'pending_asm' when 2 then 'pending_rsm'
      when 3 then 'pending_admin' when 4 then 'pending_order_management'
      when 5 then 'pending_finance' else 'pending_distribution_manager' end,
    current_stage_rank=recipient_rank,finance_verified_by=null,finance_verified_at=null,updated_at=now()
  where id=p_demand_id;
  perform public.supply_chain_write_event(p_demand_id,'rolled_back',actor_role,d.workflow_status,
    case recipient_rank when 1 then 'pending_asm' when 2 then 'pending_rsm' when 3 then 'pending_admin'
      when 4 then 'pending_order_management' when 5 then 'pending_finance' else 'pending_distribution_manager' end,
    auth.uid(),p_recipient_user_id,p_reason,
    jsonb_build_object('assigned_role',d.assigned_role,'assigned_user_id',d.assigned_user_id),
    jsonb_build_object('assigned_role',recipient_role,'assigned_user_id',p_recipient_user_id));
end;
$$;


-- Recipient lookup is scoped to the demand and only exposes valid next/rollback recipients.
create or replace function public.supply_chain_list_demand_recipients(
  p_demand_id uuid,p_target_role text
) returns table(user_id uuid,display_name text,employee_code text,role_key text)
language plpgsql stable security definer set search_path=public as $$
declare d public.supply_chain_demands%rowtype; actor_role text; allowed boolean;
begin
  select * into d from public.supply_chain_demands where id=p_demand_id;
  if not found or d.assigned_user_id<>auth.uid() then raise exception 'Demand is not assigned to you'; end if;
  actor_role:=public.supply_chain_actor_role();
  if actor_role<>d.assigned_role then raise exception 'Your active role does not match this demand stage'; end if;
  allowed:=case
    when p_target_role=case d.current_stage_rank
      when 1 then 'rsm' when 2 then 'admin_department' when 3 then 'order_management'
      when 4 then 'finance' when 5 then 'distribution_manager' when 6 then 'depot' else '' end
      then true
    when d.current_stage_rank>1 and p_target_role in (
      case when d.current_stage_rank>1 then 'asm' else '' end,
      case when d.current_stage_rank>2 then 'rsm' else '' end,
      case when d.current_stage_rank>3 then 'admin_department' else '' end,
      case when d.current_stage_rank>4 then 'order_management' else '' end,
      case when d.current_stage_rank>5 then 'finance' else '' end,
      case when d.current_stage_rank>6 then 'distribution_manager' else '' end
    ) then true
    else false end;
  if not allowed then raise exception 'Recipient role is not valid for this workflow stage'; end if;
  return query
  select a.user_id,coalesce(p.display_name,'Employee'),p.employee_code,a.role_key
  from public.supply_chain_role_assignments a
  left join public.user_profiles p on p.user_id=a.user_id
  where a.role_key=p_target_role and a.is_active and a.is_primary
    and (
      (p_target_role='depot' and a.location_id=d.depot_location_id)
      or (p_target_role<>'depot' and (
        a.org_unit_id is null
        or (select l.org_unit_id from public.supply_chain_locations l where l.id=d.distributor_location_id) is not null
          and public.org_unit_is_descendant(
            (select l.org_unit_id from public.supply_chain_locations l where l.id=d.distributor_location_id),a.org_unit_id
          )
      ))
    )
  order by p.display_name;
end;
$$;
alter table public.supply_chain_locations enable row level security;
alter table public.supply_chain_role_assignments enable row level security;
alter table public.supply_chain_demands enable row level security;
alter table public.supply_chain_demand_lines enable row level security;
alter table public.supply_chain_demand_events enable row level security;

create policy "supply chain users read active locations"
on public.supply_chain_locations for select to authenticated using (is_active);

create policy "users read own supply chain role assignments"
on public.supply_chain_role_assignments for select to authenticated using (user_id=auth.uid());

create policy "authorized users read assigned demands"
on public.supply_chain_demands for select to authenticated
using (public.supply_chain_can_view_demand(id));

create policy "authorized users read demand lines"
on public.supply_chain_demand_lines for select to authenticated
using (public.supply_chain_can_view_demand(demand_id));

create policy "authorized users read demand events"
on public.supply_chain_demand_events for select to authenticated
using (public.supply_chain_can_view_demand(demand_id));

revoke all on public.supply_chain_locations,public.supply_chain_role_assignments,
  public.supply_chain_demands,public.supply_chain_demand_lines,public.supply_chain_demand_events
  from anon,authenticated;
grant select on public.supply_chain_locations,public.supply_chain_role_assignments,
  public.supply_chain_demands,public.supply_chain_demand_lines,public.supply_chain_demand_events
  to authenticated;

revoke all on sequence public.supply_chain_demand_number_seq from public,anon,authenticated;
revoke all on function public.supply_chain_actor_role() from public,anon;
revoke all on function public.supply_chain_has_role(uuid,text) from public,anon;
revoke all on function public.supply_chain_can_view_demand(uuid) from public,anon;
revoke all on function public.supply_chain_write_event(uuid,text,text,text,text,uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text) from public,anon;
revoke all on function public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text) from public,anon;
revoke all on function public.supply_chain_demand_forward(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_demand_rollback(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_demand_recipients(uuid,text) from public,anon;

grant execute on function public.supply_chain_actor_role() to authenticated;
grant execute on function public.supply_chain_has_role(uuid,text) to authenticated;
grant execute on function public.supply_chain_can_view_demand(uuid) to authenticated;
grant execute on function public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text) to authenticated;
grant execute on function public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text) to authenticated;
grant execute on function public.supply_chain_demand_forward(uuid,uuid,text) to authenticated;
grant execute on function public.supply_chain_demand_rollback(uuid,uuid,text) to authenticated;
grant execute on function public.supply_chain_list_demand_recipients(uuid,text) to authenticated;

comment on table public.supply_chain_demands is
  'Central demand approval record. All mutations are performed by transactional SECURITY DEFINER RPCs; submitted records are never hard-deleted.';
comment on table public.supply_chain_demand_events is
  'Append-only event history for demand submission, edits, forward and rollback actions.';
