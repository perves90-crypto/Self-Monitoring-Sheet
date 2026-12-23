-- Restrict the V5 atomic import RPC to signed-in clients only.
-- The function also enforces the active primary admin assignment internally.
revoke all on function public.admin_import_team_directory_v5(jsonb,jsonb) from public, anon;
grant execute on function public.admin_import_team_directory_v5(jsonb,jsonb) to authenticated;
