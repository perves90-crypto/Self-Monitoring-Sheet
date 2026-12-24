-- Persist AI Business Intelligence reports per authenticated user, exact data snapshot, filters and language.
create table if not exists public.ai_business_report_cache (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cache_key text not null,
  language text not null check (language in ('en','bn')),
  analysis text not null,
  verified jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_business_report_cache_user_key_language unique (user_id, cache_key, language)
);

create index if not exists ai_business_report_cache_expiry_idx
  on public.ai_business_report_cache (expires_at);

alter table public.ai_business_report_cache enable row level security;

create policy "Users can read their own AI report cache"
  on public.ai_business_report_cache for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can insert their own AI report cache"
  on public.ai_business_report_cache for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users can update their own AI report cache"
  on public.ai_business_report_cache for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users can delete their own AI report cache"
  on public.ai_business_report_cache for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.ai_business_report_cache to authenticated;
