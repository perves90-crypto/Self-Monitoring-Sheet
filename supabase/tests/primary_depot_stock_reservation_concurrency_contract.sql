-- Disposable reference contract for Primary Demand Depot stock reservations.
-- IMPORTANT: This is an isolated TEMP-table harness, NOT a production migration,
-- NOT a test of deployed RPCs, and NOT permission to enable Primary reservations.
-- Run in one disposable Supabase SQL Editor session. The transaction always rolls back.
begin;

create temp table pd_stock_batch (
  batch_id uuid primary key,
  depot_id uuid not null,
  sku_id uuid not null,
  on_hand numeric(18,3) not null check (on_hand >= 0),
  source_reserved numeric(18,3) not null default 0 check (source_reserved >= 0),
  primary_reserved numeric(18,3) not null default 0 check (primary_reserved >= 0),
  check (source_reserved + primary_reserved <= on_hand)
) on commit drop;

create temp table pd_reservation (
  event_key text primary key,
  batch_id uuid not null references pd_stock_batch(batch_id),
  quantity numeric(18,3) not null check (quantity > 0),
  created_at timestamptz not null default now()
) on commit drop;

create temp table pd_stock_ledger (
  event_key text primary key,
  batch_id uuid not null,
  movement_type text not null check (movement_type in ('PRIMARY_RESERVATION','PRIMARY_RELEASE')),
  quantity_delta numeric(18,3) not null,
  previous_primary_reserved numeric(18,3) not null,
  new_primary_reserved numeric(18,3) not null,
  created_at timestamptz not null default now()
) on commit drop;

create function pg_temp.pd_try_reserve(p_event_key text, p_batch_id uuid, p_qty numeric)
returns text
language plpgsql
as $fn$
declare
  b pd_stock_batch%rowtype;
  existing pd_reservation%rowtype;
  available numeric(18,3);
begin
  if nullif(btrim(p_event_key),'') is null or p_qty is null or p_qty <= 0
     or p_qty <> round(p_qty,3) then
    raise exception 'invalid reservation request';
  end if;

  select * into b from pd_stock_batch where batch_id=p_batch_id for update;
  if not found then raise exception 'batch not found'; end if;

  select * into existing from pd_reservation where event_key=p_event_key;
  if found then
    if existing.batch_id=p_batch_id and existing.quantity=p_qty then
      return 'IDEMPOTENT_REPLAY';
    end if;
    raise exception 'idempotency key payload conflict';
  end if;

  available := b.on_hand - b.source_reserved - b.primary_reserved;
  if p_qty > available then
    raise exception 'insufficient available stock';
  end if;

  update pd_stock_batch
    set primary_reserved=primary_reserved+p_qty
    where batch_id=p_batch_id;

  insert into pd_reservation(event_key,batch_id,quantity)
    values(p_event_key,p_batch_id,p_qty);

  insert into pd_stock_ledger(event_key,batch_id,movement_type,quantity_delta,
      previous_primary_reserved,new_primary_reserved)
    values(p_event_key,p_batch_id,'PRIMARY_RESERVATION',p_qty,
      b.primary_reserved,b.primary_reserved+p_qty);

  return 'RESERVED';
end;
$fn$;

do $test$
declare
  batch uuid := '11111111-1111-4111-8111-111111111111';
  result text;
  v_reserved numeric(18,3);
  v_count integer;
  v_conflict_seen boolean := false;
  v_insufficient_seen boolean := false;
begin
  insert into pd_stock_batch(batch_id,depot_id,sku_id,on_hand,source_reserved,primary_reserved)
  values(batch,'22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333',100.000,20.000,10.000);

  -- Available = 100 - 20 - 10 = 70 Cartons.
  result := pg_temp.pd_try_reserve('primary-order-001',batch,70.000);
  if result <> 'RESERVED' then raise exception 'exact-balance reservation failed'; end if;

  -- Exact retry must not reserve or ledger-post twice.
  result := pg_temp.pd_try_reserve('primary-order-001',batch,70.000);
  if result <> 'IDEMPOTENT_REPLAY' then raise exception 'idempotent replay failed'; end if;

  select primary_reserved into v_reserved from pd_stock_batch where batch_id=batch;
  if v_reserved <> 80.000 then raise exception 'duplicate reservation detected: %',v_reserved; end if;

  select count(*) into v_count from pd_stock_ledger where event_key='primary-order-001';
  if v_count <> 1 then raise exception 'ledger event duplicated'; end if;

  -- Same key with changed payload must fail closed.
  begin
    perform pg_temp.pd_try_reserve('primary-order-001',batch,69.000);
  exception when others then
    if sqlerrm = 'idempotency key payload conflict' then
      v_conflict_seen := true;
    else
      raise;
    end if;
  end;
  if not v_conflict_seen then
    raise exception 'idempotency payload conflict was not raised';
  end if;

  -- A request exceeding the remaining 0.000 must fail.
  begin
    perform pg_temp.pd_try_reserve('primary-order-002',batch,0.001);
  exception when others then
    if sqlerrm = 'insufficient available stock' then
      v_insufficient_seen := true;
    else
      raise;
    end if;
  end;
  if not v_insufficient_seen then
    raise exception 'insufficient stock was not rejected';
  end if;

  select primary_reserved into v_reserved from pd_stock_batch where batch_id=batch;
  if v_reserved <> 80.000 then raise exception 'failed request changed stock'; end if;

  raise notice 'PASS: exact balance, idempotent retry, payload conflict, insufficient stock, and no partial stock/ledger write';
end;
$test$;

rollback;
