-- Revoke alert-poll credentials whenever a device is deactivated or its installation identity rotates.
create or replace function private.ims_revoke_alert_credentials_on_device_change()
returns trigger
language plpgsql
security definer
set search_path=''
as $ims$
begin
  if new.status in ('inactive','revoked','rejected')
     or old.installation_id is distinct from new.installation_id then
    update public.ims_device_alert_credentials
      set revoked_at=coalesce(revoked_at,now())
      where device_id=new.id and revoked_at is null;
  end if;
  return new;
end;
$ims$;
revoke all on function private.ims_revoke_alert_credentials_on_device_change() from public,anon,authenticated;
drop trigger if exists ims_revoke_alert_credentials_on_device_change on public.ims_device_registry;
create trigger ims_revoke_alert_credentials_on_device_change
after update of status,installation_id on public.ims_device_registry
for each row execute function private.ims_revoke_alert_credentials_on_device_change();
