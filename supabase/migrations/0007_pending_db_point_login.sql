-- Allow only active SO directory members awaiting DB Point assignment to authenticate
-- into a restricted Pending Assignment screen. This does not grant data access.
create or replace function public.is_my_pending_db_point_assignment()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_profiles p
    join public.team_directory d on d.employee_id = p.employee_code
    where p.user_id = auth.uid()
      and p.is_active = true
      and d.account_status = 'Active'
      and upper(trim(d.designation)) in ('SO', 'SALES OFFICER')
      and nullif(trim(d.db_point), '') is null
      and nullif(trim(d.region), '') is not null
      and nullif(trim(d.area), '') is not null
      and not exists (
        select 1 from public.user_scope_assignments a
        where a.user_id = p.user_id and a.is_active = true and a.is_primary = true
      )
  );
$$;

revoke all on function public.is_my_pending_db_point_assignment() from public, anon;
grant execute on function public.is_my_pending_db_point_assignment() to authenticated;
comment on function public.is_my_pending_db_point_assignment() is
  'Returns only whether the authenticated employee is an active SO with Region and Area but no DB Point and no active primary assignment; grants no organizational data access.';
