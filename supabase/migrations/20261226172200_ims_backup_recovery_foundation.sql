-- IMS Backup & Recovery metadata, private storage and immutable audit foundation.
create table if not exists public.ims_backup_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  timezone text not null default 'Asia/Dhaka' check (timezone='Asia/Dhaka'),
  daily_backup_time time not null default '00:00',
  encryption_algorithm text not null default 'AES-256-GCM' check (encryption_algorithm='AES-256-GCM'),
  checksum_algorithm text not null default 'SHA-256' check (checksum_algorithm='SHA-256'),
  daily_retention_days smallint not null default 30 check (daily_retention_days between 1 and 365),
  monthly_retention_count smallint not null default 12 check (monthly_retention_count between 1 and 60),
  yearly_retention_count smallint not null default 3 check (yearly_retention_count between 1 and 20),
  primary_destination text not null default 'supabase_private',
  secondary_destinations text[] not null default array['google_drive','cloudflare_r2'],
  retry_limit smallint not null default 5 check (retry_limit between 1 and 20),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.ims_backup_settings(id) values(true) on conflict(id) do nothing;

create table if not exists public.ims_backup_runs (
  id uuid primary key default gen_random_uuid(),
  backup_date date not null,
  status text not null default 'queued' check (status in ('queued','running','partial','completed','failed','restore_previewed','restored')),
  backup_kind text not null default 'daily' check (backup_kind in ('daily','monthly','yearly','manual')),
  format text not null default 'encrypted_json_bundle',
  encryption_algorithm text not null default 'AES-256-GCM',
  checksum_algorithm text not null default 'SHA-256',
  checksum_hex text,
  encrypted_size_bytes bigint,
  row_counts jsonb not null default '{}'::jsonb,
  destinations jsonb not null default '{}'::jsonb,
  retry_count smallint not null default 0,
  last_error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(backup_date,backup_kind,created_at)
);
alter table public.ims_backup_runs drop constraint if exists ims_backup_runs_status_check;
alter table public.ims_backup_runs add constraint ims_backup_runs_status_check
  check (status in ('queued','running','partial','completed','failed','restore_previewed','restored','pruned'));
create unique index if not exists ims_backup_runs_one_daily_per_date_idx
  on public.ims_backup_runs(backup_date)
  where backup_kind='daily' and status not in ('failed','pruned');
create index if not exists ims_backup_runs_date_idx on public.ims_backup_runs(backup_date desc,created_at desc);
create index if not exists ims_backup_runs_status_idx on public.ims_backup_runs(status,created_at desc);

create table if not exists public.ims_backup_alerts (
  id uuid primary key default gen_random_uuid(),
  backup_run_id uuid references public.ims_backup_runs(id) on delete restrict,
  recipient_user_id uuid references auth.users(id) on delete set null,
  severity text not null default 'high' check (severity in ('warning','high','critical')),
  title text not null,
  message text not null,
  status text not null default 'new' check (status in ('new','acknowledged','resolved')),
  created_at timestamptz not null default now(),
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz
);
create index if not exists ims_backup_alerts_recipient_idx on public.ims_backup_alerts(recipient_user_id,status,created_at desc);

create table if not exists public.ims_backup_audit_events (
  id uuid primary key default gen_random_uuid(),
  backup_run_id uuid references public.ims_backup_runs(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_type text not null check (actor_type in ('admin','system','scheduler')),
  action text not null check (action in ('backup_started','backup_destination_uploaded','backup_failed','backup_completed','backup_downloaded','restore_previewed','restore_started','restore_completed','restore_failed','retention_pruned','settings_changed')),
  destination text,
  reason text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.ims_backup_audit_events drop constraint if exists ims_backup_audit_events_action_check;
alter table public.ims_backup_audit_events add constraint ims_backup_audit_events_action_check
  check (action in ('backup_started','backup_destination_uploaded','backup_failed','backup_completed','backup_downloaded','restore_previewed','restore_started','restore_completed','restore_failed','retention_pruned','settings_changed','backup_alert_acknowledged'));
create index if not exists ims_backup_audit_events_run_idx on public.ims_backup_audit_events(backup_run_id,created_at);

alter table public.ims_backup_settings enable row level security;
alter table public.ims_backup_runs enable row level security;
alter table public.ims_backup_audit_events enable row level security;
alter table public.ims_backup_alerts enable row level security;
revoke all on public.ims_backup_settings,public.ims_backup_runs,public.ims_backup_audit_events,public.ims_backup_alerts from anon,authenticated;
grant select,insert,update on public.ims_backup_settings,public.ims_backup_runs to service_role;
grant select,insert on public.ims_backup_audit_events to service_role;
grant select,insert,update on public.ims_backup_alerts to service_role;

create or replace function public.ims_prevent_backup_audit_mutation()
returns trigger language plpgsql set search_path=''
as $ims$
begin
  raise exception 'IMS backup audit history is append-only.';
end;
$ims$;
drop trigger if exists ims_backup_audit_no_update on public.ims_backup_audit_events;
create trigger ims_backup_audit_no_update before update or delete on public.ims_backup_audit_events
for each row execute function public.ims_prevent_backup_audit_mutation();
revoke all on function public.ims_prevent_backup_audit_mutation() from public,anon,authenticated;

create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('ims-backups','ims-backups',false,524288000,array['application/octet-stream','application/json'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
