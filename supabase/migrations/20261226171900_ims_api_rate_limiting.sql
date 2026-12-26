-- Atomic server-side rate limiting for authenticated IMS API operations.
create table if not exists public.ims_api_rate_limits (
  bucket_key text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count>=0),
  updated_at timestamptz not null default now()
);
alter table public.ims_api_rate_limits enable row level security;
revoke all on public.ims_api_rate_limits from public,anon,authenticated,service_role;

create or replace function public.ims_consume_rate_limit(
  p_bucket_key text,p_limit integer,p_window_seconds integer
) returns table(allowed boolean,remaining integer,retry_after_seconds integer)
language plpgsql security definer set search_path=''
as $ims$
declare v_row public.ims_api_rate_limits%rowtype; v_allowed boolean; v_remaining integer; v_retry integer;
begin
  if length(trim(coalesce(p_bucket_key,'')))<3 or length(p_bucket_key)>200
    or p_limit<1 or p_limit>1000 or p_window_seconds<1 or p_window_seconds>3600 then
    raise exception 'Invalid rate-limit parameters.';
  end if;
  insert into public.ims_api_rate_limits(bucket_key,window_started_at,request_count,updated_at)
  values(p_bucket_key,now(),1,now())
  on conflict(bucket_key) do update set
    window_started_at=case
      when public.ims_api_rate_limits.window_started_at<=now()-make_interval(secs=>p_window_seconds) then now()
      else public.ims_api_rate_limits.window_started_at end,
    request_count=case
      when public.ims_api_rate_limits.window_started_at<=now()-make_interval(secs=>p_window_seconds) then 1
      else public.ims_api_rate_limits.request_count+1 end,
    updated_at=now()
  returning * into v_row;

  v_allowed:=v_row.request_count<=p_limit;
  v_remaining:=greatest(0,p_limit-v_row.request_count);
  v_retry:=case when v_allowed then 0 else greatest(1,ceil(extract(epoch from (
    v_row.window_started_at+make_interval(secs=>p_window_seconds)-now()
  )))::integer) end;
  return query select v_allowed,v_remaining,v_retry;
end;
$ims$;
revoke all on function public.ims_consume_rate_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.ims_consume_rate_limit(text,integer,integer) to service_role;

create index if not exists ims_api_rate_limits_updated_at_idx on public.ims_api_rate_limits(updated_at);

do $schedule$
declare v_job_id bigint;
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
   select jobid into v_job_id from cron.job where jobname='ims-api-rate-limit-cleanup-daily' limit 1;
   if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
   perform cron.schedule('ims-api-rate-limit-cleanup-daily','0 3 * * *',
     $$delete from public.ims_api_rate_limits where updated_at<now()-interval '1 day'$$);
 end if;
end;
$schedule$;
