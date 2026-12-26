-- IMS Device Alert lifecycle and time-based escalation queue.
create table if not exists public.ims_device_alert_escalation_settings (
  id boolean primary key default true check (id),
  rsm_after_minutes smallint not null default 30 check (rsm_after_minutes between 1 and 1440),
  admin_after_minutes smallint not null default 60 check (admin_after_minutes between 2 and 2880),
  repeat_admin_every_minutes smallint check (repeat_admin_every_minutes between 5 and 1440),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (admin_after_minutes > rsm_after_minutes)
);
insert into public.ims_device_alert_escalation_settings(id) values(true) on conflict(id) do nothing;

create table if not exists public.ims_device_alerts (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ims_device_registry(id) on delete restrict,
  org_unit_id uuid references public.org_units(id) on delete restrict,
  alert_type text not null,
  severity text not null default 'warning' check (severity in ('info','warning','high','critical')),
  title text not null,
  description text not null default '',
  status text not null default 'new' check (status in ('new','acknowledged','in_progress','resolved')),
  opened_at timestamptz not null default now(),
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  assigned_to uuid references auth.users(id) on delete set null,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  resolution_evidence jsonb not null default '{}'::jsonb,
  last_escalated_level smallint not null default 0 check (last_escalated_level between 0 and 3),
  next_escalation_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status <> 'resolved') or (resolved_by is not null and resolved_at is not null))
);
create index if not exists ims_device_alerts_due_idx on public.ims_device_alerts(status,next_escalation_at) where status <> 'resolved';
create index if not exists ims_device_alerts_scope_idx on public.ims_device_alerts(org_unit_id,opened_at desc);
create unique index if not exists ims_device_alerts_one_open_type_idx on public.ims_device_alerts(device_id,alert_type) where status <> 'resolved';

create table if not exists public.ims_device_alert_escalation_events (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.ims_device_alerts(id) on delete restrict,
  escalation_level smallint not null check (escalation_level between 0 and 3),
  escalation_round smallint not null default 1 check (escalation_round between 1 and 1000),
  target_role text not null check (target_role in ('so','asm','rsm','admin')),
  recipient_user_id uuid references auth.users(id) on delete set null,
  delivery_status text not null default 'queued' check (delivery_status in ('queued','delivered','failed','acknowledged')),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  unique(alert_id,escalation_level,recipient_user_id,escalation_round)
);
create index if not exists ims_device_alert_escalation_alert_idx on public.ims_device_alert_escalation_events(alert_id,created_at);

alter table public.ims_device_alert_escalation_settings enable row level security;
alter table public.ims_device_alerts enable row level security;
alter table public.ims_device_alert_escalation_events enable row level security;
revoke all on public.ims_device_alert_escalation_settings,public.ims_device_alerts,public.ims_device_alert_escalation_events from anon,authenticated;
grant select,insert,update on public.ims_device_alert_escalation_settings,public.ims_device_alerts,public.ims_device_alert_escalation_events to service_role;

create or replace function public.ims_create_device_alert(
 p_device_id uuid,p_actor_user_id uuid,p_alert_type text,p_severity text,p_title text,p_description text
) returns uuid
language plpgsql security definer set search_path=''
as $ims$
declare v_device public.ims_device_registry%rowtype; v_id uuid; v_interval smallint;
begin
 select * into v_device from public.ims_device_registry where id=p_device_id;
 if not found then raise exception 'Device not found.'; end if;
 if p_alert_type='' or p_title='' then raise exception 'Alert type and title are required.'; end if;
 select rsm_after_minutes into v_interval from public.ims_device_alert_escalation_settings where id=true;
 insert into public.ims_device_alerts(device_id,org_unit_id,alert_type,severity,title,description,created_by,next_escalation_at)
 values(p_device_id,v_device.org_unit_id,p_alert_type,p_severity,p_title,coalesce(p_description,''),p_actor_user_id,now()+make_interval(mins=>coalesce(v_interval,30)))
 returning id into v_id;
 insert into public.ims_device_alert_escalation_events(alert_id,escalation_level,target_role,recipient_user_id)
 values(v_id,0,'so',v_device.owner_user_id) on conflict do nothing;
 insert into public.ims_device_alert_escalation_events(alert_id,escalation_level,target_role,recipient_user_id)
 select v_id,0,'asm',a.user_id from public.user_scope_assignments a
 where a.role='asm' and a.is_active and a.is_primary
 and public.org_unit_is_descendant(v_device.org_unit_id,a.org_unit_id)
 on conflict do nothing;
 insert into public.ims_device_audit_events(device_id,actor_user_id,actor_role,action,reason,after_data)
 values(p_device_id,p_actor_user_id,'system','device_alert_created',p_title,jsonb_build_object('alert_id',v_id,'severity',p_severity,'alert_type',p_alert_type));
 return v_id;
end;
$ims$;

create or replace function public.ims_escalate_due_device_alerts()
returns table(alert_id uuid,device_id uuid,org_unit_id uuid,escalation_level smallint,target_role text)
language plpgsql security definer set search_path=''
as $ims$
declare v_settings public.ims_device_alert_escalation_settings%rowtype; v_alert public.ims_device_alerts%rowtype; v_level smallint; v_role text; v_round smallint; v_inserted integer;
begin
 select * into v_settings from public.ims_device_alert_escalation_settings where id=true;
 for v_alert in select * from public.ims_device_alerts
   where status <> 'resolved' and next_escalation_at is not null and next_escalation_at <= now()
   order by next_escalation_at for update skip locked
 loop
   if v_alert.last_escalated_level=0 then v_level:=1;v_role:='rsm';
   elsif v_alert.last_escalated_level=1 then v_level:=2;v_role:='admin';
   else v_level:=3;v_role:='admin'; end if;
   if v_level=3 then
     select coalesce(max(escalation_round),0)+1 into v_round
     from public.ims_device_alert_escalation_events where alert_id=v_alert.id and escalation_level=3;
   else v_round:=1; end if;
   insert into public.ims_device_alert_escalation_events(alert_id,escalation_level,escalation_round,target_role,recipient_user_id)
   select v_alert.id,v_level,v_round,v_role,a.user_id
   from public.user_scope_assignments a
   where a.is_active and a.is_primary
     and ((v_role='rsm' and a.role in ('rsm','region_manager')
           and public.org_unit_is_descendant(v_alert.org_unit_id,a.org_unit_id))
       or (v_role='admin' and a.role in ('admin','system_admin','national_admin')))
   on conflict(alert_id,escalation_level,recipient_user_id,escalation_round) do nothing;
   get diagnostics v_inserted = row_count;
   if v_inserted=0 then
     update public.ims_device_alerts set next_escalation_at=now()+interval '5 minutes',updated_at=now()
     where id=v_alert.id;
     continue;
   end if;
   update public.ims_device_alerts set last_escalated_level=v_level,
     next_escalation_at=case when v_level=1 then v_alert.opened_at+make_interval(mins=>v_settings.rsm_after_minutes)
       when v_level=2 then v_alert.opened_at+make_interval(mins=>v_settings.admin_after_minutes)
       else case when v_settings.repeat_admin_every_minutes is null then null else now()+make_interval(mins=>v_settings.repeat_admin_every_minutes) end end,
     updated_at=now()
   where id=v_alert.id;
   return query select v_alert.id,v_alert.device_id,v_alert.org_unit_id,v_level,v_role;
 end loop;
end;
$ims$;

revoke all on function public.ims_create_device_alert(uuid,uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.ims_escalate_due_device_alerts() from public,anon,authenticated;
grant execute on function public.ims_create_device_alert(uuid,uuid,text,text,text,text) to service_role;
grant execute on function public.ims_escalate_due_device_alerts() to service_role;


create or replace function public.ims_device_alert_scope_check(p_actor_user_id uuid,p_device_id uuid)
returns boolean language sql stable security definer set search_path=''
as $ims$
 select exists(
  select 1 from public.ims_device_registry d
  where d.id=p_device_id and (
   d.owner_user_id=p_actor_user_id
   or exists(select 1 from public.user_scope_assignments a where a.user_id=p_actor_user_id and a.is_active
     and a.role in ('admin','system_admin','national_admin'))
   or exists(select 1 from public.user_scope_assignments a where a.user_id=p_actor_user_id and a.is_active and a.role='asm'
     and public.org_unit_is_descendant(d.org_unit_id,a.org_unit_id))
   or exists(select 1 from public.user_scope_assignments a where a.user_id=p_actor_user_id and a.is_active and a.role in ('rsm','region_manager')
     and public.org_unit_is_descendant(d.org_unit_id,a.org_unit_id))
  )
 );
$ims$;
revoke all on function public.ims_device_alert_scope_check(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ims_device_alert_scope_check(uuid,uuid) to service_role;

create or replace function public.ims_create_telemetry_device_alert()
returns trigger language plpgsql security definer set search_path=''
as $ims$
declare v_type text; v_title text; v_severity text; v_existing uuid;
begin
 if new.health_state='offline' then v_type:='device_offline';v_title:='IMS device is offline';v_severity:='high';
 elsif new.health_state='permission_blocked' then v_type:='device_permission_blocked';v_title:='IMS reminder permission is blocked';v_severity:='warning';
 elsif new.health_state='warning' then v_type:='device_health_warning';v_title:='IMS device health warning';v_severity:='warning';
 else return new; end if;
 select id into v_existing from public.ims_device_alerts
 where device_id=new.device_id and alert_type=v_type and status<>'resolved'
 order by opened_at desc limit 1;
 if v_existing is null then
  begin
   perform public.ims_create_device_alert(new.device_id,null,v_type,v_severity,v_title,
     'Automatically detected from device telemetry: '||new.health_state);
  exception when unique_violation then null;
  end;
 end if;
 return new;
end;
$ims$;
drop trigger if exists ims_device_telemetry_alert_trigger on public.ims_device_telemetry;
create trigger ims_device_telemetry_alert_trigger after insert on public.ims_device_telemetry
for each row execute function public.ims_create_telemetry_device_alert();


-- Supabase-managed pg_cron invokes the escalation worker every minute.
-- Minimal isolated PostgreSQL CI images may not bundle pg_cron; production Supabase
-- enables it, while those test environments still validate every table/function.
do $extension$
begin
 if exists (select 1 from pg_available_extensions where name='pg_cron') then
   create extension if not exists pg_cron;
 end if;
end;
$extension$;
do $schedule$
declare v_job_id bigint;
begin
 if exists (select 1 from pg_extension where extname='pg_cron') then
   select jobid into v_job_id from cron.job where jobname='ims-device-alert-escalation-every-minute' limit 1;
   if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
   perform cron.schedule('ims-device-alert-escalation-every-minute','* * * * *',
     'select * from public.ims_escalate_due_device_alerts();');
 else
   raise notice 'pg_cron unavailable; escalation scheduling must be enabled by the production Supabase scheduler.';
 end if;
end;
$schedule$;


-- Bridge immutable escalation events into the existing Android IMS alert-job queue.
alter table public.ims_reminder_jobs drop constraint if exists ims_reminder_jobs_alert_type_check;
alter table public.ims_reminder_jobs add constraint ims_reminder_jobs_alert_type_check
 check (alert_type in ('so_ims_reminder','asm_pending_so_voice','rsm_pending_approval_voice','device_escalation_voice'));

create or replace function public.ims_queue_device_alert_escalation_delivery()
returns trigger language plpgsql security definer set search_path=''
as $ims$
declare v_alert public.ims_device_alerts%rowtype; v_device public.ims_device_registry%rowtype;
 v_message text; v_message_bn text; v_date date;
begin
 select * into v_alert from public.ims_device_alerts where id=new.alert_id;
 if not found or new.recipient_user_id is null then return new; end if;
 v_date:=(now() at time zone 'Asia/Dhaka')::date;
 v_message:=case new.escalation_level
   when 0 then 'IMS device alert: '||v_alert.title||'. Please check this device alert.'
   when 1 then 'Escalation: unresolved IMS device alert requires Regional Manager attention. '||v_alert.title
   when 2 then 'Urgent escalation: unresolved IMS device alert requires Admin attention. '||v_alert.title
   else 'Repeated escalation: IMS device alert remains unresolved. '||v_alert.title end;
 v_message_bn:=case new.escalation_level
   when 0 then 'আইএমএস ডিভাইস সতর্কতা: '||v_alert.title||'। অনুগ্রহ করে ডিভাইসটি পরীক্ষা করুন।'
   when 1 then 'এস্কেলেশন: আইএমএস ডিভাইসের অমীমাংসিত সমস্যার জন্য আঞ্চলিক ব্যবস্থাপকের দৃষ্টি প্রয়োজন। '||v_alert.title
   when 2 then 'জরুরি এস্কেলেশন: আইএমএস ডিভাইসের অমীমাংসিত সমস্যার জন্য অ্যাডমিনের পদক্ষেপ প্রয়োজন। '||v_alert.title
   else 'পুনরায় এস্কেলেশন: আইএমএস ডিভাইসের সমস্যা এখনো সমাধান হয়নি। '||v_alert.title end;
 for v_device in
   select * from public.ims_device_registry
   where owner_user_id=new.recipient_user_id and status='approved_active'
     and installation_type='native_android'
 loop
   insert into public.ims_reminder_jobs(device_id,owner_user_id,reporting_date,alert_type,scheduled_for,idempotency_key,payload,status)
   values(v_device.id,v_device.owner_user_id,v_date,'device_escalation_voice',now(),
     'device_escalation:'||new.id::text||':'||v_device.id::text,
     jsonb_build_object('message',v_message,'message_bn',v_message_bn,'deviceAlertId',v_alert.id,
       'escalationEventId',new.id,'escalationLevel',new.escalation_level,'targetRole',new.target_role,
       'title',v_alert.title,'severity',v_alert.severity), 'scheduled')
   on conflict(idempotency_key) do nothing;
 end loop;
 return new;
end;
$ims$;
drop trigger if exists ims_device_alert_escalation_delivery_trigger on public.ims_device_alert_escalation_events;
create trigger ims_device_alert_escalation_delivery_trigger
after insert on public.ims_device_alert_escalation_events
for each row execute function public.ims_queue_device_alert_escalation_delivery();

-- Retry failed local delivery and escalate unresolved alerts on the approved schedule.
create or replace function public.ims_escalate_due_device_alerts()
returns table(alert_id uuid,device_id uuid,org_unit_id uuid,escalation_level smallint,target_role text)
language plpgsql security definer set search_path=''
as $ims$
declare
 v_settings public.ims_device_alert_escalation_settings%rowtype;
 v_alert public.ims_device_alerts%rowtype;
 v_level smallint; v_role text; v_round smallint; v_inserted integer;
begin
 update public.ims_reminder_jobs set status='scheduled',scheduled_for=now(),updated_at=now()
 where alert_type='device_escalation_voice' and status='failed' and updated_at<=now()-interval '5 minutes';
 select * into v_settings from public.ims_device_alert_escalation_settings where id=true;
 for v_alert in select * from public.ims_device_alerts
   where status <> 'resolved' and next_escalation_at is not null and next_escalation_at <= now()
   order by next_escalation_at for update skip locked
 loop
   if v_alert.last_escalated_level=0 then v_level:=1;v_role:='rsm';
   elsif v_alert.last_escalated_level=1 then v_level:=2;v_role:='admin';
   else v_level:=3;v_role:='admin'; end if;
   if v_level=3 then
     select coalesce(max(escalation_round),0)+1 into v_round
     from public.ims_device_alert_escalation_events where alert_id=v_alert.id and escalation_level=3;
   else v_round:=1; end if;
   insert into public.ims_device_alert_escalation_events(alert_id,escalation_level,escalation_round,target_role,recipient_user_id)
   select v_alert.id,v_level,v_round,v_role,a.user_id
   from public.user_scope_assignments a
   where a.is_active and a.is_primary
     and ((v_role='rsm' and a.role in ('rsm','region_manager')
           and public.org_unit_is_descendant(v_alert.org_unit_id,a.org_unit_id))
       or (v_role='admin' and a.role in ('admin','system_admin','national_admin')))
   on conflict(alert_id,escalation_level,recipient_user_id,escalation_round) do nothing;
   get diagnostics v_inserted = row_count;
   if v_inserted=0 then
     update public.ims_device_alerts set next_escalation_at=now()+interval '5 minutes',updated_at=now()
     where id=v_alert.id;
     continue;
   end if;
   update public.ims_device_alerts set last_escalated_level=v_level,
     next_escalation_at=case
       when v_level=1 then v_alert.opened_at+make_interval(mins=>v_settings.admin_after_minutes)
       when v_level>=2 and v_settings.repeat_admin_every_minutes is not null
         then now()+make_interval(mins=>v_settings.repeat_admin_every_minutes)
       else null end,
     updated_at=now()
   where id=v_alert.id;
   return query select v_alert.id,v_alert.device_id,v_alert.org_unit_id,v_level,v_role;
 end loop;
 return;
end;
$ims$;


-- Escalation event records are append-only; only the delivery receipt ledger is mutable by its owner function.
create or replace function public.ims_reject_device_alert_event_mutation()
returns trigger language plpgsql set search_path=''
as $immutable$
begin
 raise exception 'IMS device alert escalation history is immutable.';
end;
$immutable$;
drop trigger if exists ims_device_alert_escalation_immutable on public.ims_device_alert_escalation_events;
create trigger ims_device_alert_escalation_immutable
before update or delete on public.ims_device_alert_escalation_events
for each row execute function public.ims_reject_device_alert_event_mutation();
