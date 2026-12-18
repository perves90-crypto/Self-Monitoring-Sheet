-- Security and submitted-history hardening.
-- Apply after 0002_db_point_integrity_and_snapshots.sql.

-- National Admin has company-wide reporting scope; System Admin remains technical/global.
create or replace function public.can_access_org_unit(target_unit_id uuid)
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
      and (
        a.role in ('system_admin', 'national_admin')
        or (
          a.org_unit_id is not null
          and public.org_unit_is_descendant(target_unit_id, a.org_unit_id)
        )
      )
  );
$$;

-- Once a sales entry has left draft, its SO identity must not be changed.
-- This prevents a later SO transfer from rewriting the historical ownership chain.
create or replace function public.prevent_submitted_sales_owner_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.entry_status <> 'draft'
     and new.so_unit_id is distinct from old.so_unit_id then
    raise exception 'SO ownership cannot be changed after a sales entry is submitted';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_submitted_sales_owner_change on public.daily_sales_entries;
create trigger trg_prevent_submitted_sales_owner_change
before update of so_unit_id on public.daily_sales_entries
for each row execute function public.prevent_submitted_sales_owner_change();

comment on function public.can_access_org_unit(uuid) is
  'RLS scope helper: System Admin and National Admin are global; other roles are restricted to their assigned organization subtree.';
comment on function public.prevent_submitted_sales_owner_change() is
  'Prevents changing the SO owner of non-draft sales records so submitted hierarchy snapshots remain historically accurate.';
