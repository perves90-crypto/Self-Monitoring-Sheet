-- NON-EXECUTABLE CONTRACT: Primary Distributor readiness and eligibility registry
-- Checklist only; no SQL statements execute here.

-- DATA OWNERSHIP
-- [ ] Registry stores Primary verification state only; canonical Distributor/Location/tenant masters remain authoritative.
-- [ ] Composite tenant identity is enforced and linked to canonical Distributor.
-- [ ] Every verification attempt is immutable and linked to its evidence/version.
-- [ ] No credentials, secrets, payment details or unnecessary PII are stored.

-- READINESS CLASSIFICATION
-- [ ] READY requires complete checks of active Distributor, Location, tenant pair, membership, operational scope, role assignment, hierarchy and Depot.
-- [ ] Missing/ambiguous/unknown/partial checks produce REVIEW_REQUIRED.
-- [ ] Verified invariant failure produces BLOCKED.
-- [ ] Registry READY does not independently grant Submit permission.
-- [ ] Only trusted server code can create checks or update current eligibility.

-- FRESHNESS / INVALIDATION
-- [ ] Changes to canonical source rows invalidate current eligibility.
-- [ ] Delayed/failed invalidation cannot allow submission because transaction-time comparison fails closed.
-- [ ] Policy/check version changes invalidate older READY checks.
-- [ ] Every transition writes append-only event history.

-- ORDER SUBMISSION
-- [ ] Actor comes from authenticated session, never client payload.
-- [ ] Exact tenant, membership, scope, hierarchy, Depot and explicit Primary Submit permission are rechecked transactionally.
-- [ ] Stock, financial capacity, DP price and order creation remain atomic.
-- [ ] Stale, missing, suspended or inconsistent eligibility rejects the order.
-- [ ] Client cannot spoof eligibility, check IDs, tenant IDs, roles or actor IDs.

-- RLS / RELEASE
-- [ ] No client INSERT/UPDATE/DELETE policy can change readiness or event history.
-- [ ] Read policies use separately approved Primary reporting scope.
-- [ ] No broad service-role credential is exposed to the browser.
-- [ ] Staging tests cover cross-tenant denial, stale status, source changes, concurrent submit and rollback.
-- [ ] No production migration, backfill, permission grant or deploy without separate explicit approval.
