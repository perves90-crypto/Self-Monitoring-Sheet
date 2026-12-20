-- Central, server-enforced Sales Entry workflow.
-- New tables are intentionally separate from legacy daily_sales_entries so existing reports/data remain untouched.
create table if not exists public.sales_work_calendar (
  work_date date primary key,
  day_status text not null check (day_status in ('working_day','weekly_off','holiday')),
  note text not null default '',
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales_work_calendar_rules (
  day_of_week integer primary key check(day_of_week between 0 and 6),
  day_status text not null check(day_status in ('working_day','weekly_off')),
  note text not null default '',
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
-- Friday is the weekly off day by the confirmed operating example; admins can change the recurring rule.
insert into public.sales_work_calendar_rules(day_of_week,day_status,note)
values(5,'weekly_off','Weekly off') on conflict(day_of_week) do nothing;

create table if not exists public.sales_entry_date_unlocks (
  id uuid primary key default gen_random_uuid(),
  report_date date not null,
  new_entry_unlocked boolean not null default false,
  edit_existing_unlocked boolean not null default false,
  reason text not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  unique(report_date)
);

create table if not exists public.sales_entry_reports (
  id uuid primary key default gen_random_uuid(),
  so_unit_id uuid not null references public.org_units(id) on delete restrict,
  report_date date not null,
  status text not null default 'pending_approval'
    check (status in ('pending_approval','approved','pending_correction','deleted')),
  entered_by uuid not null references auth.users(id),
  entered_at timestamptz not null default now(),
  entry_reason text not null default '',
  last_edited_by uuid references auth.users(id),
  last_edited_at timestamptz,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  rolled_back_by uuid references auth.users(id),
  rolled_back_at timestamptz,
  rollback_reason text,
  deleted_by uuid references auth.users(id),
  deleted_at timestamptz,
  delete_reason text,
  zone_unit_id uuid references public.org_units(id),
  region_unit_id uuid references public.org_units(id),
  area_unit_id uuid references public.org_units(id),
  db_point_unit_id uuid references public.org_units(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(so_unit_id, report_date)
);
create index if not exists sales_entry_reports_date_status_idx
  on public.sales_entry_reports(report_date,status);
create index if not exists sales_entry_reports_so_date_idx
  on public.sales_entry_reports(so_unit_id,report_date desc);

create table if not exists public.sales_entry_lines (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.sales_entry_reports(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  order_qty numeric(18,3) not null default 0 check(order_qty >= 0),
  order_value numeric(18,2) not null default 0 check(order_value >= 0),
  ims_qty numeric(18,3) not null default 0 check(ims_qty >= 0),
  ims_value numeric(18,2) not null default 0 check(ims_value >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(report_id,sku_id)
);
create index if not exists sales_entry_lines_report_idx on public.sales_entry_lines(report_id);

create table if not exists public.sales_entry_workflow_events (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.sales_entry_reports(id) on delete restrict,
  action text not null check(action in ('submitted','approved','edited','deleted','rolled_back','date_unlocked','date_locked')),
  actor_user_id uuid not null references auth.users(id),
  actor_employee_id text,
  actor_role text,
  note text not null default '',
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists sales_entry_events_report_idx
  on public.sales_entry_workflow_events(report_id,created_at desc);

-- A report's SO ownership and reporting hierarchy are snapshotted from the trusted org tree.
create or replace function public.sales_entry_snapshot_hierarchy()
returns trigger language plpgsql security definer set search_path=public as $$
declare so_row public.org_units%rowtype; db_row public.org_units%rowtype;
        area_row public.org_units%rowtype; region_row public.org_units%rowtype;
        zone_row public.org_units%rowtype;
begin
  select * into so_row from public.org_units where id=new.so_unit_id and unit_type='so' and is_active;
  if not found then raise exception 'Selected owner must be an active SO'; end if;
  select * into db_row from public.org_units where id=so_row.parent_id and unit_type='db_point';
  select * into area_row from public.org_units where id=db_row.parent_id and unit_type='asm_area';
  select * into region_row from public.org_units where id=area_row.parent_id and unit_type='region';
  select * into zone_row from public.org_units where id=region_row.parent_id and unit_type='zone';
  if db_row.id is null or area_row.id is null or region_row.id is null or zone_row.id is null then
    raise exception 'SO must have a complete DB Point, Area, Region and Zone assignment';
  end if;
  new.db_point_unit_id:=db_row.id; new.area_unit_id:=area_row.id;
  new.region_unit_id:=region_row.id; new.zone_unit_id:=zone_row.id;
  return new;
end $$;
drop trigger if exists trg_sales_entry_snapshot_hierarchy on public.sales_entry_reports;
create trigger trg_sales_entry_snapshot_hierarchy
before insert on public.sales_entry_reports
for each row execute function public.sales_entry_snapshot_hierarchy();

create or replace function public.sales_entry_actor_role()
returns text language sql stable security definer set search_path=public as $$
  select a.role from public.user_scope_assignments a
  where a.user_id=auth.uid() and a.is_active and a.is_primary
  order by a.created_at desc limit 1;
$$;

create or replace function public.sales_entry_can_act_for_so(p_so_unit_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.user_scope_assignments a
    where a.user_id=auth.uid() and a.is_active and a.is_primary
      and (
        (a.role='so' and a.org_unit_id=p_so_unit_id)
        or (a.role='asm' and public.org_unit_is_descendant(p_so_unit_id,a.org_unit_id))
        or (a.role='rsm' and public.org_unit_is_descendant(p_so_unit_id,a.org_unit_id))
      )
  );
$$;

create or replace function public.sales_entry_is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select public.is_team_admin();
$$;

create or replace function public.sales_entry_next_workday(p_report_date date)
returns date language sql stable security definer set search_path=public as $$
  select d::date
  from generate_series(p_report_date+1,p_report_date+31,interval '1 day') g(d)
  left join public.sales_work_calendar c on c.work_date=d::date
  left join public.sales_work_calendar_rules w on w.day_of_week=extract(dow from d)::integer
  where coalesce(c.day_status,w.day_status,'working_day')='working_day'
  order by d limit 1;
$$;

create or replace function public.sales_entry_date_is_open(p_report_date date,p_edit boolean default false)
returns boolean language plpgsql stable security definer set search_path=public as $$
declare local_now timestamp; deadline_date date; unlock_row public.sales_entry_date_unlocks%rowtype;
begin
  local_now:=now() at time zone 'Asia/Dhaka';
  select * into unlock_row from public.sales_entry_date_unlocks where report_date=p_report_date;
  if p_edit and coalesce(unlock_row.edit_existing_unlocked,false) then return true; end if;
  if not p_edit and coalesce(unlock_row.new_entry_unlocked,false) then return true; end if;
  if p_edit then return false; end if;
  if p_report_date>local_now::date then return false; end if;
  if local_now < (p_report_date::timestamp + interval '13 hours') then return false; end if;
  deadline_date:=public.sales_entry_next_workday(p_report_date);
  return deadline_date is not null and local_now <= (deadline_date::timestamp + interval '9 hours');
end $$;

create or replace function public.sales_entry_write_audit(
  p_report_id uuid,p_action text,p_note text default '',p_before jsonb default null,p_after jsonb default null
) returns void language plpgsql security definer set search_path=public as $$
declare emp text; role_name text;
begin
  select employee_code into emp from public.user_profiles where user_id=auth.uid();
  role_name:=public.sales_entry_actor_role();
  insert into public.sales_entry_workflow_events(report_id,action,actor_user_id,actor_employee_id,actor_role,note,before_data,after_data)
  values(p_report_id,p_action,auth.uid(),emp,coalesce(role_name,''),coalesce(p_note,''),p_before,p_after);
  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(auth.uid(),'sales_entry_reports',p_report_id::text,p_action,p_before,
    jsonb_build_object('note',coalesce(p_note,''),'after',p_after));
end $$;

-- One report batch per SO per reporting date. The actor may be the SO, assigned ASM or assigned RSM.
create or replace function public.sales_entry_submit(
  p_so_unit_id uuid,p_report_date date,p_lines jsonb,p_entry_reason text default ''
) returns uuid language plpgsql security definer set search_path=public as $$
declare report_id uuid; actor_role text; existing_id uuid; item jsonb; before_json jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.sales_entry_can_act_for_so(p_so_unit_id) then raise exception 'You are not authorized for this SO'; end if;
  actor_role:=public.sales_entry_actor_role();
  if actor_role<>'so' and nullif(trim(p_entry_reason),'') is null then
    raise exception 'Delegated entry reason is required';
  end if;
  if not public.sales_entry_date_is_open(p_report_date,false) then
    raise exception 'This reporting date is locked or outside the submission window';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 then
    raise exception 'At least one SKU line is required';
  end if;
  select id into existing_id from public.sales_entry_reports where so_unit_id=p_so_unit_id and report_date=p_report_date;
  if existing_id is not null then raise exception 'A report already exists for this SO and reporting date'; end if;
  insert into public.sales_entry_reports(so_unit_id,report_date,entered_by,entry_reason)
  values(p_so_unit_id,p_report_date,auth.uid(),coalesce(p_entry_reason,'')) returning id into report_id;
  for item in select value from jsonb_array_elements(p_lines) loop
    if not exists(select 1 from public.sku_items s where s.id=(item->>'sku_id')::uuid and s.is_active) then
      raise exception 'Invalid or inactive SKU in entry';
    end if;
    insert into public.sales_entry_lines(report_id,sku_id,order_qty,order_value,ims_qty,ims_value)
    values(report_id,(item->>'sku_id')::uuid,
      coalesce((item->>'order_qty')::numeric,0),coalesce((item->>'order_value')::numeric,0),
      coalesce((item->>'ims_qty')::numeric,0),coalesce((item->>'ims_value')::numeric,0));
  end loop;
  perform public.sales_entry_write_audit(report_id,'submitted',
    case when actor_role='so' then 'Submitted by SO' else 'Delegated entry: '||trim(p_entry_reason) end,
    null,jsonb_build_object('so_unit_id',p_so_unit_id,'report_date',p_report_date,'line_count',jsonb_array_length(p_lines)));
  return report_id;
end $$;

-- ASM or RSM can edit a pending report only inside their own assigned SO scope.
create or replace function public.sales_entry_edit(
  p_report_id uuid,p_lines jsonb,p_reason text
) returns void language plpgsql security definer set search_path=public as $$
declare r public.sales_entry_reports%rowtype; before_json jsonb; item jsonb;
begin
  select * into r from public.sales_entry_reports where id=p_report_id for update;
  if not found then raise exception 'Report not found'; end if;
  if r.status not in ('pending_approval','pending_correction') then raise exception 'Only pending reports can be edited'; end if;
  if public.sales_entry_actor_role() not in ('asm','rsm') or not public.sales_entry_can_act_for_so(r.so_unit_id) then
    raise exception 'Only the assigned ASM or RSM can edit this report';
  end if;
  if not public.sales_entry_date_is_open(r.report_date,true) then raise exception 'Existing-entry editing is locked for this date'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Edit reason is required'; end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.sku_id),'[]'::jsonb) into before_json
    from public.sales_entry_lines l where l.report_id=p_report_id;
  delete from public.sales_entry_lines where report_id=p_report_id;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 then raise exception 'At least one SKU line is required'; end if;
  for item in select value from jsonb_array_elements(p_lines) loop
    if not exists(select 1 from public.sku_items s where s.id=(item->>'sku_id')::uuid and s.is_active) then raise exception 'Invalid or inactive SKU'; end if;
    insert into public.sales_entry_lines(report_id,sku_id,order_qty,order_value,ims_qty,ims_value)
    values(p_report_id,(item->>'sku_id')::uuid,coalesce((item->>'order_qty')::numeric,0),
      coalesce((item->>'order_value')::numeric,0),coalesce((item->>'ims_qty')::numeric,0),coalesce((item->>'ims_value')::numeric,0));
  end loop;
  update public.sales_entry_reports set last_edited_by=auth.uid(),last_edited_at=now(),updated_at=now() where id=p_report_id;
  perform public.sales_entry_write_audit(p_report_id,'edited',p_reason,before_json,
    (select coalesce(jsonb_agg(to_jsonb(l) order by l.sku_id),'[]'::jsonb) from public.sales_entry_lines l where l.report_id=p_report_id));
end $$;

-- One successful approval by either assigned ASM or RSM closes the shared approval action atomically.
create or replace function public.sales_entry_approve(p_report_id uuid,p_note text default '')
returns void language plpgsql security definer set search_path=public as $$
declare r public.sales_entry_reports%rowtype;
begin
  select * into r from public.sales_entry_reports where id=p_report_id for update;
  if not found then raise exception 'Report not found'; end if;
  if r.status not in ('pending_approval','pending_correction') then raise exception 'This report is no longer pending approval'; end if;
  if public.sales_entry_actor_role() not in ('asm','rsm') or not public.sales_entry_can_act_for_so(r.so_unit_id) then
    raise exception 'Only the assigned ASM or RSM can approve this report';
  end if;
  update public.sales_entry_reports set status='approved',approved_by=auth.uid(),approved_at=now(),updated_at=now()
  where id=p_report_id and status in ('pending_approval','pending_correction');
  if not found then raise exception 'This report has already been approved or changed'; end if;
  perform public.sales_entry_write_audit(p_report_id,'approved',p_note,
    jsonb_build_object('status',r.status),jsonb_build_object('status','approved','approved_by',auth.uid(),'approved_at',now()));
end $$;

create or replace function public.sales_entry_delete(p_report_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare r public.sales_entry_reports%rowtype;
begin
  select * into r from public.sales_entry_reports where id=p_report_id for update;
  if not found then raise exception 'Report not found'; end if;
  if r.status not in ('pending_approval','pending_correction') then raise exception 'Only pending reports can be deleted'; end if;
  if public.sales_entry_actor_role() not in ('asm','rsm') or not public.sales_entry_can_act_for_so(r.so_unit_id) then
    raise exception 'Only the assigned ASM or RSM can delete this report';
  end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Delete reason is required'; end if;
  update public.sales_entry_reports set status='deleted',deleted_by=auth.uid(),deleted_at=now(),delete_reason=p_reason,updated_at=now() where id=p_report_id;
  perform public.sales_entry_write_audit(p_report_id,'deleted',p_reason,jsonb_build_object('status',r.status),jsonb_build_object('status','deleted'));
end $$;

-- Admin rollback restores the report to both approval inboxes; approved-only reports exclude it meanwhile.
create or replace function public.sales_entry_admin_rollback(p_report_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare r public.sales_entry_reports%rowtype;
begin
  if not public.sales_entry_is_admin() then raise exception 'Admin permission required'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Rollback reason is required'; end if;
  select * into r from public.sales_entry_reports where id=p_report_id for update;
  if not found or r.status<>'approved' then raise exception 'Only approved reports can be rolled back'; end if;
  update public.sales_entry_reports set status='pending_correction',rolled_back_by=auth.uid(),rolled_back_at=now(),
    rollback_reason=p_reason,approved_by=null,approved_at=null,updated_at=now() where id=p_report_id;
  perform public.sales_entry_write_audit(p_report_id,'rolled_back',p_reason,jsonb_build_object('status','approved'),
    jsonb_build_object('status','pending_correction'));
end $$;

-- Admin-managed calendar and independent date unlock switches.
create or replace function public.sales_entry_admin_set_calendar_day(p_date date,p_status text,p_note text default '')
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.sales_entry_is_admin() then raise exception 'Admin permission required'; end if;
  if p_status not in ('working_day','weekly_off','holiday') then raise exception 'Invalid calendar status'; end if;
  insert into public.sales_work_calendar(work_date,day_status,note,updated_by)
  values(p_date,p_status,coalesce(p_note,''),auth.uid())
  on conflict(work_date) do update set day_status=excluded.day_status,note=excluded.note,updated_by=auth.uid(),updated_at=now();
  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,new_data)
  values(auth.uid(),'sales_work_calendar',p_date::text,'calendar_updated',
    jsonb_build_object('day_status',p_status,'note',coalesce(p_note,'')));
end $$;


create or replace function public.sales_entry_admin_set_weekday_rule(p_day integer,p_status text,p_note text default '')
returns void language plpgsql security definer set search_path=public as $
begin
  if not public.sales_entry_is_admin() then raise exception 'Admin permission required'; end if;
  if p_day not between 0 and 6 then raise exception 'Weekday must be 0 (Sunday) through 6 (Saturday)'; end if;
  if p_status not in ('working_day','weekly_off') then raise exception 'Invalid recurring weekday status'; end if;
  insert into public.sales_work_calendar_rules(day_of_week,day_status,note,updated_by)
  values(p_day,p_status,coalesce(p_note,''),auth.uid())
  on conflict(day_of_week) do update set day_status=excluded.day_status,note=excluded.note,updated_by=auth.uid(),updated_at=now();
  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,new_data)
  values(auth.uid(),'sales_work_calendar_rules',p_day::text,'weekly_rule_updated',
    jsonb_build_object('day_status',p_status,'note',coalesce(p_note,'')));
end $;

create or replace function public.sales_entry_admin_set_date_unlock(
  p_date date,p_new_entry boolean,p_edit_existing boolean,p_reason text
) returns void language plpgsql security definer set search_path=public as $$
declare old_row public.sales_entry_date_unlocks%rowtype;
begin
  if not public.sales_entry_is_admin() then raise exception 'Admin permission required'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Unlock/lock reason is required'; end if;
  select * into old_row from public.sales_entry_date_unlocks where report_date=p_date for update;
  insert into public.sales_entry_date_unlocks(report_date,new_entry_unlocked,edit_existing_unlocked,reason,updated_by)
  values(p_date,p_new_entry,p_edit_existing,p_reason,auth.uid())
  on conflict(report_date) do update set new_entry_unlocked=excluded.new_entry_unlocked,
    edit_existing_unlocked=excluded.edit_existing_unlocked,reason=excluded.reason,updated_by=auth.uid(),updated_at=now();
  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(auth.uid(),'sales_entry_date_unlocks',p_date::text,
    case when p_new_entry or p_edit_existing then 'date_unlocked' else 'date_locked' end,
    to_jsonb(old_row),jsonb_build_object('new_entry_unlocked',p_new_entry,'edit_existing_unlocked',p_edit_existing,'reason',p_reason));
end $$;

-- National report source: approved records only. security_invoker preserves underlying RLS scope.
create or replace view public.sales_entry_approved_report
with (security_invoker = true) as
select r.id as report_id,r.report_date,r.so_unit_id,r.entered_by,r.entered_at,r.entry_reason,
       r.approved_by,r.approved_at,r.zone_unit_id,r.region_unit_id,r.area_unit_id,r.db_point_unit_id,
       l.sku_id,l.order_qty,l.order_value,l.ims_qty,l.ims_value
from public.sales_entry_reports r
join public.sales_entry_lines l on l.report_id=r.id
where r.status='approved';

-- Read-only access through scoped policies; all writes must use the checked RPCs above.
alter table public.sales_work_calendar enable row level security;
alter table public.sales_work_calendar_rules enable row level security;
alter table public.sales_entry_date_unlocks enable row level security;
alter table public.sales_entry_reports enable row level security;
alter table public.sales_entry_lines enable row level security;
alter table public.sales_entry_workflow_events enable row level security;

drop policy if exists "sales calendar rules readable to authenticated" on public.sales_work_calendar_rules;
create policy "sales calendar rules readable to authenticated" on public.sales_work_calendar_rules for select to authenticated using (true);
drop policy if exists "sales calendar readable to authenticated" on public.sales_work_calendar;
create policy "sales calendar readable to authenticated" on public.sales_work_calendar for select to authenticated using (true);
drop policy if exists "sales unlocks admin read" on public.sales_entry_date_unlocks;
create policy "sales unlocks admin read" on public.sales_entry_date_unlocks for select to authenticated using (public.sales_entry_is_admin());
drop policy if exists "sales reports scoped read" on public.sales_entry_reports;
create policy "sales reports scoped read" on public.sales_entry_reports for select to authenticated
using (public.sales_entry_can_act_for_so(so_unit_id) or public.sales_entry_is_admin());
drop policy if exists "sales lines scoped read" on public.sales_entry_lines;
create policy "sales lines scoped read" on public.sales_entry_lines for select to authenticated
using (exists(select 1 from public.sales_entry_reports r where r.id=report_id and
  (public.sales_entry_can_act_for_so(r.so_unit_id) or public.sales_entry_is_admin())));
drop policy if exists "sales events scoped read" on public.sales_entry_workflow_events;
create policy "sales events scoped read" on public.sales_entry_workflow_events for select to authenticated
using (exists(select 1 from public.sales_entry_reports r where r.id=report_id and
  (public.sales_entry_can_act_for_so(r.so_unit_id) or public.sales_entry_is_admin())));

revoke all on public.sales_work_calendar,public.sales_work_calendar_rules,public.sales_entry_date_unlocks,public.sales_entry_reports,
  public.sales_entry_lines,public.sales_entry_workflow_events from anon,authenticated;
grant select on public.sales_work_calendar,public.sales_work_calendar_rules,public.sales_entry_reports,public.sales_entry_lines,
  public.sales_entry_workflow_events to authenticated;
grant select on public.sales_entry_date_unlocks to authenticated;

revoke all on function public.sales_entry_actor_role() from public,anon,authenticated;
revoke all on function public.sales_entry_can_act_for_so(uuid) from public,anon;
revoke all on function public.sales_entry_is_admin() from public,anon;
revoke all on function public.sales_entry_next_workday(date) from public,anon,authenticated;
revoke all on function public.sales_entry_date_is_open(date,boolean) from public,anon,authenticated;
revoke all on function public.sales_entry_write_audit(uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.sales_entry_submit(uuid,date,jsonb,text) from public,anon;
revoke all on function public.sales_entry_edit(uuid,jsonb,text) from public,anon;
revoke all on function public.sales_entry_approve(uuid,text) from public,anon;
revoke all on function public.sales_entry_delete(uuid,text) from public,anon;
revoke all on function public.sales_entry_admin_rollback(uuid,text) from public,anon;
revoke all on function public.sales_entry_admin_set_calendar_day(date,text,text) from public,anon;
revoke all on function public.sales_entry_admin_set_date_unlock(date,boolean,boolean,text) from public,anon;
revoke all on function public.sales_entry_admin_set_weekday_rule(integer,text,text) from public,anon;
grant execute on function public.sales_entry_can_act_for_so(uuid) to authenticated;
grant execute on function public.sales_entry_is_admin() to authenticated;
grant execute on function public.sales_entry_submit(uuid,date,jsonb,text) to authenticated;
grant execute on function public.sales_entry_edit(uuid,jsonb,text) to authenticated;
grant execute on function public.sales_entry_approve(uuid,text) to authenticated;
grant execute on function public.sales_entry_delete(uuid,text) to authenticated;
grant execute on function public.sales_entry_admin_rollback(uuid,text) to authenticated;
grant execute on function public.sales_entry_admin_set_calendar_day(date,text,text) to authenticated;
grant execute on function public.sales_entry_admin_set_date_unlock(date,boolean,boolean,text) to authenticated;
grant execute on function public.sales_entry_admin_set_weekday_rule(integer,text,text) to authenticated;

comment on view public.sales_entry_approved_report is 'National reporting source; exposes only approved Sales/Order/IMS report lines and obeys underlying row-level security.';\ncomment on table public.sales_entry_reports is 'One shared Sales/Order/IMS report per SO and reporting date. Only approved rows belong in National reporting.';
comment on table public.sales_entry_workflow_events is 'Append-only workflow event history including actor identity, employee ID, role, timestamps and before/after snapshots.';
comment on function public.sales_entry_approve(uuid,text) is 'Atomic single approval by either the assigned ASM or RSM; row lock prevents duplicate approvals.';
comment on function public.sales_entry_admin_rollback(uuid,text) is 'Admin-only rollback from Approved to Pending Correction; preserves history and removes report from approved-only reporting.';
