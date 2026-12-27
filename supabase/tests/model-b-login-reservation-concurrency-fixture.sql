-- DISPOSABLE TEST FIXTURE ONLY. Never apply to a real project.
-- Run in a throwaway PostgreSQL database with psql.
-- All objects are TEMP and the transaction is rolled back.
-- This validates reservation logic shape; it does not test Supabase Auth or the live app schema.

begin;

create temporary table mb_allocator (
  singleton boolean primary key default true check (singleton),
  next_code bigint not null check (next_code between 100000 and 999999999999999999999999999999)
) on commit drop;

insert into mb_allocator(singleton, next_code) values (true, 100000);

create temporary table mb_requests (
  actor_id text not null,
  company_id text not null,
  concern_id text not null,
  idempotency_key text not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  reserved_login_code text not null unique,
  primary key(actor_id, company_id, concern_id, idempotency_key)
) on commit drop;

create or replace function pg_temp.reserve_login_code(
  p_actor_id text,
  p_company_id text,
  p_concern_id text,
  p_idempotency_key text,
  p_payload_sha256 text
) returns text
language plpgsql
as $$
declare
  v_existing mb_requests%rowtype;
  v_code text;
  v_next bigint;
begin
  if p_idempotency_key is null or length(p_idempotency_key) not between 16 and 160 then
    raise exception 'invalid idempotency key';
  end if;
  if p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid payload hash';
  end if;

  select * into v_existing
  from mb_requests
  where actor_id = p_actor_id and company_id = p_company_id
    and concern_id = p_concern_id and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.payload_sha256 <> p_payload_sha256 then
      raise exception 'idempotency key reused with different payload';
    end if;
    return v_existing.reserved_login_code;
  end if;

  -- One allocator-row lock serializes distinct requests across sessions.
  select next_code into v_next from mb_allocator
  where singleton = true for update;

  -- Recheck after acquiring the lock: another session may have inserted this
  -- same idempotency key while this session waited for the allocator row.
  select * into v_existing
  from mb_requests
  where actor_id = p_actor_id and company_id = p_company_id
    and concern_id = p_concern_id and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.payload_sha256 <> p_payload_sha256 then
      raise exception 'idempotency key reused with different payload';
    end if;
    return v_existing.reserved_login_code;
  end if;

  v_code := v_next::text;
  insert into mb_requests(actor_id, company_id, concern_id, idempotency_key, payload_sha256, reserved_login_code)
  values (p_actor_id, p_company_id, p_concern_id, p_idempotency_key, p_payload_sha256, v_code);

  update mb_allocator set next_code = next_code + 1 where singleton = true;
  return v_code;
end;
$$;

do $$
declare
  a text;
  replay text;
  b text;
begin
  a := pg_temp.reserve_login_code('actor-1','company-1','concern-1','request-key-000001','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  replay := pg_temp.reserve_login_code('actor-1','company-1','concern-1','request-key-000001','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  b := pg_temp.reserve_login_code('actor-1','company-1','concern-1','request-key-000002','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');

  if a <> replay then raise exception 'same request replay allocated a different code'; end if;
  if a = b then raise exception 'distinct requests received the same code'; end if;
  if (select count(*) from mb_requests) <> 2 then raise exception 'unexpected request row count'; end if;

  begin
    perform pg_temp.reserve_login_code('actor-1','company-1','concern-1','request-key-000001','cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc');
    raise exception 'payload mismatch was not rejected';
  exception when others then
    if sqlerrm not like 'idempotency key reused with different payload' then raise; end if;
  end;
end;
$$;

-- Inspect fixture assertions before rollback.
select actor_id, company_id, concern_id, idempotency_key, reserved_login_code
from mb_requests order by reserved_login_code;

rollback;
