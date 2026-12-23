-- Read-only contract test for the automatic AI analyst producer.
-- Run after applying the matching migration in a non-production test project
-- or after production rollout. This file inserts no rows and changes no data.
do $$
begin
  if to_regclass('public.ai_analyst_source_status') is null then
    raise exception 'Missing ai_analyst_source_status';
  end if;
  if to_regprocedure('public.ai_notification_process_approved_report(uuid)') is null then
    raise exception 'Missing approved-report producer function';
  end if;
  if to_regprocedure('public.ai_notification_run_scheduled()') is null then
    raise exception 'Missing scheduled producer function';
  end if;
  if to_regprocedure('public.ai_notification_dispatch_internal(uuid)') is null then
    raise exception 'Missing trusted dispatch wrapper';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname='trg_ai_notification_on_report_approved'
      and tgrelid='public.sales_entry_reports'::regclass
      and not tgisinternal
  ) then
    raise exception 'Missing approved-report trigger';
  end if;
  if not exists (
    select 1 from cron.job
    where jobname='ai-notification-producer-15m'
      and schedule='*/15 * * * *'
      and active
  ) then
    raise exception 'Missing or inactive 15-minute producer schedule';
  end if;
  if to_regprocedure('public.ai_notification_process_stock_demand(text)') is null then
    raise exception 'Missing central Stock/Demand analyst processor';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname='trg_ai_notification_stock_snapshot_changed'
      and tgrelid='public.sku_stock_documents'::regclass and not tgisinternal
  ) then
    raise exception 'Missing stock snapshot automatic trigger';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname='trg_ai_notification_demand_changed'
      and tgrelid='public.supply_chain_demands'::regclass and not tgisinternal
  ) then
    raise exception 'Missing demand automatic trigger';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname='trg_ai_notification_demand_line_changed'
      and tgrelid='public.supply_chain_demand_lines'::regclass and not tgisinternal
  ) then
    raise exception 'Missing demand line automatic trigger';
  end if;
  if not (
    select relrowsecurity from pg_class
    where oid='public.ai_analyst_source_status'::regclass
  ) then
    raise exception 'Source readiness table must have RLS enabled';
  end if;
  if has_function_privilege('anon','public.ai_notification_process_stock_demand(text)','EXECUTE')
    or has_function_privilege('authenticated','public.ai_notification_process_stock_demand(text)','EXECUTE') then
    raise exception 'Untrusted roles must not execute the Stock/Demand producer directly';
  end if;
  if has_function_privilege('anon','public.ai_notification_process_approved_report(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.ai_notification_process_approved_report(uuid)','EXECUTE') then
    raise exception 'Untrusted roles must not execute the producer directly';
  end if;
  if has_function_privilege('anon','public.ai_notification_run_scheduled()','EXECUTE')
    or has_function_privilege('authenticated','public.ai_notification_run_scheduled()','EXECUTE') then
    raise exception 'Untrusted roles must not execute the scheduler directly';
  end if;
end;
$$;
