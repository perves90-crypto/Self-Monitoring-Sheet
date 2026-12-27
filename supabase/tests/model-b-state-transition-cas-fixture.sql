-- DISPOSABLE TEST FIXTURE ONLY. Never apply to a real Supabase project.
-- PostgreSQL-only state transition/CAS contract test. No Auth or app schema.
-- Run in a throwaway database with psql. Transaction is rolled back.

begin;

create temporary table mb_state_fixture (
  request_id uuid primary key,
  state text not null check (state in (
    'requested','code_reserved','auth_creation_pending','auth_outcome_unknown',
    'auth_created','db_provisioning_pending','db_failed_retryable',
    'completed','manual_review'
  )),
  state_version bigint not null default 0 check (state_version >= 0),
  reserved_login_code text,
  auth_user_id uuid,
  distributor_id uuid,
  completed_at timestamptz,
  check (
    (state = 'completed' and auth_user_id is not null and distributor_id is not null and completed_at is not null)
    or (state <> 'completed' and completed_at is null)
  ),
  unique (reserved_login_code),
  unique (auth_user_id),
  unique (distributor_id)
) on commit drop;

create or replace function pg_temp.transition_request(
  p_request_id uuid,
  p_expected_version bigint,
  p_next_state text,
  p_auth_user_id uuid default null,
  p_distributor_id uuid default null
) returns bigint
language plpgsql
as $$
declare
  v mb_state_fixture%rowtype;
  v_allowed boolean := false;
begin
  select * into v from mb_state_fixture
  where request_id = p_request_id
  for update;

  if not found then raise exception 'request not found'; end if;
  if v.state_version <> p_expected_version then
    raise exception 'stale state_version';
  end if;

  v_allowed :=
    (v.state = 'requested' and p_next_state = 'code_reserved') or
    (v.state = 'code_reserved' and p_next_state = 'auth_creation_pending') or
    (v.state = 'auth_creation_pending' and p_next_state in ('auth_outcome_unknown','auth_created')) or
    (v.state = 'auth_outcome_unknown' and p_next_state in ('auth_created','manual_review')) or
    (v.state = 'auth_created' and p_next_state = 'db_provisioning_pending') or
    (v.state = 'db_provisioning_pending' and p_next_state in ('db_failed_retryable','completed')) or
    (v.state = 'db_failed_retryable' and p_next_state = 'db_provisioning_pending');

  if not v_allowed then
    raise exception 'transition not allowed: % -> %', v.state, p_next_state;
  end if;

  -- Once assigned, identity bindings cannot be changed or cleared.
  if v.auth_user_id is not null and p_auth_user_id is distinct from v.auth_user_id then
    raise exception 'auth_user_id is immutable once bound';
  end if;
  if v.distributor_id is not null and p_distributor_id is distinct from v.distributor_id then
    raise exception 'distributor_id is immutable once bound';
  end if;

  update mb_state_fixture
  set state = p_next_state,
      state_version = state_version + 1,
      auth_user_id = coalesce(v.auth_user_id, p_auth_user_id),
      distributor_id = coalesce(v.distributor_id, p_distributor_id),
      completed_at = case when p_next_state = 'completed' then now() else null end
  where request_id = p_request_id;

  return v.state_version + 1;
end;
$$;

do $$
declare
  rid uuid := gen_random_uuid();
  version bigint;
  auth_id uuid := gen_random_uuid();
  dist_id uuid := gen_random_uuid();
begin
  insert into mb_state_fixture(request_id, state) values (rid, 'requested');

  version := pg_temp.transition_request(rid, 0, 'code_reserved');
  if version <> 1 then raise exception 'version did not increment'; end if;

  -- A stale caller must not be allowed to advance the state.
  begin
    perform pg_temp.transition_request(rid, 0, 'auth_creation_pending');
    raise exception 'stale version was accepted';
  exception when others then
    if sqlerrm <> 'stale state_version' then raise; end if;
  end;

  version := pg_temp.transition_request(rid, 1, 'auth_creation_pending');
  version := pg_temp.transition_request(rid, 2, 'auth_outcome_unknown');
  version := pg_temp.transition_request(rid, 3, 'auth_created', auth_id);
  version := pg_temp.transition_request(rid, 4, 'db_provisioning_pending', auth_id);

  -- A contradictory Auth identity must be rejected.
  begin
    perform pg_temp.transition_request(rid, 5, 'db_failed_retryable', gen_random_uuid());
    raise exception 'Auth identity replacement was accepted';
  exception when others then
    if sqlerrm <> 'auth_user_id is immutable once bound' then raise; end if;
  end;

  version := pg_temp.transition_request(rid, 5, 'db_failed_retryable', auth_id);
  version := pg_temp.transition_request(rid, 6, 'db_provisioning_pending', auth_id);
  version := pg_temp.transition_request(rid, 7, 'completed', auth_id, dist_id);

  if (select state_version from mb_state_fixture where request_id = rid) <> 8 then
    raise exception 'unexpected final state_version';
  end if;

  -- Terminal completed state cannot be reopened.
  begin
    perform pg_temp.transition_request(rid, 8, 'db_provisioning_pending', auth_id, dist_id);
    raise exception 'completed state was reopened';
  exception when others then
    if sqlerrm not like 'transition not allowed:%' then raise; end if;
  end;
end;
$$;

select request_id, state, state_version, auth_user_id, distributor_id, completed_at
from mb_state_fixture;

rollback;
