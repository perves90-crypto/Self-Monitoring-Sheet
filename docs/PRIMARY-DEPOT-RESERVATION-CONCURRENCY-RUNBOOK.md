# Primary Depot Reservation — Disposable Contract Runbook

## Purpose and limits

The companion SQL file is a TEMP-table reference harness. It demonstrates expected reservation invariants in one disposable SQL Editor session. It does **not** invoke or validate a production RPC, does not prove multi-session concurrency, and must not be applied as a migration.

## Single-session checks

Run `supabase/tests/primary_depot_stock_reservation_concurrency_contract.sql` in one disposable Supabase SQL Editor session. Expected NOTICE:

`PASS: exact balance, idempotent retry, payload conflict, insufficient stock, and no partial stock/ledger write`

The outer transaction ends with ROLLBACK. Temporary objects are session-local and dropped at commit/rollback.

## Required two-session concurrency test (not yet automated)

After a real secured reservation RPC exists in a disposable database:

1. Seed one batch with 10.000 Cartons on hand, 0.000 source reservations and 0.000 Primary reservations.
2. Session A begins a transaction and requests 7.000 Cartons for a unique order event key.
3. Before Session A commits, Session B requests 7.000 Cartons for a different event key against the same batch.
4. Verify Session B waits on the same batch lock; after A commits, B must fail for insufficient available stock. Exactly one reservation and one ledger event must exist; reserved quantity must be 7.000.
5. Repeat with Session A rolled back; Session B must then be able to reserve 7.000.
6. Race duplicate submissions with the same event key and identical payload; only one reservation/ledger event may persist. Same key with different payload must fail.
7. Race receipt, source-system reservation, Primary reservation, release and dispatch against the same batch; all writers must serialize on the same lock protocol and preserve invariants.

## Release gate

Do not implement or enable Primary reservation against production until the actual deployed Depot stock writers are enumerated and migrated to the same locking protocol, tenant checks, atomic batch+ledger writes, and idempotency contract. The reference harness is not evidence that those production conditions are met.
