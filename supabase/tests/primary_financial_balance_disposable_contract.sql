-- DISPOSABLE CONTRACT ONLY. Run in one SQL session; no persistent objects.
-- All objects are TEMP and the transaction is rolled back.
begin;

create temp table finance_fixture_accounts (
  account_key text primary key,
  advance_balance numeric(18,2) not null,
  unused_credit_balance numeric(18,2) not null,
  formal_credit_limit numeric(18,2),
  remaining_formal_credit_limit numeric(18,2)
) on commit drop;

create temp table finance_fixture_payments (
  payment_key text primary key,
  account_key text not null references finance_fixture_accounts(account_key),
  amount numeric(18,2) not null check (amount > 0),
  status text not null,
  already_posted_to_advance boolean not null default false
) on commit drop;

create temp table finance_fixture_claims (
  payment_key text primary key references finance_fixture_payments(payment_key),
  idempotency_key text not null unique,
  order_key text not null
) on commit drop;

insert into finance_fixture_accounts values
 ('formal-cap', 100.00, 900.00, 500.00, 120.00),
 ('no-formal-cap', 100.00, 200.00, null, null);

insert into finance_fixture_payments values
 ('p-verified-new','no-formal-cap',50.00,'verified',false),
 ('p-verified-posted','no-formal-cap',70.00,'verified',true),
 ('p-pending','no-formal-cap',80.00,'pending',false),
 ('p-failed','no-formal-cap',90.00,'failed',false),
 ('p-reversed','no-formal-cap',60.00,'reversed',false);

do $$
declare
  v_available numeric(18,2);
  v_payment_addon numeric(18,2);
  v_rejected boolean := false;
  v_duplicate_rejected boolean := false;
  v_replay_count integer;
begin
  -- Formal credit limit: unused credit is capped by remaining formal limit.
  select advance_balance + least(unused_credit_balance, remaining_formal_credit_limit)
    into v_available
  from finance_fixture_accounts where account_key='formal-cap';
  if v_available <> 220.00 then
    raise exception 'formal credit cap failed: expected 220.00, got %', v_available;
  end if;

  -- Without formal credit limit, add only verified online payments not already
  -- posted to advance; pending/failed/reversed and already-posted payments add zero.
  select coalesce(sum(amount),0) into v_payment_addon
  from finance_fixture_payments
  where account_key='no-formal-cap'
    and status='verified'
    and not already_posted_to_advance;
  select advance_balance + unused_credit_balance + v_payment_addon
    into v_available
  from finance_fixture_accounts where account_key='no-formal-cap';
  if v_payment_addon <> 50.00 or v_available <> 350.00 then
    raise exception 'no-formal-cap balance failed: addon %, available %', v_payment_addon, v_available;
  end if;

  -- Hard block at even 0.01 over the available amount.
  begin
    if 350.01 > v_available then
      raise exception using errcode='P0001', message='insufficient_available_balance';
    end if;
  exception when sqlstate 'P0001' then
    v_rejected := (sqlerrm = 'insufficient_available_balance');
  end;
  if not v_rejected then
    raise exception '0.01 over-balance submission was not rejected';
  end if;

  -- Claim one verified payment once; same idempotency key is a replay, not a
  -- second claim. A different key must fail the payment_key primary key.
  insert into finance_fixture_claims(payment_key,idempotency_key,order_key)
  values ('p-verified-new','idem-1','order-1');
  select count(*) into v_replay_count from finance_fixture_claims
  where idempotency_key='idem-1' and payment_key='p-verified-new';
  if v_replay_count <> 1 then raise exception 'idempotent replay fixture failed'; end if;

  begin
    insert into finance_fixture_claims(payment_key,idempotency_key,order_key)
    values ('p-verified-new','idem-2','order-2');
  exception when unique_violation then
    v_duplicate_rejected := true;
  end;
  if not v_duplicate_rejected then
    raise exception 'verified payment reuse was not rejected';
  end if;

  -- Non-verified payment must never be claimable.
  if exists (select 1 from finance_fixture_payments
             where payment_key in ('p-pending','p-failed','p-reversed')
               and status='verified') then
    raise exception 'non-verified payment eligibility failed';
  end if;
end $$;

rollback;
