-- PRIMARY ORDER / INVOICE V3 — DISPOSABLE SYNTHETIC FIXTURE TEST
-- EXECUTE ONLY after the exact V3 draft has been applied to a disposable local PostgreSQL DB.
-- Never run against Production or a shared Supabase project.
--
-- Required psql variables (UUIDs from a SANITIZED disposable baseline):
--   company_id, concern_id, distributor_id, distributor_location_id,
--   actor_user_id, sku_id, second_sku_id
-- These must identify mutually consistent existing rows in concerns,
-- supply_chain_distributors, supply_chain_locations, auth.users and sku_items.
-- This script does not create or modify shared master/auth rows.
--
-- Run:
-- psql -v ON_ERROR_STOP=1 \
--   -v company_id=<uuid> -v concern_id=<uuid> \
--   -v distributor_id=<uuid> -v distributor_location_id=<uuid> \
--   -v actor_user_id=<uuid> -v sku_id=<uuid> -v second_sku_id=<uuid> \
--   -f supabase/tests/primary-order-invoice-v3-disposable-fixtures.sql
--
-- All Primary fixture rows are rolled back at the end. Expected failures are
-- caught and asserted; an unexpected success aborts the script.

\set ON_ERROR_STOP on
begin;

create temporary table _primary_fixture_ids on commit drop as
select
  :'company_id'::uuid as company_id,
  :'concern_id'::uuid as concern_id,
  :'distributor_id'::uuid as distributor_id,
  :'distributor_location_id'::uuid as distributor_location_id,
  :'actor_user_id'::uuid as actor_user_id,
  :'sku_id'::uuid as sku_id,
  :'second_sku_id'::uuid as second_sku_id,
  gen_random_uuid() as order_a_id,
  gen_random_uuid() as order_b_id,
  gen_random_uuid() as order_line_a_id,
  gen_random_uuid() as invoice_a_id,
  gen_random_uuid() as order_event_id,
  gen_random_uuid() as invoice_event_id,
  gen_random_uuid() as idempotency_id;

do $$
declare f record;
begin
  select * into f from _primary_fixture_ids;
  if f.sku_id = f.second_sku_id then
    raise exception 'Fixture precondition failed: sku_id and second_sku_id must differ';
  end if;
  if not exists (select 1 from public.concerns c where c.id=f.concern_id and c.company_id=f.company_id) then
    raise exception 'Fixture precondition failed: concern/company pair is not valid';
  end if;
  if not exists (select 1 from public.supply_chain_distributors d where d.id=f.distributor_id) then
    raise exception 'Fixture precondition failed: distributor_id does not exist';
  end if;
  if not exists (select 1 from public.supply_chain_locations l where l.id=f.distributor_location_id) then
    raise exception 'Fixture precondition failed: distributor_location_id does not exist';
  end if;
  if not exists (select 1 from auth.users u where u.id=f.actor_user_id) then
    raise exception 'Fixture precondition failed: actor_user_id does not exist';
  end if;
  if not exists (select 1 from public.sku_items s where s.id=f.sku_id) then
    raise exception 'Fixture precondition failed: sku_id does not exist';
  end if;
  if not exists (select 1 from public.sku_items s where s.id=f.second_sku_id) then
    raise exception 'Fixture precondition failed: second_sku_id does not exist';
  end if;
end
$$;

-- Two separate orders belonging to the same valid tenant/distributor identity.
insert into public.primary_orders
  (id, company_id, concern_id, distributor_id, distributor_location_id,
   order_number, submitted_by, subtotal, vat_applicable, vat_amount, total_amount)
select order_a_id, company_id, concern_id, distributor_id, distributor_location_id,
       'FIXTURE-A-' || replace(order_a_id::text,'-',''), actor_user_id, 100.00, false, 0, 100.00
from _primary_fixture_ids;

insert into public.primary_orders
  (id, company_id, concern_id, distributor_id, distributor_location_id,
   order_number, submitted_by, subtotal, vat_applicable, vat_amount, total_amount)
select order_b_id, company_id, concern_id, distributor_id, distributor_location_id,
       'FIXTURE-B-' || replace(order_b_id::text,'-',''), actor_user_id, 100.00, false, 0, 100.00
from _primary_fixture_ids;

-- Valid source line and matching invoice.
insert into public.primary_order_lines
  (id, order_id, company_id, concern_id, distributor_id, distributor_location_id,
   sku_id, sku_code_snapshot, sku_name_snapshot, quantity_cartons,
   dp_rate_snapshot, base_amount)
select order_line_a_id, order_a_id, company_id, concern_id, distributor_id, distributor_location_id,
       sku_id, 'FIXTURE-SKU-A', 'Synthetic SKU A', 1.000, 100.00, 100.00
from _primary_fixture_ids;

insert into public.primary_invoices
  (id, company_id, concern_id, distributor_id, distributor_location_id,
   order_id, invoice_number, subtotal, vat_applicable, vat_amount, total_amount, created_by)
select invoice_a_id, company_id, concern_id, distributor_id, distributor_location_id,
       order_a_id, 'FIXTURE-INV-' || replace(invoice_a_id::text,'-',''),
       100.00, false, 0, 100.00, actor_user_id
from _primary_fixture_ids;

insert into public.primary_invoice_lines
  (invoice_id, order_id, company_id, concern_id, distributor_id, distributor_location_id,
   sku_id, source_order_line_id, sku_code_snapshot, sku_name_snapshot,
   quantity_cartons, dp_rate_snapshot, base_amount)
select invoice_a_id, order_a_id, company_id, concern_id, distributor_id, distributor_location_id,
       sku_id, order_line_a_id, 'FIXTURE-SKU-A', 'Synthetic SKU A',
       1.000, 100.00, 100.00
from _primary_fixture_ids;

-- Idempotency starts in processing and is bound to the same actor/tenant/order.
insert into public.primary_order_idempotency
  (id, company_id, concern_id, actor_user_id, operation_key, idempotency_key,
   request_fingerprint, result_order_id, request_state, completed_at)
select idempotency_id, company_id, concern_id, actor_user_id,
       'primary_order_submit_v1', 'FIXTURE-' || replace(idempotency_id::text,'-',''),
       repeat('a',64), order_a_id, 'completed', now()
from _primary_fixture_ids;

-- Valid append-only events.
insert into public.primary_order_events
  (id, order_id, company_id, concern_id, distributor_id, action, actor_user_id, to_status)
select order_event_id, order_a_id, company_id, concern_id, distributor_id,
       'submitted', actor_user_id, 'submitted'
from _primary_fixture_ids;

insert into public.primary_invoice_events
  (id, invoice_id, company_id, concern_id, distributor_id, action, actor_user_id, to_status)
select invoice_event_id, invoice_a_id, company_id, concern_id, distributor_id,
       'created', actor_user_id, 'draft'
from _primary_fixture_ids;

-- Negative assertion 1: tenant mismatch must fail the Concern/Company FK.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_orders
      (company_id, concern_id, distributor_id, distributor_location_id,
       order_number, submitted_by, subtotal, total_amount)
    values
      (gen_random_uuid(), f.concern_id, f.distributor_id, f.distributor_location_id,
       'BAD-TENANT-' || gen_random_uuid()::text, f.actor_user_id, 1, 1);
  exception when foreign_key_violation then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: mismatched tenant/company was accepted'; end if;
end
$$;

-- Negative assertion 2: applicable VAT with missing rate/provenance must fail.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_orders
      (company_id, concern_id, distributor_id, distributor_location_id,
       order_number, submitted_by, subtotal, vat_applicable, vat_amount, total_amount)
    values
      (f.company_id, f.concern_id, f.distributor_id, f.distributor_location_id,
       'BAD-VAT-' || gen_random_uuid()::text, f.actor_user_id, 100, true, 0, 100);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: incomplete applicable VAT provenance was accepted'; end if;
end
$$;

-- Negative assertion 3: an invoice row cannot claim another order while
-- referencing the first order's invoice identity.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_invoice_lines
      (invoice_id, order_id, company_id, concern_id, distributor_id, distributor_location_id,
       sku_id, source_order_line_id, sku_code_snapshot, sku_name_snapshot,
       quantity_cartons, dp_rate_snapshot, base_amount)
    values
      (f.invoice_a_id, f.order_b_id, f.company_id, f.concern_id, f.distributor_id, f.distributor_location_id,
       f.sku_id, f.order_line_a_id, 'BAD-CROSS-ORDER', 'Bad cross-order', 1, 100, 100);
  exception when foreign_key_violation then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: invoice line with mismatched source order was accepted'; end if;
end
$$;

-- Negative assertion 4: SKU on invoice line must match the exact source order line.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_invoice_lines
      (invoice_id, order_id, company_id, concern_id, distributor_id, distributor_location_id,
       sku_id, source_order_line_id, sku_code_snapshot, sku_name_snapshot,
       quantity_cartons, dp_rate_snapshot, base_amount)
    values
      (f.invoice_a_id, f.order_a_id, f.company_id, f.concern_id, f.distributor_id, f.distributor_location_id,
       f.second_sku_id, f.order_line_a_id, 'BAD-SKU', 'Bad SKU mismatch', 1, 100, 100);
  exception when foreign_key_violation then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: invoice line with SKU/source-line mismatch was accepted'; end if;
end
$$;

-- Negative assertion 5: order commercial snapshot cannot be edited.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    update public.primary_orders set total_amount=999 where id=f.order_a_id;
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: immutable order total was editable'; end if;
end
$$;

-- Negative assertion 6: order line snapshot cannot be edited.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    update public.primary_order_lines set quantity_cartons=2 where id=f.order_line_a_id;
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: immutable order line was editable'; end if;
end
$$;

-- Negative assertion 7: event history cannot be edited.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    update public.primary_order_events set reason='tampered' where id=f.order_event_id;
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: append-only order event was editable'; end if;
end
$$;

-- Negative assertion 8: invoice approval/status transitions remain frozen.
do $$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    update public.primary_invoices
       set approval_status='approved', approved_by=f.actor_user_id, approved_at=now()
     where id=f.invoice_a_id;
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: unapproved invoice workflow transition was accepted'; end if;
end
$$;

-- Idempotency assertion 1: processing -> completed is allowed.
do $test$
declare f record; request_id uuid;
begin
  select * into f from _primary_fixture_ids;
  insert into public.primary_order_idempotency
    (company_id, concern_id, actor_user_id, operation_key, idempotency_key, request_fingerprint)
  values (f.company_id, f.concern_id, f.actor_user_id, 'primary_order_submit_v1',
          'PROCESSING-' || gen_random_uuid()::text, repeat('b',64))
  returning id into request_id;
  update public.primary_order_idempotency
     set request_state='completed', result_order_id=f.order_b_id, completed_at=now()
   where id=request_id;
  if not found then raise exception 'FAIL: processing row did not transition'; end if;
end
$test$;

-- Idempotency assertion 2: duplicate key rejected by unique identity.
do $test$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_order_idempotency
      (company_id, concern_id, actor_user_id, operation_key, idempotency_key, request_fingerprint)
    values (f.company_id, f.concern_id, f.actor_user_id, 'primary_order_submit_v1',
            'FIXTURE-' || replace(f.idempotency_id::text,'-',''), repeat('a',64));
  exception when unique_violation then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: duplicate idempotency key accepted'; end if;
end
$test$;

-- Idempotency assertion 3: same key/different fingerprint is also a duplicate.
-- RPC replay-versus-conflict response semantics are not implemented in V3.
do $test$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_order_idempotency
      (company_id, concern_id, actor_user_id, operation_key, idempotency_key, request_fingerprint)
    values (f.company_id, f.concern_id, f.actor_user_id, 'primary_order_submit_v1',
            'FIXTURE-' || replace(f.idempotency_id::text,'-',''), repeat('c',64));
  exception when unique_violation then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: reused key with different fingerprint accepted'; end if;
end
$test$;

-- Idempotency assertion 4: completed fingerprint is immutable.
do $test$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    update public.primary_order_idempotency set request_fingerprint=repeat('d',64)
     where id=f.idempotency_id;
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: completed fingerprint editable'; end if;
end
$test$;

-- Idempotency assertion 5: completed record cannot be deleted.
do $test$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    delete from public.primary_order_idempotency where id=f.idempotency_id;
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: completed idempotency record deletable'; end if;
end
$test$;

-- Idempotency assertion 6: malformed fingerprint must fail CHECK.
do $test$
declare f record; rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_order_idempotency
      (company_id, concern_id, actor_user_id, operation_key, idempotency_key, request_fingerprint)
    values (f.company_id, f.concern_id, f.actor_user_id, 'primary_order_submit_v1',
            'BAD-FP-' || gen_random_uuid()::text, 'NOT-A-SHA256-FINGERPRINT');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'FAIL: malformed fingerprint accepted'; end if;
end
$test$;

-- Transaction integrity assertion: a forced child FK failure must roll
-- back the earlier header insert in the same subtransaction.
do $atomic$
declare f record; candidate_order_id uuid := gen_random_uuid();
        candidate_number text := 'ATOMIC-' || gen_random_uuid()::text;
        rejected boolean := false;
begin
  select * into f from _primary_fixture_ids;
  begin
    insert into public.primary_orders
      (id, company_id, concern_id, distributor_id, distributor_location_id,
       order_number, submitted_by, subtotal, vat_amount, total_amount)
    values
      (candidate_order_id, f.company_id, f.concern_id, f.distributor_id,
       f.distributor_location_id, candidate_number, f.actor_user_id, 10, 0, 10);

    -- Deliberately reference a nonexistent Order header. This must fail after
    -- the header insert and cause the nested block's entire write set to roll back.
    insert into public.primary_order_lines
      (order_id, company_id, concern_id, distributor_id, distributor_location_id,
       sku_id, sku_code_snapshot, sku_name_snapshot, quantity_cartons,
       dp_rate_snapshot, base_amount)
    values
      (gen_random_uuid(), f.company_id, f.concern_id, f.distributor_id,
       f.distributor_location_id, f.sku_id, 'ATOMIC-FAIL', 'Atomicity fixture',
       1, 10, 10);
  exception when foreign_key_violation then
    rejected := true;
  end;

  if not rejected then
    raise exception 'FAIL: deliberately invalid child insert unexpectedly succeeded';
  end if;
  if exists (select 1 from public.primary_orders where id=candidate_order_id) then
    raise exception 'FAIL: partial Order header survived failed child write';
  end if;
end
$atomic$;

-- Confirm the valid positive fixture rows existed before rollback.
do $$
declare f record;
begin
  select * into f from _primary_fixture_ids;
  if not exists (select 1 from public.primary_orders where id=f.order_a_id)
     or not exists (select 1 from public.primary_order_lines where id=f.order_line_a_id)
     or not exists (select 1 from public.primary_invoices where id=f.invoice_a_id)
     or not exists (select 1 from public.primary_invoice_lines where invoice_id=f.invoice_a_id)
     or not exists (select 1 from public.primary_order_events where id=f.order_event_id)
     or not exists (select 1 from public.primary_invoice_events where id=f.invoice_event_id) then
    raise exception 'FAIL: positive fixture records were not all created';
  end if;
  raise notice 'PASS: positive inserts, eight integrity assertions, six idempotency assertions and atomic rollback assertion';
end
$$;

rollback;
