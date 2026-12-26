-- Global IMS reminder policy and explicit Global Override precedence.
create table if not exists public.ims_global_reminder_policy (
  id boolean primary key default true check (id),
  reminder_interval_minutes smallint not null default 10 check (reminder_interval_minutes between 5 and 60 and reminder_interval_minutes % 5 = 0),
  is_enabled boolean not null default true,
  global_override_enabled boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

insert into public.ims_global_reminder_policy(id) values(true) on conflict(id) do nothing;

alter table public.ims_global_reminder_policy enable row level security;
revoke all on public.ims_global_reminder_policy from anon, authenticated;
grant select, insert, update on public.ims_global_reminder_policy to service_role;

create or replace function public.ims_upsert_global_reminder_policy(
  p_actor_user_id uuid,
  p_actor_role text,
  p_interval_minutes smallint,
  p_is_enabled boolean,
  p_global_override_enabled boolean
) returns table(reminder_interval_minutes smallint,is_enabled boolean,global_override_enabled boolean,updated_at timestamptz)
language plpgsql security definer set search_path = ''
as $ims$
declare v_before public.ims_global_reminder_policy%rowtype; v_after public.ims_global_reminder_policy%rowtype;
begin
  if p_interval_minutes < 5 or p_interval_minutes > 60 or p_interval_minutes % 5 <> 0 then
    raise exception 'Reminder interval must be 5 to 60 minutes in 5-minute steps.';
  end if;
  select * into v_before from public.ims_global_reminder_policy where id=true for update;
  insert into public.ims_global_reminder_policy(id,reminder_interval_minutes,is_enabled,global_override_enabled,updated_by,updated_at)
  values(true,p_interval_minutes,p_is_enabled,p_global_override_enabled,p_actor_user_id,now())
  on conflict(id) do update set reminder_interval_minutes=excluded.reminder_interval_minutes,
    is_enabled=excluded.is_enabled,global_override_enabled=excluded.global_override_enabled,
    updated_by=excluded.updated_by,updated_at=now()
  returning * into v_after;
  insert into public.ims_device_audit_events(device_id,actor_user_id,actor_role,action,reason,before_data,after_data)
  values(null,p_actor_user_id,p_actor_role,'global_reminder_policy_updated','Global IMS reminder policy changed.',
    case when v_before.id is null then null else jsonb_build_object(
      'interval_minutes',v_before.reminder_interval_minutes,'is_enabled',v_before.is_enabled,
      'global_override_enabled',v_before.global_override_enabled) end,
    jsonb_build_object('interval_minutes',v_after.reminder_interval_minutes,'is_enabled',v_after.is_enabled,
      'global_override_enabled',v_after.global_override_enabled));
  return query select v_after.reminder_interval_minutes,v_after.is_enabled,v_after.global_override_enabled,v_after.updated_at;
end;
$ims$;

revoke all on function public.ims_upsert_global_reminder_policy(uuid,text,smallint,boolean,boolean) from public,anon,authenticated;
grant execute on function public.ims_upsert_global_reminder_policy(uuid,text,smallint,boolean,boolean) to service_role;

create or replace function public.ims_get_effective_reminder_policy(p_region_unit_id uuid)
returns table(source text,reminder_interval_minutes smallint,is_enabled boolean,global_override_enabled boolean,updated_at timestamptz)
language sql stable security definer set search_path = ''
as $ims$
  select case when g.global_override_enabled then 'global_override'
              when r.region_unit_id is not null then 'regional'
              else 'global_default' end,
         case when g.global_override_enabled then g.reminder_interval_minutes
              when r.region_unit_id is not null then r.reminder_interval_minutes
              else g.reminder_interval_minutes end,
         case when g.global_override_enabled then g.is_enabled
              when r.region_unit_id is not null then r.is_enabled
              else g.is_enabled end,
         g.global_override_enabled,
         greatest(g.updated_at,coalesce(r.updated_at,g.updated_at))
  from public.ims_global_reminder_policy g
  left join public.ims_reminder_policies r on r.region_unit_id=p_region_unit_id
  where g.id=true;
$ims$;

revoke all on function public.ims_get_effective_reminder_policy(uuid) from public,anon,authenticated;
grant execute on function public.ims_get_effective_reminder_policy(uuid) to service_role;
