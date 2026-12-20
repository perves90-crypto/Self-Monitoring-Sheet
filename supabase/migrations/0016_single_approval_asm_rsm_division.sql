-- Extend the existing single-approval workflow to Division Managers.
-- One eligible manager (ASM, RSM, or Division Manager) may approve a report
-- when the SO belongs to that manager's assigned organizational scope.

create or replace function public.sales_entry_can_act_for_so(p_so_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_scope_assignments a
    where a.user_id = auth.uid()
      and a.is_active
      and a.is_primary
      and (
        (a.role = 'so' and a.org_unit_id = p_so_unit_id)
        or (
          a.role = 'asm'
          and public.org_unit_is_descendant(p_so_unit_id, a.org_unit_id)
        )
        or (
          a.role = 'rsm'
          and public.org_unit_is_descendant(p_so_unit_id, a.org_unit_id)
        )
        or (
          a.role = 'division_manager'
          and public.org_unit_is_descendant(p_so_unit_id, a.org_unit_id)
        )
      )
  );
$$;

create or replace function public.sales_entry_approve(
  p_report_id uuid,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.sales_entry_reports%rowtype;
  actor_role text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select *
  into r
  from public.sales_entry_reports
  where id = p_report_id
  for update;

  if not found then
    raise exception 'Report not found';
  end if;

  if r.status not in ('pending_approval', 'pending_correction') then
    raise exception 'This report is no longer pending approval';
  end if;

  actor_role := public.sales_entry_actor_role();

  if actor_role not in ('asm', 'rsm', 'division_manager')
     or not public.sales_entry_can_act_for_so(r.so_unit_id) then
    raise exception 'Only the assigned ASM, RSM, or Division Manager can approve this report';
  end if;

  update public.sales_entry_reports
  set status = 'approved',
      approved_by = auth.uid(),
      approved_at = now(),
      updated_at = now()
  where id = p_report_id
    and status in ('pending_approval', 'pending_correction');

  if not found then
    raise exception 'This report has already been approved or changed';
  end if;

  perform public.sales_entry_write_audit(
    p_report_id,
    'approved',
    coalesce(nullif(trim(p_note), ''), 'Approved by ' || actor_role),
    jsonb_build_object('status', r.status),
    jsonb_build_object(
      'status', 'approved',
      'approved_by', auth.uid(),
      'approved_at', now(),
      'approved_role', actor_role
    )
  );
end;
$$;

comment on function public.sales_entry_can_act_for_so(uuid) is
  'Allows an SO to access own report and assigned ASM, RSM, or Division Manager to access reports within their hierarchy scope.';
comment on function public.sales_entry_approve(uuid, text) is
  'Atomic single approval by one assigned ASM, RSM, or Division Manager. Row locking prevents duplicate approvals.';
