-- PRIMARY ORDER V3 — TWO-SESSION IDEMPOTENCY CONCURRENCY TEST
-- Disposable local PostgreSQL database only. Does not create Primary Orders:
-- V3 has no submit RPC. This proves one idempotency identity wins concurrent
-- INSERT attempts, not end-to-end duplicate Order prevention or RPC replay.
--
-- psql variables: run_id, session_id, company_id, concern_id, actor_user_id
-- idempotency_key is shared by both sessions and is derived from run_id.

\set ON_ERROR_STOP on

-- Register this session and commit so the peer can see the barrier participant.
insert into primary_v3_test_harness.concurrent_barrier(run_id, session_id)
values (:'run_id'::uuid, :'session_id');

select set_config('primary_test.run_id', :'run_id', false);

do $barrier$
declare participant_count integer; attempts integer := 0; test_run_id uuid;
begin
  test_run_id := current_setting('primary_test.run_id')::uuid;
  loop
    select count(*) into participant_count
      from primary_v3_test_harness.concurrent_barrier
     where run_id = test_run_id;
    exit when participant_count >= 2;
    attempts := attempts + 1;
    if attempts > 300 then
      raise exception 'Timed out waiting for second concurrent session';
    end if;
    perform pg_sleep(0.1);
  end loop;
end
$barrier$;

-- Both sessions execute this after the barrier. Unique identity is the
-- serialization point; ON CONFLICT must allow exactly one insertion.
with inserted as (
  insert into public.primary_order_idempotency
    (company_id, concern_id, actor_user_id, operation_key,
     idempotency_key, request_fingerprint)
  values
    (:'company_id'::uuid, :'concern_id'::uuid, :'actor_user_id'::uuid,
     'primary_order_submit_v1',
     'CONCURRENT-' || replace(:'run_id','-',''),
     repeat('e',64))
  on conflict (company_id, concern_id, actor_user_id, operation_key, idempotency_key)
  do nothing
  returning id
)
insert into primary_v3_test_harness.concurrent_results(run_id, session_id, won_insert)
select :'run_id'::uuid, :'session_id', exists(select 1 from inserted);

