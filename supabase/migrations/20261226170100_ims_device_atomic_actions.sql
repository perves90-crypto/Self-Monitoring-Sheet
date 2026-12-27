-- Atomic, service-role-only transactions for IMS device registration and lifecycle actions.
-- Authorization and hierarchy checks happen in the trusted Edge Function before calling these RPCs.

create or replace function public.ims_create_device_registration(
  p_owner_user_id uuid,
  p_actor_user_id uuid,
  p_installation_id uuid,
  p_installation_type text,
  p_org_unit_id uuid,
  p_role_snapshot text,
  p_employee_code_snapshot text,
  p_employee_name_snapshot text,
  p_manufacturer text,
  p_device_model text,
  p_os_version text,
  p_app_version text,
  p_device_designation text,
  p_status text,
  p_approval_stage text,
  p_actor_role text,
  p_reason text
) returns table(device_id uuid, status text, already_registered boolean)
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_device public.ims_device_registry%rowtype;
  v_action text;
begin
  if p_owner_user_id is null or p_actor_user_id is null or p_owner_user_id <> p_actor_user_id then
    raise exception 'Registration owner must match authenticated actor.';
  end if;
  if p_installation_type not in ('native_android','web_browser') then
    raise exception 'Unsupported installation type.';
  end if;
  if p_role_snapshot in ('so','asm','rsm') and p_installation_type <> 'native_android' then
    raise exception 'SO, ASM and RSM accounts must register from the native Android app.';
  end if;
  if p_role_snapshot not in ('so','asm','rsm','admin','system_admin','national_admin','mis','it','division_manager','zone_manager') then
    raise exception 'Unsupported registration role.';
  end if;
  if p_status not in ('pending_asm_review','pending_rsm_decision','pending_division_manager','pending_admin_exception') then
    raise exception 'Invalid initial registration status.';
  end if;
  if p_device_designation not in ('primary','secondary') then
    raise exception 'Invalid device designation.';
  end if;
  select * into v_device
  from public.ims_device_registry
  where owner_user_id = p_owner_user_id and installation_id = p_installation_id
  for update;
  if found then
    return query select v_device.id, v_device.status, true;
    return;
  end if;

  insert into public.ims_device_registry(
    owner_user_id, installation_id, installation_type, org_unit_id, role_snapshot,
    employee_code_snapshot, employee_name_snapshot, manufacturer,
    device_model, os_version, app_version, device_designation, status
  ) values (
    p_owner_user_id, p_installation_id, p_installation_type, p_org_unit_id, p_role_snapshot,
    coalesce(p_employee_code_snapshot,''), coalesce(p_employee_name_snapshot,''),
    coalesce(p_manufacturer,''), coalesce(p_device_model,''), coalesce(p_os_version,''),
    coalesce(p_app_version,''), p_device_designation, p_status
  ) returning * into v_device;

  v_action := case when p_status = 'pending_admin_exception' then 'exception_queued' else 'forwarded' end;
  insert into public.ims_device_approval_events(
    device_id, stage, action, actor_user_id, actor_role, reason, to_status
  ) values (
    v_device.id, p_approval_stage, v_action, p_actor_user_id, p_actor_role,
    coalesce(p_reason,''), p_status
  );
  insert into public.ims_device_audit_events(
    device_id, actor_user_id, actor_role, action, reason, before_data, after_data
  ) values (
    v_device.id, p_actor_user_id, p_actor_role, 'registration_requested',
    coalesce(p_reason,''), null,
    jsonb_build_object('status',p_status,'installation_id',p_installation_id)
  );
  return query select v_device.id, v_device.status, false;
end;
$ims$;

create or replace function public.ims_apply_device_decision(
  p_device_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_stage text,
  p_action text,
  p_reason text,
  p_expected_status text,
  p_next_status text
) returns table(device_id uuid, status text)
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_device public.ims_device_registry%rowtype;
  v_other record;
begin
  if p_actor_user_id is null or length(trim(coalesce(p_reason,''))) < 3 then
    raise exception 'Authenticated actor and decision reason are required.';
  end if;
  if not (
    (p_stage = 'asm_recommendation' and p_action in ('recommended_approve','recommended_reject') and p_expected_status = 'pending_asm_review' and p_next_status = 'pending_rsm_decision')
    or (p_stage = 'rsm_decision' and p_action in ('approved','rejected') and p_expected_status = 'pending_rsm_decision' and p_next_status in ('approved_active','rejected'))
    or (p_stage = 'division_manager_decision' and p_action in ('approved','rejected') and p_expected_status = 'pending_division_manager' and p_next_status in ('approved_active','rejected'))
    or (p_stage = 'admin_exception_decision' and p_action in ('override_approved','override_rejected') and p_expected_status = 'pending_admin_exception' and p_next_status in ('approved_active','rejected'))
  ) then
    raise exception 'Invalid IMS approval transition.';
  end if;

  select * into v_device from public.ims_device_registry where id = p_device_id for update;
  if not found then raise exception 'Device record not found.'; end if;
  if v_device.status <> p_expected_status then raise exception 'Device approval status changed concurrently.'; end if;
  if p_stage = 'asm_recommendation' and v_device.role_snapshot <> 'so' then
    raise exception 'ASM recommendation is only valid for SO devices.';
  end if;
  if p_stage = 'division_manager_decision' and v_device.role_snapshot <> 'rsm' then
    raise exception 'Division Manager decision is only valid for RSM devices.';
  end if;
  if p_stage = 'rsm_decision' and v_device.role_snapshot not in ('so','asm') then
    raise exception 'RSM decision is only valid for SO or ASM devices.';
  end if;

  if p_next_status = 'approved_active' and v_device.device_designation = 'primary' then
    for v_other in
      update public.ims_device_registry as existing
      set device_designation = 'secondary', updated_at = now()
      where existing.owner_user_id = v_device.owner_user_id
        and existing.id <> p_device_id
        and existing.status = 'approved_active'
        and existing.device_designation = 'primary'
      returning existing.id, existing.role_snapshot
    loop
      insert into public.ims_device_audit_events(
        device_id,actor_user_id,actor_role,action,reason,before_data,after_data
      ) values (
        v_other.id,p_actor_user_id,p_actor_role,'primary_device_replaced',
        'A newly approved Primary device replaced this device as the active Primary.',
        jsonb_build_object('designation','primary'),
        jsonb_build_object('designation','secondary')
      );
    end loop;
  end if;

  update public.ims_device_registry
  set status = p_next_status,
      reviewed_by = p_actor_user_id,
      reviewed_at = now(),
      activated_at = case when p_next_status = 'approved_active' then now() else null end,
      updated_at = now()
  where id = p_device_id;

  insert into public.ims_device_approval_events(
    device_id, stage, action, actor_user_id, actor_role, reason, from_status, to_status
  ) values (
    p_device_id, p_stage, p_action, p_actor_user_id, p_actor_role,
    p_reason, p_expected_status, p_next_status
  );
  if p_stage = 'asm_recommendation' then
    insert into public.ims_device_approval_events(
      device_id, stage, action, actor_user_id, actor_role, reason, from_status, to_status
    ) values (
      p_device_id, p_stage, 'forwarded', p_actor_user_id, p_actor_role,
      'Forwarded to assigned RSM for final decision.', p_expected_status, p_next_status
    );
  end if;
  insert into public.ims_device_audit_events(
    device_id, actor_user_id, actor_role, action, reason, before_data, after_data
  ) values (
    p_device_id, p_actor_user_id, p_actor_role, p_stage, p_reason,
    jsonb_build_object('status',p_expected_status),
    jsonb_build_object('status',p_next_status,'decision_action',p_action)
  );
  return query select p_device_id, p_next_status;
end;
$ims$;

create or replace function public.ims_revoke_device(
  p_device_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_reason text,
  p_expected_status text
) returns table(device_id uuid, status text)
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_device public.ims_device_registry%rowtype;
begin
  if p_actor_user_id is null or length(trim(coalesce(p_reason,''))) < 3 then
    raise exception 'Authenticated actor and revocation reason are required.';
  end if;
  select * into v_device from public.ims_device_registry where id = p_device_id for update;
  if not found then raise exception 'Device record not found.'; end if;
  if v_device.status <> p_expected_status then raise exception 'Device status changed concurrently.'; end if;
  update public.ims_device_registry
  set status = 'revoked', revoked_at = now(), revocation_reason = p_reason, updated_at = now()
  where id = p_device_id;
  update public.ims_device_alert_credentials as cred
  set revoked_at = now()
  where cred.device_id = p_device_id and cred.revoked_at is null;
  insert into public.ims_device_audit_events(
    device_id, actor_user_id, actor_role, action, reason, before_data, after_data
  ) values (
    p_device_id, p_actor_user_id, p_actor_role, 'device_revoked', p_reason,
    jsonb_build_object('status',p_expected_status), jsonb_build_object('status','revoked')
  );
  return query select p_device_id, 'revoked'::text;
end;
$ims$;

create or replace function public.ims_set_device_designation(
  p_device_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_designation text,
  p_reason text
) returns table(device_id uuid, designation text)
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_device public.ims_device_registry%rowtype;
  v_other record;
begin
  if p_designation not in ('primary','secondary') then raise exception 'Invalid device designation.'; end if;
  select * into v_device from public.ims_device_registry where id = p_device_id for update;
  if not found then raise exception 'Device record not found.'; end if;
  if v_device.status <> 'approved_active' then raise exception 'Only an approved active device can be designated Primary or Secondary.'; end if;
  if p_designation = 'primary' then
    for v_other in
      update public.ims_device_registry as existing
      set device_designation = 'secondary', updated_at = now()
      where existing.owner_user_id = v_device.owner_user_id
        and existing.id <> p_device_id
        and existing.status = 'approved_active'
        and existing.device_designation = 'primary'
      returning existing.id
    loop
      insert into public.ims_device_audit_events(
        device_id,actor_user_id,actor_role,action,reason,before_data,after_data
      ) values (
        v_other.id,p_actor_user_id,p_actor_role,'primary_device_replaced',
        'Another approved active device was designated Primary.',
        jsonb_build_object('designation','primary'),
        jsonb_build_object('designation','secondary')
      );
    end loop;
  end if;
  update public.ims_device_registry
  set device_designation = p_designation, updated_at = now()
  where id = p_device_id;
  insert into public.ims_device_audit_events(
    device_id, actor_user_id, actor_role, action, reason, before_data, after_data
  ) values (
    p_device_id, p_actor_user_id, p_actor_role, 'device_designation_changed',
    coalesce(p_reason,'Device designation updated.'),
    jsonb_build_object('designation',v_device.device_designation),
    jsonb_build_object('designation',p_designation)
  );
  return query select p_device_id, p_designation;
end;
$ims$;

revoke all on function public.ims_create_device_registration(uuid,uuid,uuid,text,uuid,text,text,text,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;
revoke all on function public.ims_apply_device_decision(uuid,uuid,text,text,text,text,text,text) from public, anon, authenticated;
revoke all on function public.ims_revoke_device(uuid,uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.ims_set_device_designation(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.ims_create_device_registration(uuid,uuid,uuid,text,uuid,text,text,text,text,text,text,text,text,text,text,text,text) to service_role;
grant execute on function public.ims_apply_device_decision(uuid,uuid,text,text,text,text,text,text) to service_role;
grant execute on function public.ims_revoke_device(uuid,uuid,text,text,text) to service_role;
grant execute on function public.ims_set_device_designation(uuid,uuid,text,text,text) to service_role;

create unique index if not exists ims_device_one_active_primary_idx on public.ims_device_registry(owner_user_id) where status='approved_active' and device_designation='primary';
