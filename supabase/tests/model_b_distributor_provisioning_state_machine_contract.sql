-- MODEL B DISTRIBUTOR PROVISIONING STATE-MACHINE CONTRACT
-- Disposable PostgreSQL fixture only. Never apply to Supabase staging/Production.
-- Exercises compare-and-set transitions, Auth timeout recovery, and identity binding.
begin;
create schema model_b_provision_state_fixture;

create table model_b_provision_state_fixture.requests (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  idem_key text not null,
  fingerprint text not null,
  state text not null default 'requested' check (state in (
    'requested','code_reserved','auth_creation_pending','auth_outcome_unknown',
    'auth_created','db_provisioning_pending','db_failed_retryable','completed','manual_review'
  )),
  state_version bigint not null default 0 check (state_version >= 0),
  reserved_code text,
  auth_user_id uuid unique,
  distributor_id uuid unique,
  completed_at timestamptz,
  unique(actor_id,company_id,concern_id,idem_key),
  check ((state='completed' and auth_user_id is not null and distributor_id is not null and completed_at is not null)
      or (state<>'completed' and completed_at is null))
);

create function model_b_provision_state_fixture.transition(
  p_request uuid,p_expected_version bigint,p_next_state text
) returns bigint language plpgsql as $fn$
declare v model_b_provision_state_fixture.requests%rowtype;
declare v_allowed boolean := false;
begin
  select * into v from model_b_provision_state_fixture.requests where id=p_request for update;
  if not found then raise exception 'request_not_found'; end if;
  if v.state_version <> p_expected_version then raise exception 'stale_state_version'; end if;

  v_allowed := case v.state
    when 'requested' then p_next_state='code_reserved'
    when 'code_reserved' then p_next_state='auth_creation_pending'
    when 'auth_creation_pending' then p_next_state in ('auth_outcome_unknown','auth_created','manual_review')
    when 'auth_outcome_unknown' then p_next_state in ('auth_created','manual_review')
    when 'auth_created' then p_next_state='db_provisioning_pending'
    when 'db_provisioning_pending' then p_next_state in ('completed','db_failed_retryable','manual_review')
    when 'db_failed_retryable' then p_next_state in ('db_provisioning_pending','manual_review')
    else false
  end;
  if not v_allowed then raise exception 'invalid_state_transition'; end if;

  update model_b_provision_state_fixture.requests
  set state=p_next_state,state_version=state_version+1
  where id=p_request;
  return p_expected_version+1;
end $fn$;

create function model_b_provision_state_fixture.bind_auth_identity(
  p_request uuid,p_expected_version bigint,p_auth_user uuid
) returns bigint language plpgsql as $fn$
declare v model_b_provision_state_fixture.requests%rowtype;
begin
  if p_auth_user is null then raise exception 'auth_identity_required'; end if;
  select * into v from model_b_provision_state_fixture.requests where id=p_request for update;
  if not found then raise exception 'request_not_found'; end if;
  if v.state_version<>p_expected_version then raise exception 'stale_state_version'; end if;
  if v.state not in ('auth_creation_pending','auth_outcome_unknown') then
    raise exception 'auth_binding_not_allowed_in_state';
  end if;
  if v.auth_user_id is not null and v.auth_user_id<>p_auth_user then
    raise exception 'auth_identity_already_bound';
  end if;
  update model_b_provision_state_fixture.requests
  set auth_user_id=p_auth_user,state='auth_created',state_version=state_version+1
  where id=p_request;
  return p_expected_version+1;
end $fn$;

do $$
declare
  req uuid; actor uuid:=gen_random_uuid(); company uuid:=gen_random_uuid();
  concern uuid:=gen_random_uuid(); auth_id uuid:=gen_random_uuid();
  v bigint:=0; failed boolean;
begin
  insert into model_b_provision_state_fixture.requests(actor_id,company_id,concern_id,idem_key,fingerprint)
  values(actor,company,concern,'request-key-0001','sha256-fingerprint')
  returning id into req;

  -- S01: legal transitions advance version monotonically.
  v:=model_b_provision_state_fixture.transition(req,v,'code_reserved');
  v:=model_b_provision_state_fixture.transition(req,v,'auth_creation_pending');
  if v<>2 then raise exception 'S01 failed: version did not advance'; end if;

  -- S02: timeout is recorded as unknown; no direct second create transition exists.
  v:=model_b_provision_state_fixture.transition(req,v,'auth_outcome_unknown');
  failed:=false;
  begin
    perform model_b_provision_state_fixture.transition(req,v,'auth_creation_pending');
  exception when raise_exception then failed:=true;
  end;
  if not failed then raise exception 'S02 failed: blind Auth retry transition accepted'; end if;

  -- S03: reconciliation binds the exact discovered Auth identity once.
  v:=model_b_provision_state_fixture.bind_auth_identity(req,v,auth_id);
  if not exists(select 1 from model_b_provision_state_fixture.requests
    where id=req and state='auth_created' and auth_user_id=auth_id and state_version=v) then
    raise exception 'S03 failed: recovered Auth identity not bound'; end if;

  -- S04: stale version cannot overwrite a newer state.
  failed:=false;
  begin
    perform model_b_provision_state_fixture.transition(req,v-1,'db_provisioning_pending');
  exception when raise_exception then failed:=true;
  end;
  if not failed then raise exception 'S04 failed: stale compare-and-set accepted'; end if;

  -- S05: a request cannot bind a different Auth identity after recovery.
  failed:=false;
  begin
    perform model_b_provision_state_fixture.bind_auth_identity(req,v,gen_random_uuid());
  exception when raise_exception then failed:=true;
  end;
  if not failed then raise exception 'S05 failed: Auth identity replacement accepted'; end if;

  -- S06: continue only from the recorded Auth identity.
  v:=model_b_provision_state_fixture.transition(req,v,'db_provisioning_pending');
  if v<>5 then raise exception 'S06 failed: DB provisioning transition failed'; end if;
end $$;

rollback;
