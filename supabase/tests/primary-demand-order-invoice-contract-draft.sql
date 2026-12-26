-- NON-EXECUTABLE CONTRACT TEST DRAFT.
-- Run only in a disposable PostgreSQL database AFTER the reviewed Primary draft
-- has been reconciled and installed in that disposable database. Never run on production.
\set ON_ERROR_STOP on

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'primary_orders','primary_order_lines','primary_order_events',
    'primary_invoices','primary_invoice_lines','primary_invoice_events'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      RAISE EXCEPTION 'Missing expected Primary table: %', v_table;
    END IF;
    IF NOT (
      SELECT c.relrowsecurity
      FROM pg_class c
      WHERE c.oid = to_regclass('public.' || v_table)
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on %', v_table;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname='public' AND p.tablename=v_table
    ) THEN
      RAISE EXCEPTION 'Unexpected client policy exists on default-deny draft table %', v_table;
    END IF;
  END LOOP;
END $$;

-- No client table privileges are allowed before scoped RPCs are separately reviewed.
DO $$
DECLARE v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'primary_orders','primary_order_lines','primary_order_events',
    'primary_invoices','primary_invoice_lines','primary_invoice_events'
  ] LOOP
    IF has_table_privilege('anon','public.'||v_table,'SELECT')
       OR has_table_privilege('anon','public.'||v_table,'INSERT')
       OR has_table_privilege('authenticated','public.'||v_table,'INSERT')
       OR has_table_privilege('authenticated','public.'||v_table,'UPDATE')
       OR has_table_privilege('authenticated','public.'||v_table,'DELETE') THEN
      RAISE EXCEPTION 'Client role has unexpected privilege on %',v_table;
    END IF;
  END LOOP;
END $$;

-- DP snapshot and financial authority are tested at the RPC layer, not trusted
-- to this table DDL. Required future runtime cases:
-- 1. Client-supplied DP rate/VAT/total is ignored; server reads sku_items.dp_rate.
-- 2. Changing SKU Master DP Rate never changes existing order/invoice snapshots.
-- 3. Wrong company/concern/distributor/DB mapping is rejected.
-- 4. Duplicate idempotency key cannot create a second order.
-- 5. VAT is zero without an active authoritative tax rule.
-- 6. VAT requires explicit inclusive/exclusive treatment when applicable.
-- 7. Approval chain is not hard-coded until user approves it.
-- 8. Primary Sales posts exactly once, and only for an approved invoice.
-- 9. Direct client INSERT/UPDATE/DELETE against all six tables is denied.
\echo 'PASS: Primary draft table/RLS/privilege contract checks';
