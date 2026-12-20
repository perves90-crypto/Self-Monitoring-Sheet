-- A rollback must make the existing report editable for correction.
-- This does not unlock new submissions for the date and does not change org-scope checks.
create or replace function public.sales_entry_admin_rollback(
  p_report_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  r public.sales_entry_reports%rowtype;
  existing_unlock public.sales_entry_date_unlocks%rowtype;
begin
  if not public.sales_entry_is_admin() then
    raise exception 'Admin permission required';
  end if;
  if nullif(trim(p_reason),'') is null then
    raise exception 'Rollback reason is required';
  end if;

  select * into r
  from public.sales_entry_reports
  where id=p_report_id
  for update;

  if not found or r.status<>'approved' then
    raise exception 'Only approved reports can be rolled back';
  end if;

  -- Preserve the independent New Entry switch; only enable editing of existing entries.
  select * into existing_unlock
  from public.sales_entry_date_unlocks
  where report_date=r.report_date
  for update;

  insert into public.sales_entry_date_unlocks(
    report_date,new_entry_unlocked,edit_existing_unlocked,reason,updated_by
  )
  values(
    r.report_date,
    coalesce(existing_unlock.new_entry_unlocked,false),
    true,
    'Admin rollback correction: '||trim(p_reason),
    auth.uid()
  )
  on conflict(report_date) do update set
    edit_existing_unlocked=true,
    reason='Admin rollback correction: '||trim(p_reason),
    updated_by=auth.uid(),
    updated_at=now();

  update public.sales_entry_reports
  set status='pending_correction',
      rolled_back_by=auth.uid(),
      rolled_back_at=now(),
      rollback_reason=p_reason,
      approved_by=null,
      approved_at=null,
      updated_at=now()
  where id=p_report_id and status='approved';

  if not found then
    raise exception 'Report status changed during rollback';
  end if;

  perform public.sales_entry_write_audit(
    p_report_id,
    'rolled_back',
    p_reason,
    jsonb_build_object('status','approved'),
    jsonb_build_object(
      'status','pending_correction',
      'edit_existing_unlocked',true,
      'report_date',r.report_date
    )
  );

  insert into public.audit_log(
    actor_user_id,entity_table,entity_id,action,old_data,new_data
  )
  values(
    auth.uid(),
    'sales_entry_date_unlocks',
    r.report_date::text,
    'rollback_edit_unlocked',
    to_jsonb(existing_unlock),
    jsonb_build_object(
      'report_date',r.report_date,
      'new_entry_unlocked',coalesce(existing_unlock.new_entry_unlocked,false),
      'edit_existing_unlocked',true,
      'reason',p_reason
    )
  );
end;
$$;

revoke all on function public.sales_entry_admin_rollback(uuid,text) from public,anon;
grant execute on function public.sales_entry_admin_rollback(uuid,text) to authenticated;
