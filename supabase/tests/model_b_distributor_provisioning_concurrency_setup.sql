-- Disposable-only setup for two-session Distributor provisioning race tests.
-- Run ONLY in a throwaway PostgreSQL database. This script commits fixture objects.
-- Cleanup: DROP SCHEMA model_b_provision_concurrency CASCADE;
begin;
drop schema if exists model_b_provision_concurrency cascade;
create schema model_b_provision_concurrency;

create table model_b_provision_concurrency.requests (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  idem_key text not null,
  fingerprint text not null,
  state text not null default 'pending' check(state in ('pending','completed')),
  distributor_id uuid,
  unique(actor_id,company_id,concern_id,idem_key)
);
create table model_b_provision_concurrency.distributors (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references model_b_provision_concurrency.requests(id)
);
create table model_b_provision_concurrency.locations (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null unique references model_b_provision_concurrency.distributors(id)
);

create function model_b_provision_concurrency.claim(
  p_actor uuid,p_company uuid,p_concern uuid,p_key text,p_fingerprint text
) returns uuid language plpgsql as $fn$
declare v_id uuid; v_fingerprint text;
begin
  if p_key is null or length(trim(p_key)) < 8 then
    raise exception 'Invalid idempotency key';
  end if;
  insert into model_b_provision_concurrency.requests(actor_id,company_id,concern_id,idem_key,fingerprint)
  values(p_actor,p_company,p_concern,p_key,p_fingerprint)
  on conflict(actor_id,company_id,concern_id,idem_key) do nothing;
  select id,fingerprint into v_id,v_fingerprint
  from model_b_provision_concurrency.requests
  where actor_id=p_actor and company_id=p_company and concern_id=p_concern and idem_key=p_key
  for update;
  if v_fingerprint<>p_fingerprint then
    raise exception 'Idempotency key payload conflict';
  end if;
  return v_id;
end $fn$;

create function model_b_provision_concurrency.complete(p_request uuid)
returns uuid language plpgsql as $fn$
declare v_state text; v_dist uuid;
begin
  select state,distributor_id into v_state,v_dist
  from model_b_provision_concurrency.requests where id=p_request for update;
  if not found then raise exception 'Request not found'; end if;
  if v_state='completed' then return v_dist; end if;
  insert into model_b_provision_concurrency.distributors(request_id) values(p_request)
  returning id into v_dist;
  insert into model_b_provision_concurrency.locations(distributor_id) values(v_dist);
  update model_b_provision_concurrency.requests
  set state='completed',distributor_id=v_dist where id=p_request;
  return v_dist;
end $fn$;
commit;

-- Stable shared identifiers for repeatable concurrent-session commands.
create table if not exists model_b_provision_concurrency.test_ids (
  label text primary key, value uuid not null
);
insert into model_b_provision_concurrency.test_ids(label,value) values
 ('actor', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('company','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
 ('concern','cccccccc-cccc-4ccc-8ccc-cccccccccccc')
on conflict(label) do nothing;
