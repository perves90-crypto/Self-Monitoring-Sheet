-- Make native Android device creation and proof-secret enrollment one transaction.
-- If either operation fails, PostgreSQL rolls back both the device row and secret.
create or replace function public.ims_create_device_registration_secure(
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
  p_reason text,
  p_secret_hex text
) returns table(device_id uuid, status text, already_registered boolean)
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_device record;
begin
  if p_installation_type = 'native_android' then
    if p_secret_hex is null or length(p_secret_hex) <> 64 or p_secret_hex ~* '[^0-9a-f]' then
      raise exception 'Android Keystore device proof key is missing or invalid.';
    end if;
  elsif p_secret_hex is not null then
    raise exception 'A device proof key is only accepted for native Android registrations.';
  end if;

  select * into v_device
  from public.ims_create_device_registration(
    p_owner_user_id,p_actor_user_id,p_installation_id,p_installation_type,
    p_org_unit_id,p_role_snapshot,p_employee_code_snapshot,p_employee_name_snapshot,
    p_manufacturer,p_device_model,p_os_version,p_app_version,p_device_designation,
    p_status,p_approval_stage,p_actor_role,p_reason
  );

  if p_installation_type = 'native_android' then
    perform public.ims_store_device_secret(v_device.device_id,p_owner_user_id,p_secret_hex);
  end if;

  return query select v_device.device_id,v_device.status,v_device.already_registered;
end;
$ims$;

revoke all on function public.ims_create_device_registration_secure(uuid,uuid,uuid,text,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ims_create_device_registration_secure(uuid,uuid,uuid,text,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text) to service_role;
