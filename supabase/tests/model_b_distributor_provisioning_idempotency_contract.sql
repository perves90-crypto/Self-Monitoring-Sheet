-- MODEL B DISTRIBUTOR PROVISIONING IDEMPOTENCY CONTRACT
-- Disposable PostgreSQL fixture only; not an application RPC or migration.
-- Demonstrates database-level uniqueness, payload binding, retry replay and rollback.
begin;
create schema model_b_provision_fixture;

create table model_b_provision_fixture.provisioning_requests (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  idempotency_key text not null check(length(trim(idempotency_key)) between 8 and 200),
  request_fingerprint text not null,
  state text not null check(state in ('pending_auth','ready_to_commit','completed','auth_failed','db_failed')),
  distributor_id uuid,
  location_id uuid,
  response_snapshot jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(actor_user_id,company_id,concern_id,idempotency_key),
  check (
    (state='completed' and distributor_id is not null and location_id is not null and response_snapshot is not null)
    or state<>'completed'
  )
);

create table model_b_provision_fixture.distributors (
  id uuid primary key default gen_random_uuid(),
  provisioning_request_id uuid not null unique
    references model_b_provision_fixture.provisioning_requests(id),
  auth_user_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  external_code text not null,
  unique(company_id,concern_id,external_code)
);
create table model_b_provision_fixture.locations (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null unique
    references model_b_provision_fixture.distributors(id),
  company_id uuid not null,
  concern_id uuid not null
);

create function model_b_provision_fixture.claim_request(
  p_actor uuid,p_company uuid,p_concern uuid,p_key text,p_fingerprint text
) returns table(request_id uuid,is_replay boolean,current_state text)
language plpgsql as $fn$
declare v_row model_b_provision_fixture.provisioning_requests%rowtype;
        v_inserted integer;
begin
  if p_actor is null or p_company is null or p_concern is null
     or p_key is null or length(trim(p_key)) < 8
     or p_fingerprint is null or length(trim(p_fingerprint))=0 then
    raise exception 'Actor, tenant, idempotency key and fingerprint are required';
  end if;

  insert into model_b_provision_fixture.provisioning_requests(
    actor_user_id,company_id,concern_id,idempotency_key,request_fingerprint,state
  ) values(p_actor,p_company,p_concern,p_key,p_fingerprint,'pending_auth')
  on conflict(actor_user_id,company_id,concern_id,idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  select * into v_row
  from model_b_provision_fixture.provisioning_requests r
  where r.actor_user_id=p_actor and r.company_id=p_company
    and r.concern_id=p_concern and r.idempotency_key=p_key
  for update;

  if v_row.request_fingerprint <> p_fingerprint then
    raise exception 'Idempotency key was already used with a different payload';
  end if;

  return query select v_row.id,(v_inserted=0),v_row.state;
end $fn$;

create function model_b_provision_fixture.complete_request(
  p_request uuid,p_auth_user uuid,p_external_code text
) returns uuid language plpgsql as $fn$
declare v_req model_b_provision_fixture.provisioning_requests%rowtype;
declare v_dist uuid; v_loc uuid;
begin
  select * into v_req from model_b_provision_fixture.provisioning_requests
    where id=p_request for update;
  if not found then raise exception 'Provisioning request not found'; end if;
  if v_req.state='completed' then return v_req.distributor_id; end if;
  if v_req.state not in ('pending_auth','ready_to_commit') then
    raise exception 'Provisioning request is not eligible for completion';
  end if;
  if p_auth_user is null or p_external_code is null or trim(p_external_code)='' then
    raise exception 'Verified Auth user and Distributor code are required';
  end if;

  insert into model_b_provision_fixture.distributors(
    provisioning_request_id,auth_user_id,company_id,concern_id,external_code
  ) values(p_request,p_auth_user,v_req.company_id,v_req.concern_id,p_external_code)
  returning id into v_dist;

  insert into model_b_provision_fixture.locations(distributor_id,company_id,concern_id)
  values(v_dist,v_req.company_id,v_req.concern_id) returning id into v_loc;

  update model_b_provision_fixture.provisioning_requests
  set state='completed',distributor_id=v_dist,location_id=v_loc,
      response_snapshot=jsonb_build_object('distributor_id',v_dist,'location_id',v_loc),
      updated_at=now()
  where id=p_request;
  return v_dist;
end $fn$;

do $$
declare
  actor_id uuid:=gen_random_uuid();
  company_id uuid:=gen_random_uuid();
  concern_id uuid:=gen_random_uuid();
  auth_id uuid:=gen_random_uuid();
  req1 uuid; req2 uuid; dist1 uuid; dist2 uuid;
  replay boolean; state_now text; failed boolean;
  count_dist integer; count_loc integer;
begin
  -- P01: first request claims a stable idempotency key.
  select request_id,is_replay,current_state into req1,replay,state_now
  from model_b_provision_fixture.claim_request(actor_id,company_id,concern_id,'db-create-2026-01','payload-v1');
  if replay or state_now<>'pending_auth' then
    raise exception 'P01 failed: first claim was not new';
  end if;

  -- P02: exact retry resolves to the same request row.
  select request_id,is_replay,current_state into req2,replay,state_now
  from model_b_provision_fixture.claim_request(actor_id,company_id,concern_id,'db-create-2026-01','payload-v1');
  if req2<>req1 or not replay then
    raise exception 'P02 failed: retry did not resolve to original request';
  end if;

  -- P03: key reuse with a different payload is rejected.
  failed:=false;
  begin
    perform * from model_b_provision_fixture.claim_request(actor_id,company_id,concern_id,'db-create-2026-01','payload-v2');
  exception when raise_exception then failed:=true;
  end;
  if not failed then raise exception 'P03 failed: changed payload reused same key'; end if;

  -- P04: completion atomically creates one Distributor, one Location and response snapshot.
  dist1:=model_b_provision_fixture.complete_request(req1,auth_id,'DB-1001');
  dist2:=model_b_provision_fixture.complete_request(req1,auth_id,'DB-1001');
  if dist1<>dist2 then raise exception 'P04 failed: completed retry returned a different Distributor'; end if;
  select count(*) into count_dist from model_b_provision_fixture.distributors
    where provisioning_request_id=req1;
  select count(*) into count_loc from model_b_provision_fixture.locations
    where distributor_id=dist1;
  if count_dist<>1 or count_loc<>1 then
    raise exception 'P04 failed: retry created duplicate Distributor or Location';
  end if;

  -- P05: completed request keeps a stable response snapshot.
  if not exists(select 1 from model_b_provision_fixture.provisioning_requests
    where id=req1 and state='completed'
      and response_snapshot->>'distributor_id'=dist1::text) then
    raise exception 'P05 failed: completed response snapshot missing or inconsistent';
  end if;

  -- P06: same key in a different tenant is a separate idempotency namespace.
  select request_id into req2
  from model_b_provision_fixture.claim_request(actor_id,gen_random_uuid(),gen_random_uuid(),'db-create-2026-01','payload-v1');
  if req2=req1 then raise exception 'P06 failed: different tenant shared request identity'; end if;

  -- P07: malformed/short idempotency keys fail closed.
  failed:=false;
  begin
    perform * from model_b_provision_fixture.claim_request(actor_id,company_id,concern_id,'x','payload-v1');
  exception when raise_exception or check_violation then failed:=true;
  end;
  if not failed then raise exception 'P07 failed: short idempotency key accepted'; end if;
end $$;

rollback;
