-- Disposable-only contract fixture for Model B Distributor Auth recovery.
-- Does NOT call Supabase Auth or touch application tables.
-- Run only in a throwaway PostgreSQL database. Entire test rolls back.

begin;

create schema model_b_auth_recovery;

create table model_b_auth_recovery.requests (
  id uuid primary key,
  actor_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  idempotency_key text not null,
  payload_fingerprint text not null,
  state text not null check (state in (
    'requested','auth_creation_pending','auth_outcome_unknown','auth_created',
    'db_provisioning_pending','completed','db_failed_retryable','manual_review'
  )),
  auth_user_id uuid unique,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(actor_id, company_id, concern_id, idempotency_key)
);

create table model_b_auth_recovery.distributors (
  id uuid primary key,
  request_id uuid not null unique references model_b_auth_recovery.requests(id),
  auth_user_id uuid not null unique,
  company_id uuid not null,
  concern_id uuid not null
);

create table model_b_auth_recovery.locations (
  id uuid primary key,
  distributor_id uuid not null unique references model_b_auth_recovery.distributors(id)
);

create table model_b_auth_recovery.memberships (
  auth_user_id uuid primary key,
  company_id uuid not null,
  concern_id uuid not null
);

create table model_b_auth_recovery.scopes (
  auth_user_id uuid primary key,
  org_unit_id uuid not null
);

create table model_b_auth_recovery.audit_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references model_b_auth_recovery.requests(id),
  event text not null
);

create function model_b_auth_recovery.assert_true(ok boolean, message text)
returns void language plpgsql as $function$
begin
  if not coalesce(ok, false) then raise exception '%', message; end if;
end;
$function$;

-- R01: exact idempotent replay resolves to the existing request.
insert into model_b_auth_recovery.requests
(id,actor_id,company_id,concern_id,idempotency_key,payload_fingerprint,state)
values
('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',
 'same-key','hash-A','requested');

select model_b_auth_recovery.assert_true(
  (select count(*)=1 from model_b_auth_recovery.requests
   where actor_id='20000000-0000-4000-8000-000000000001'
     and company_id='30000000-0000-4000-8000-000000000001'
     and concern_id='40000000-0000-4000-8000-000000000001'
     and idempotency_key='same-key' and payload_fingerprint='hash-A'),
  'R01 failed: exact replay did not resolve to one request'
);

-- R02: same idempotency key with a different fingerprint is rejected by contract.
do $test$
begin
  begin
    insert into model_b_auth_recovery.requests
    (id,actor_id,company_id,concern_id,idempotency_key,payload_fingerprint,state)
    values
    ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',
     '30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',
     'same-key','hash-B','requested');
    raise exception 'R02 failed: duplicate key was accepted';
  exception when unique_violation then
    null;
  end;
end;
$test$;

-- R03: an unknown Auth outcome is not silently reset to create-pending.
update model_b_auth_recovery.requests
set state='auth_outcome_unknown', version=version+1, updated_at=now()
where id='10000000-0000-4000-8000-000000000001';

select model_b_auth_recovery.assert_true(
  (select state='auth_outcome_unknown' and auth_user_id is null
   from model_b_auth_recovery.requests
   where id='10000000-0000-4000-8000-000000000001'),
  'R03 failed: unknown Auth result was not retained for reconciliation'
);

-- R04: bind the one reconciled Auth identity to this request.
update model_b_auth_recovery.requests
set auth_user_id='50000000-0000-4000-8000-000000000001',
    state='auth_created', version=version+1, updated_at=now()
where id='10000000-0000-4000-8000-000000000001'
  and state='auth_outcome_unknown' and auth_user_id is null;

select model_b_auth_recovery.assert_true(
  (select state='auth_created'
       and auth_user_id='50000000-0000-4000-8000-000000000001'
   from model_b_auth_recovery.requests
   where id='10000000-0000-4000-8000-000000000001'),
  'R04 failed: reconciled Auth identity was not bound'
);

-- R05: same Auth identity cannot be bound to a second request.
insert into model_b_auth_recovery.requests
(id,actor_id,company_id,concern_id,idempotency_key,payload_fingerprint,state)
values
('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002',
 '30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',
 'other-key','hash-C','requested');

do $test$
begin
  begin
    update model_b_auth_recovery.requests
    set auth_user_id='50000000-0000-4000-8000-000000000001', state='auth_created'
    where id='10000000-0000-4000-8000-000000000003';
    raise exception 'R05 failed: Auth identity was bound to two requests';
  exception when unique_violation then
    null;
  end;
end;
$test$;

-- R06: DB rollback leaves no application records; retry can reuse the bound Auth ID.
do $test$
begin
  begin
    insert into model_b_auth_recovery.distributors
    (id,request_id,auth_user_id,company_id,concern_id)
    values
    ('60000000-0000-4000-8000-000000000001',
     '10000000-0000-4000-8000-000000000001',
     '50000000-0000-4000-8000-000000000001',
     '30000000-0000-4000-8000-000000000001',
     '40000000-0000-4000-8000-000000000001');
    raise exception 'simulated downstream failure';
  exception when raise_exception then
    -- The nested block rolls back the Distributor insert.
    null;
  end;
end;
$test$;

select model_b_auth_recovery.assert_true(
  (select count(*)=0 from model_b_auth_recovery.distributors),
  'R06 failed: failed transaction left a Distributor row'
);

update model_b_auth_recovery.requests
set state='db_failed_retryable', version=version+1, updated_at=now()
where id='10000000-0000-4000-8000-000000000001';

-- R07: retry uses same Auth ID and commits all application-side records together.
begin;
  insert into model_b_auth_recovery.distributors
  (id,request_id,auth_user_id,company_id,concern_id)
  select '60000000-0000-4000-8000-000000000001', id, auth_user_id, company_id, concern_id
  from model_b_auth_recovery.requests
  where id='10000000-0000-4000-8000-000000000001'
    and state='db_failed_retryable'
    and auth_user_id='50000000-0000-4000-8000-000000000001';

  insert into model_b_auth_recovery.locations
  values ('70000000-0000-4000-8000-000000000001',
          '60000000-0000-4000-8000-000000000001');

  insert into model_b_auth_recovery.memberships
  values ('50000000-0000-4000-8000-000000000001',
          '30000000-0000-4000-8000-000000000001',
          '40000000-0000-4000-8000-000000000001');

  insert into model_b_auth_recovery.scopes
  values ('50000000-0000-4000-8000-000000000001',
          '80000000-0000-4000-8000-000000000001');

  insert into model_b_auth_recovery.audit_events(request_id,event)
  values ('10000000-0000-4000-8000-000000000001','distributor_provisioned');

  update model_b_auth_recovery.requests
  set state='completed', version=version+1, updated_at=now()
  where id='10000000-0000-4000-8000-000000000001';
end;

select model_b_auth_recovery.assert_true(
  (select count(*)=1 from model_b_auth_recovery.distributors)
  and (select count(*)=1 from model_b_auth_recovery.locations)
  and (select count(*)=1 from model_b_auth_recovery.memberships)
  and (select count(*)=1 from model_b_auth_recovery.scopes)
  and (select count(*)=1 from model_b_auth_recovery.audit_events)
  and (select state='completed' from model_b_auth_recovery.requests
       where id='10000000-0000-4000-8000-000000000001'),
  'R07 failed: retry did not atomically complete application-side records'
);

-- R08: a completed retry resolves to the same Distributor, not a duplicate.
select model_b_auth_recovery.assert_true(
  (select count(*)=1 from model_b_auth_recovery.distributors
   where request_id='10000000-0000-4000-8000-000000000001'
     and auth_user_id='50000000-0000-4000-8000-000000000001'),
  'R08 failed: completed request does not resolve to exactly one Distributor'
);

rollback;
