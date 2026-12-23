# Phase 16 — SKU & Stock Tenant Security Audit

## Scope

Read-only source audit of migrations `0023_central_sku_stock_backend.sql` through `0027_central_stock_transaction_ledger.sql`. This phase reviews DB-scoped stock documents, SKU master synchronization, DB hierarchy access, atomic stock writes, transfer commits, and the stock transaction ledger against the approved Company/Concern tenant model.

This is a source-code audit only. It does not establish that these migrations are applied to the live Supabase project. No production SQL, Auth, stock data, secrets, Edge Functions, or deployment settings were changed.

## Executive findings

The current stock design is organized around a global SKU catalogue and DB Point hierarchy, not Company/Concern ownership. Several useful controls already exist—authenticated actor checks in stock RPCs, DB-scope checks, transaction-atomic writes, RLS on stock documents and ledger, and an append-only ledger for ordinary snapshot inserts/updates—but these controls do not yet provide tenant isolation.

### Finding 16-01 — DB access helper has no Company/Concern boundary

`sku_stock_can_access_db_code(text)` authorizes using `is_team_admin()`, `is_global_admin()`, and `can_access_org_unit()` / SO-to-DB hierarchy relationships. It does not resolve a trusted Company/Concern context or prove that the DB Point belongs to the actor's active Company and assigned Concern(s).

**Risk:** a global business-admin helper or an otherwise valid hierarchy relationship could authorize access across future tenant boundaries unless every helper and org-unit relationship is tenant-aware.

**Required before rollout:** resolve Company from the trusted host/session on the server; verify Company membership and Concern assignment in the database; require both tenant membership and operational hierarchy scope for every DB code. Platform Super Admin cross-company access must be a separate, explicit, audited capability.

### Finding 16-02 — Stock editor permission is not tenant-bound

`sku_stock_can_edit()` relies on `is_team_admin()` or `has_role_permission('SKU & Stock','edit')`. The migration does not bind that permission check to Company/Concern membership.

**Risk:** a permission granted in one tenant could be interpreted as an edit capability in another tenant if the underlying permission helpers are global.

**Required before rollout:** permission evaluation must include actor, Company, Concern, module/action, and applicable operational scope. Company Admin and Concern Admin capabilities must not be inferred from existing `admin` or `system_admin` roles.

### Finding 16-03 — Direct document writes can bypass RPC-level validation

RLS policies allow authorized authenticated users to INSERT, UPDATE, and DELETE `sku_stock_documents` directly. The table-level payload check only restricts JSON to object/array/boolean. The policies check edit permission, scope access, and `updated_by = auth.uid()`, but do not enforce the detailed DB stock row validation performed by `sku_stock_save_db_stock` and `sku_stock_commit_transfer`.

**Risk:** an authorized editor may write malformed or semantically inconsistent `db_stock` payloads without using the atomic snapshot/transfer RPC contracts. Direct deletion is also permitted by the document DELETE policy.

**Required before rollout:** revoke direct authenticated writes to protected stock document types and expose only narrowly scoped RPCs, or enforce equivalent validation in database triggers/policies. Keep only the minimum direct document permissions needed for SKU master administration, with tenant-aware checks.

### Finding 16-04 — Ledger does not capture document deletion

`sku_stock_capture_ledger()` is attached to AFTER INSERT or UPDATE of `payload, updated_by, updated_at` for `db_stock` documents. There is no DELETE trigger. The stock-document RLS policy permits authorized deletion.

**Risk:** deleting a DB stock snapshot does not create a corresponding ledger event. The ledger can therefore fail to represent every stock-document lifecycle change.

**Required before rollout:** prohibit deletion of stock snapshots in normal workflows or add a database-generated, immutable deletion/tombstone event with the previous balance for every affected SKU. Ledger retention and privileged maintenance must be separately controlled.

### Finding 16-05 — Atomic transfer validates access, but not full business conservation

`sku_stock_commit_transfer` checks actor authentication, editor permission, access to both DB Points, JSON shape, duplicate SKU codes, DB-code consistency, and numeric quantities. It writes both snapshots and both transfer-history documents in one transaction.

The inspected function does not independently reconcile the transfer line quantities against the before/after balances, nor prove that source and destination DB Points belong to the same Company and an allowed Concern-transfer relationship.

**Risk:** atomicity prevents a half-written transfer, but does not by itself prove that the transfer is authorized across tenant boundaries or that its supplied balances represent the stated transfer.

**Required before rollout:** validate same-Company ownership, allowed Concern movement, both DB memberships, transfer line quantities, source decrement, destination increment, and idempotency in the database transaction. Cross-Company transfer must be denied unless a separately designed and audited platform workflow explicitly permits it.

### Finding 16-06 — Global SKU identity and synchronization need tenant policy

Migration 0023 extends the shared `sku_items` table and `sales_entry_admin_sync_skus(jsonb)` upserts by `sku_code`. The conflict key is global and the sync RPC uses the existing shared edit-permission helper. The migration does not add Company/Concern ownership to SKU identity.

**Risk:** different companies may need the same SKU code for different products, or different SKU metadata/rates. A global upsert could overwrite another company's catalogue.

**Required before rollout:** decide whether the platform has a true global product catalogue plus tenant-specific SKU assignments, or independent Company SKU masters. Enforce the selected model with tenant-aware keys and foreign keys; do not simply add tenant columns without reconciling existing SKU references, targets, sales lines, stock and imports.

### Finding 16-07 — Ledger tenant identity is indirect

The ledger stores `db_code` and SKU code, but no Company ID or Concern ID. Read access delegates to `sku_stock_can_access_db_code(db_code)`.

**Risk:** the ledger's tenant boundary is only as strong as the DB-code lookup and hierarchy helper. Global or reused DB codes could make historical records ambiguous after onboarding additional companies.

**Required before rollout:** store immutable Company/Concern identifiers (or reference a tenant-bound DB Point FK) on each ledger row and enforce composite tenant foreign keys. Preserve immutable historical ownership when org assignments change.

### Finding 16-08 — Trigger identity and event semantics need hardening

The ledger trigger derives its actor from `new.updated_by`, its DB identity from the stock document's scope/key, and movement type from a free-text `source` field. Its event key is a deterministic hash of document identity, SKU, timestamp, balances, and actor.

**Risk:** event classification is descriptive rather than a trusted transaction type; direct document writes can supply arbitrary source/note values. The trigger also skips rows with blank SKU codes instead of rejecting the entire write.

**Required before rollout:** make transaction type/reference originate from a constrained database RPC contract, validate SKU rows before any write, and record trusted actor/tenant context from the authenticated database session. Ensure every stock mutation path emits a deterministic, idempotent event.

## Existing controls worth preserving

- Stock-document and ledger tables enable RLS.
- DB-scoped reads/writes call a DB access helper.
- Stock write RPCs require an authenticated actor and SKU & Stock edit permission.
- Transfer writes update source stock, destination stock, and both transfer-history documents in one database transaction.
- Snapshot and transfer RPCs validate basic payload shape, DB code, SKU code, duplicate rows, and numeric quantities.
- Negative quantities are intentionally allowed by the current design and must not be silently discarded during hardening.
- The ledger is database-generated for ordinary stock snapshot INSERT/UPDATE operations and uses a unique event key to avoid duplicate ledger insertion.
- The existing UI cache and unsynced local stock data must be preserved during any future migration.

## Required test contracts before implementation

1. Company A cannot read, insert, update, delete, transfer, or ledger-read Company B stock, even if DB codes or SKU codes overlap.
2. Concern Admin can operate only on assigned Concern(s); Company Admin only within its Company; Platform Super Admin is separately verified and audited.
3. SO, ASM, RSM, AGM, MIS, PM, and Head of Sales retain their previously approved operational visibility scopes inside the tenant boundary.
4. Existing `admin` and `system_admin` roles do not imply Platform Super Admin.
5. Direct authenticated writes cannot bypass validated stock RPCs or ledger capture.
6. Stock snapshot deletion is either denied or produces an immutable deletion event.
7. A transfer between different Companies is rejected; same-Company transfers follow explicit Concern and hierarchy rules.
8. Transfer source/destination balances reconcile exactly with transfer lines and retries do not duplicate movements.
9. Reused SKU/DB codes across Companies remain isolated through tenant-bound keys and foreign keys.
10. Existing negative balances, opening baselines, stock history, and local unsynced records are preserved and reconciled without guessed data mapping.

## Rollout gate

Do not apply these migrations or modify production stock data as part of this audit. Implementation remains blocked until the free isolated PostgreSQL/Supabase test gate, tenant-aware schema/RLS/RPC design, and owner decisions for Platform Super Admin identity and legacy T.K Food Company/Concern mapping are complete. Do not create paid Supabase branches/projects. Market Return remains out of scope and paused.

## Source files reviewed

- `supabase/migrations/0023_central_sku_stock_backend.sql`
- `supabase/migrations/0024_sku_stock_scope_and_atomic_transfer.sql`
- `supabase/migrations/0025_atomic_db_stock_transfer_commit.sql`
- `supabase/migrations/0026_atomic_db_stock_snapshot_save.sql`
- `supabase/migrations/0027_central_stock_transaction_ledger.sql`
