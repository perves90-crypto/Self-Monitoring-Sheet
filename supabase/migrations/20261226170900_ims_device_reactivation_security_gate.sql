-- Scoped device reactivation workflow with security-incident gate and immutable audit.
create table if not exists public.ims_device_security_incidents (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ims_device_registry(id) on delete restrict,
  incident_type text not null,
  severity text not null default 'medium' check (severity in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','investigating','resolved')),
  description text not null default '',
  opened_by uuid references auth.users(id) on delete set null,
  opened_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((reviewed_by is null and reviewed_at is null) or (reviewed_by is not null and reviewed_at is not null))
);
create index if not exists ims_device_security_incidents_device_status_idx
  on public.ims_device_security_incidents(device_id,status,reviewed_at);

create table if not exists public.ims_device_reactivation_requests (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ims_device_registry(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  request_reason text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ims_device_reactivation_requests_status_idx
  on public.ims_device_reactivation_requests(status,created_at desc);
alter table public.ims_device_security_incidents enable row level security;
alter table public.ims_device_reactivation_requests enable row level security;
revoke all on public.ims_device_security_incidents,public.ims_device_reactivation_requests from anon,authenticated;
grant select,insert,update on public.ims_device_security_incidents,public.ims_device_reactivation_requests to service_role;

create or replace function public.ims_reactivate_device(
  p_device_id uuid,p_actor_user_id uuid,p_actor_role text,p_reason text,p_expected_status text
) returns table(device_id uuid,status text)
language plpgsql security definer set search_path = ''
as $ims$
declare v_device public.ims_device_registry%rowtype; v_incident_count integer;
begin
  if p_actor_user_id is null or length(trim(coalesce(p_reason,''))) < 3 then
    raise exception 'Authenticated actor and reactivation reason are required.';
  end if;
  select * into v_device from public.ims_device_registry where id=p_device_id for update;
  if not found then raise exception 'Device record not found.'; end if;
  if v_device.status <> p_expected_status then raise exception 'Device status changed concurrently.'; end if;
  if v_device.status not in ('revoked','inactive') then raise exception 'Only revoked or inactive devices can be reactivated.';
  end if;
  select count(*) into v_incident_count from public.ims_device_security_incidents
    where device_id=p_device_id and (status <> 'resolved' or reviewed_at is null or reviewed_by is null);
  if v_incident_count > 0 then raise exception 'Security incident review is required before device reactivation.';
  end if;
  update public.ims_device_registry set status='approved_active',revoked_at=null,revocation_reason='',
    reviewed_by=p_actor_user_id,reviewed_at=now(),activated_at=now(),updated_at=now()
  where id=p_device_id;
  insert into public.ims_device_audit_events(device_id,actor_user_id,actor_role,action,reason,before_data,after_data)
  values(p_device_id,p_actor_user_id,p_actor_role,'device_reactivated',p_reason,
    jsonb_build_object('status',v_device.status),
    jsonb_build_object('status','approved_active','security_incidents_reviewed',true));
  return query select p_device_id,'approved_active'::text;
end;
$ims$;
revoke all on function public.ims_reactivate_device(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.ims_reactivate_device(uuid,uuid,text,text,text) to service_role;
