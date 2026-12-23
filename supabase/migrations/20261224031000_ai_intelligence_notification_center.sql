-- AI Intelligence & Smart Notification Center: secure multi-recipient foundation.
-- Notification delivery, reminder scheduling and analysis workers are added in later phases.

create table if not exists public.ai_notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  concern_id uuid not null references public.concerns(id) on delete restrict,
  source_key text not null,
  source_type text not null,
  category text not null,
  severity text not null default 'info' check (severity in ('info','important','critical')),
  title text not null,
  body text not null,
  observation jsonb not null default '{}'::jsonb,
  recommended_action jsonb not null default '{}'::jsonb,
  zone_unit_id uuid references public.org_units(id) on delete set null,
  division_unit_id uuid references public.org_units(id) on delete set null,
  region_unit_id uuid references public.org_units(id) on delete set null,
  area_unit_id uuid references public.org_units(id) on delete set null,
  db_point_unit_id uuid references public.org_units(id) on delete set null,
  sku_id uuid references public.sku_items(id) on delete set null,
  detected_at timestamptz not null default now(),
  occurred_at timestamptz,
  due_at timestamptz,
  dedupe_key text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (concern_id, source_key)
);

create index if not exists ai_notifications_concern_detected_idx
  on public.ai_notifications (concern_id, detected_at desc);
create index if not exists ai_notifications_scope_idx
  on public.ai_notifications (concern_id, region_unit_id, area_unit_id, db_point_unit_id, detected_at desc);
create index if not exists ai_notifications_dedupe_idx
  on public.ai_notifications (concern_id, dedupe_key) where dedupe_key is not null;

create table if not exists public.ai_notification_recipients (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.ai_notifications(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  recipient_role text not null,
  recipient_employee_id text,
  recipient_name text,
  recipient_mobile text,
  folder_path text[] not null default '{}',
  folder_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'unread'
    check (status in ('unread','read_comment_pending','acknowledged','action_in_progress','resolved','verified_closed','overdue','escalated')),
  read_at timestamptz,
  acknowledged_at timestamptz,
  comment_required boolean not null default true,
  action_due_at timestamptz,
  next_reminder_at timestamptz,
  last_reminder_at timestamptz,
  reminder_count integer not null default 0 check (reminder_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (notification_id, user_id)
);

create index if not exists ai_notification_recipients_user_status_idx
  on public.ai_notification_recipients (user_id, status, created_at desc);
create index if not exists ai_notification_recipients_notification_idx
  on public.ai_notification_recipients (notification_id);

create table if not exists public.ai_notification_comments (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.ai_notifications(id) on delete restrict,
  recipient_id uuid not null references public.ai_notification_recipients(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  action_type text not null default 'comment',
  comment text not null check (length(trim(comment)) > 0),
  next_followup_at timestamptz,
  attachment_refs jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ai_notification_comments_notification_idx
  on public.ai_notification_comments (notification_id, created_at);
create index if not exists ai_notification_comments_recipient_idx
  on public.ai_notification_comments (recipient_id, created_at);

create table if not exists public.ai_notification_events (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.ai_notifications(id) on delete restrict,
  recipient_id uuid references public.ai_notification_recipients(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  event_data jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

create index if not exists ai_notification_events_notification_idx
  on public.ai_notification_events (notification_id, occurred_at);
create index if not exists ai_notification_events_recipient_idx
  on public.ai_notification_events (recipient_id, occurred_at);

alter table public.ai_notifications enable row level security;
alter table public.ai_notification_recipients enable row level security;
alter table public.ai_notification_comments enable row level security;
alter table public.ai_notification_events enable row level security;

drop policy if exists "Recipients can read assigned AI notifications" on public.ai_notifications;
create policy "Recipients can read assigned AI notifications"
  on public.ai_notifications for select to authenticated
  using (exists (
    select 1 from public.ai_notification_recipients r
    where r.notification_id = ai_notifications.id and r.user_id = (select auth.uid())
  ));

drop policy if exists "Users can read their notification assignments" on public.ai_notification_recipients;
create policy "Users can read their notification assignments"
  on public.ai_notification_recipients for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Assigned recipients can read notification comments" on public.ai_notification_comments;
create policy "Assigned recipients can read notification comments"
  on public.ai_notification_comments for select to authenticated
  using (exists (
    select 1 from public.ai_notification_recipients r
    where r.notification_id = ai_notification_comments.notification_id
      and r.user_id = (select auth.uid())
  ));

drop policy if exists "Recipients can add their own notification comments" on public.ai_notification_comments;
create policy "Recipients can add their own notification comments"
  on public.ai_notification_comments for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.ai_notification_recipients r
      where r.id = ai_notification_comments.recipient_id
        and r.notification_id = ai_notification_comments.notification_id
        and r.user_id = (select auth.uid())
    )
  );

drop policy if exists "Assigned recipients can read notification audit events" on public.ai_notification_events;
create policy "Assigned recipients can read notification audit events"
  on public.ai_notification_events for select to authenticated
  using (exists (
    select 1 from public.ai_notification_recipients r
    where r.notification_id = ai_notification_events.notification_id
      and r.user_id = (select auth.uid())
  ));

revoke all on public.ai_notifications from anon, authenticated;
revoke all on public.ai_notification_recipients from anon, authenticated;
revoke all on public.ai_notification_comments from anon, authenticated;
revoke all on public.ai_notification_events from anon, authenticated;

grant select on public.ai_notifications to authenticated;
grant select on public.ai_notification_recipients to authenticated;
grant select, insert on public.ai_notification_comments to authenticated;
grant select on public.ai_notification_events to authenticated;

grant all on public.ai_notifications to service_role;
grant all on public.ai_notification_recipients to service_role;
grant all on public.ai_notification_comments to service_role;
grant all on public.ai_notification_events to service_role;

comment on table public.ai_notifications is 'Tenant/concern-scoped AI observations; one canonical record per source_key.';
comment on table public.ai_notification_recipients is 'Per-user delivery, folder hierarchy, read state and reminder schedule; each recipient has independent status.';
comment on table public.ai_notification_comments is 'Append-only user responses and action comments attached to a notification recipient.';
comment on table public.ai_notification_events is 'Append-only notification lifecycle audit events; writes reserved for trusted server-side workers.';
