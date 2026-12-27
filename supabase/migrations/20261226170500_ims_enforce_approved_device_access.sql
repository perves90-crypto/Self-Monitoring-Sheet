-- Enforce approved native installation identity at the common authorization layer.
create or replace function private.ims_current_device_is_authorized()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $ims$
declare
  v_headers text;
  v_installation_id text;
  v_requires_device boolean;
begin
  if (select auth.uid()) is null then return false; end if;

  select exists (
    select 1 from public.user_scope_assignments a
    where a.user_id=(select auth.uid()) and a.is_active and a.is_primary
      and a.role in ('so','sales_officer','asm','rsm','region_manager')
  ) into v_requires_device;

  if not v_requires_device then return true; end if;

  v_headers := current_setting('request.headers',true);
  if v_headers is null or btrim(v_headers)='' then return false; end if;
  begin
    v_installation_id := coalesce((v_headers::jsonb)->>'x-ims-installation-id','');
  exception when others then
    return false;
  end;
  if v_installation_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;

  return exists (
    select 1
    from public.ims_device_registry d
    join public.user_scope_assignments a
      on a.user_id=d.owner_user_id
     and a.org_unit_id=d.org_unit_id
     and a.is_active
     and a.is_primary
     and (
       (d.role_snapshot='so' and a.role in ('so','sales_officer'))
       or (d.role_snapshot='asm' and a.role='asm')
       or (d.role_snapshot='rsm' and a.role in ('rsm','region_manager'))
     )
    join public.user_profiles p on p.user_id=d.owner_user_id and p.is_active
    where d.owner_user_id=(select auth.uid())
      and d.installation_id=v_installation_id::uuid
      and d.installation_type='native_android'
      and d.status='approved_active'
  );
end;
$ims$;

revoke all on function private.ims_current_device_is_authorized() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.ims_current_device_is_authorized() to authenticated;

create or replace function public.can_access_org_unit(target_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select private.ims_current_device_is_authorized()
    and exists (
      select 1 from public.user_scope_assignments a
      where a.user_id = auth.uid() and a.is_active
        and (
          a.role in ('system_admin','national_admin','admin','mis','it')
          or (target_unit_id is not null and a.org_unit_id is not null
              and public.org_unit_is_descendant(target_unit_id, a.org_unit_id))
        )
    );
$function$;

create or replace function public.sales_entry_actor_role()
returns text
language sql
stable
security definer
set search_path = public
as $function$
  select case when a.role='region_manager' then 'rsm' else a.role end
  from public.user_scope_assignments a
  where a.user_id=auth.uid() and a.is_active and a.is_primary
    and private.ims_current_device_is_authorized()
  order by a.created_at desc limit 1;
$function$;

create or replace function public.sales_entry_can_act_for_so(p_so_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select private.ims_current_device_is_authorized() and exists (
    select 1
    from public.user_scope_assignments a
    where a.user_id = auth.uid()
      and a.is_active
      and a.is_primary
      and (
        (a.role = 'so' and a.org_unit_id = p_so_unit_id)
        or (a.role = 'asm' and public.org_unit_is_descendant(p_so_unit_id, a.org_unit_id))
        or (a.role in ('rsm','region_manager') and public.org_unit_is_descendant(p_so_unit_id, a.org_unit_id))
        or (a.role = 'division_manager' and public.org_unit_is_descendant(p_so_unit_id, a.org_unit_id))
      )
  );
$function$;

create or replace function public.has_role_panel_access(p_module text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  actor_role text;
  v_role_key text;
  saved_panels text[];
begin
  if auth.uid() is null then return false; end if;
  if p_module in ('IMS Device Registration','IMS Approval Monitor') then return true; end if;
  if not private.ims_current_device_is_authorized() then return false; end if;
  if public.is_team_admin() then return true; end if;
  actor_role := public.sales_entry_actor_role();
  v_role_key := case actor_role when 'so' then 'sales_officer' else actor_role end;
  if v_role_key is null then return false; end if;
  select rp.panel_access into saved_panels from public.role_permissions rp where rp.role_key=v_role_key;
  if found then return coalesce(p_module = any(saved_panels),false); end if;
  return case
    when v_role_key='sales_officer' then p_module in ('Dashboard','Daily Sales Report','Work Calendar','Self Monitoring Analysis','Lifting Entry')
    when v_role_key in ('asm','rsm','zone_manager','division_manager') then p_module in ('Dashboard','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','SKU & Stock','Lifting Entry','Team Management','Reports')
    when v_role_key='head_of_sales' then p_module='IMS Dashboard'
    when v_role_key in ('national_admin','mis') then p_module in ('Dashboard','Reports','Self Monitoring Analysis')
    when v_role_key='system_admin' then p_module in ('Team Management','Audit Trail','Settings')
    else false
  end;
end;
$function$;

create or replace function public.has_role_permission(p_module text,p_action text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $function$
#variable_conflict use_variable
declare
  actor_role text;
  role_key text;
  saved_value text;
begin
  if auth.uid() is null or not private.ims_current_device_is_authorized() then return false; end if;
  if public.is_team_admin() then return true; end if;
  actor_role := public.sales_entry_actor_role();
  role_key := case actor_role when 'so' then 'sales_officer' else actor_role end;
  if role_key is null then return false; end if;
  select rp.action_permissions #>> array[p_module,p_action] into saved_value
  from public.role_permissions rp where rp.role_key=role_key;
  if saved_value in ('true','false') then return saved_value='true'; end if;
  return case
    when role_key='sales_officer' then
      (p_module='Daily Sales Report' and p_action in ('create','edit','delete','export','download'))
      or (p_module='Lifting Entry' and p_action in ('create','edit'))
      or (p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download'))
      or (p_module='Settings' and p_action='edit')
    when role_key in ('asm','rsm','zone_manager','division_manager') then
      (p_module='Daily Sales Report' and p_action in ('create','edit','approve','return','export','download'))
      or (p_module='Work Calendar' and p_action='edit')
      or (p_module='Target & Achievement' and p_action in ('create','edit'))
      or (p_module='SKU & Stock' and p_action='edit')
      or (p_module='Lifting Entry' and p_action in ('create','edit'))
      or (p_module='Team Management' and p_action in ('create','edit'))
      or (p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download'))
      or (p_module='Settings' and p_action='edit')
    when role_key in ('national_admin','mis') then
      p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download')
    when role_key='system_admin' then
      (p_module='Team Management' and p_action in ('create','edit','delete'))
      or (p_module='Audit Trail' and p_action in ('export','download'))
      or (p_module='Settings' and p_action='edit')
    else false
  end;
end;
$function$;

create or replace function public.can_read_team_directory_row(
  p_employee_id text,p_zone text,p_division text,p_region text,p_area text
) returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select private.ims_current_device_is_authorized() and (
    public.is_team_admin()
    or public.is_global_admin()
    or exists (
      select 1
      from public.user_scope_assignments a
      join public.org_units assigned on assigned.id=a.org_unit_id and assigned.is_active
      left join public.org_units parent1 on parent1.id=assigned.parent_id
      left join public.org_units parent2 on parent2.id=parent1.parent_id
      left join public.org_units parent3 on parent3.id=parent2.parent_id
      where a.user_id=auth.uid() and a.is_active and a.is_primary
        and case a.role
          when 'so' then assigned.unit_type='so' and upper(btrim(coalesce(p_employee_id,'')))=upper(btrim(assigned.code))
          when 'asm' then assigned.unit_type='asm_area'
            and upper(btrim(coalesce(p_area,'')))=upper(btrim(assigned.name))
            and upper(btrim(coalesce(p_region,'')))=upper(btrim(coalesce(parent1.name,'')))
            and upper(btrim(coalesce(p_division,'')))=upper(btrim(coalesce(parent2.name,'')))
            and upper(btrim(coalesce(p_zone,'')))=upper(btrim(coalesce(parent3.name,'')))
          when 'rsm' then assigned.unit_type='region'
            and upper(btrim(coalesce(p_region,'')))=upper(btrim(assigned.name))
            and upper(btrim(coalesce(p_division,'')))=upper(btrim(coalesce(parent1.name,'')))
            and upper(btrim(coalesce(p_zone,'')))=upper(btrim(coalesce(parent2.name,'')))
          when 'region_manager' then assigned.unit_type='region'
            and upper(btrim(coalesce(p_region,'')))=upper(btrim(assigned.name))
            and upper(btrim(coalesce(p_division,'')))=upper(btrim(coalesce(parent1.name,'')))
            and upper(btrim(coalesce(p_zone,'')))=upper(btrim(coalesce(parent2.name,'')))
          when 'division_manager' then assigned.unit_type='division'
            and upper(btrim(coalesce(p_division,'')))=upper(btrim(assigned.name))
            and upper(btrim(coalesce(p_zone,'')))=upper(btrim(coalesce(parent1.name,'')))
          when 'zone_manager' then assigned.unit_type='zone'
            and upper(btrim(coalesce(p_zone,'')))=upper(btrim(assigned.name))
          else false
        end
    )
  );
$function$;

create or replace function public.sku_stock_can_access_db_code(p_db_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select private.ims_current_device_is_authorized() and (
    public.is_team_admin()
    or public.is_global_admin()
    or exists (
      select 1 from public.org_units db
      where db.unit_type='db_point' and db.is_active
        and (
          upper(btrim(db.code))=upper(btrim(coalesce(p_db_code,'')))
          or upper(btrim(db.name))=upper(btrim(coalesce(p_db_code,'')))
        )
        and (
          public.can_access_org_unit(db.id)
          or exists (
            select 1 from public.user_scope_assignments so_assignment
            join public.org_units so_unit on so_unit.id=so_assignment.org_unit_id
            where so_assignment.user_id=auth.uid() and so_assignment.is_active
              and so_assignment.is_primary and so_assignment.role='so'
              and so_unit.unit_type='so' and so_unit.parent_id=db.id
          )
        )
    )
  );
$function$;

create or replace function public.supply_chain_has_active_concern_membership(
  p_user_id uuid,p_company_id uuid,p_concern_id uuid
) returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select p_user_id is not null and p_company_id is not null and p_concern_id is not null
    and (auth.uid() is null or p_user_id <> auth.uid() or private.ims_current_device_is_authorized())
    and exists (
      select 1
      from public.companies c
      join public.concerns n on n.company_id=c.id
      join public.user_concern_memberships m on m.company_id=c.id and m.concern_id=n.id
      where c.id=p_company_id and c.is_active
        and n.id=p_concern_id and n.is_active
        and m.user_id=p_user_id and m.is_active
    );
$function$;

drop policy if exists ims_reminder_policies_scoped_read on public.ims_reminder_policies;
create policy ims_reminder_policies_scoped_read on public.ims_reminder_policies
for select to authenticated
using (
  private.ims_current_device_is_authorized()
  and exists (
    select 1 from public.user_scope_assignments a
    where a.user_id=auth.uid() and a.is_active
      and (
        (a.role in ('rsm','region_manager') and a.org_unit_id=region_unit_id)
        or a.role in ('admin','system_admin','national_admin','mis','it')
      )
  )
);

-- Head of Sales is explicitly read-only and can inspect SO device records only.
create or replace function private.ims_can_read_device(
  p_owner_user_id uuid,
  p_org_unit_id uuid,
  p_role_snapshot text
) returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select (select auth.uid()) is not null and (
    p_owner_user_id = auth.uid()
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id=auth.uid() and a.is_active
        and a.role in ('admin','system_admin','national_admin','mis','it')
    )
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id=auth.uid() and a.is_active
        and a.role='head_of_sales' and p_role_snapshot='so'
    )
    or exists (
      select 1 from public.ims_device_role_permissions rp
      where rp.user_id=auth.uid() and rp.capability_key='ims_device_read_all_so'
        and p_role_snapshot='so'
        and (rp.scope_unit_id is null or public.org_unit_is_descendant(p_org_unit_id,rp.scope_unit_id))
    )
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id=auth.uid() and a.is_active and a.role='asm'
        and p_role_snapshot='so'
        and public.org_unit_is_descendant(p_org_unit_id,a.org_unit_id)
    )
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id=auth.uid() and a.is_active and a.role in ('rsm','region_manager')
        and p_role_snapshot in ('so','asm')
        and public.org_unit_is_descendant(p_org_unit_id,a.org_unit_id)
    )
    or exists (
      select 1 from public.user_scope_assignments a
      where a.user_id=auth.uid() and a.is_active and a.role='division_manager'
        and p_role_snapshot='rsm'
        and public.org_unit_is_descendant(p_org_unit_id,a.org_unit_id)
    )
  );
$ims$;
revoke all on function private.ims_can_read_device(uuid,uuid,text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.ims_can_read_device(uuid,uuid,text) to authenticated;

drop policy if exists ims_device_audit_events_scoped_read on public.ims_device_audit_events;
create policy ims_device_audit_events_scoped_read on public.ims_device_audit_events
for select to authenticated
using (
  (
    device_id is not null and exists (
      select 1 from public.ims_device_registry d
      where d.id=device_id
        and private.ims_can_read_device(d.owner_user_id,d.org_unit_id,d.role_snapshot)
    )
  )
  or exists (
    select 1 from public.user_scope_assignments a
    where a.user_id=auth.uid() and a.is_active
      and a.role in ('admin','system_admin','national_admin','mis','it')
  )
  or (
    device_id is null and action='reminder_policy_updated'
    and private.ims_current_device_is_authorized()
    and exists (
      select 1 from public.user_scope_assignments a
      where a.user_id=auth.uid() and a.is_active
        and a.role in ('rsm','region_manager')
        and a.org_unit_id::text=after_data->>'region_unit_id'
    )
  )
);
